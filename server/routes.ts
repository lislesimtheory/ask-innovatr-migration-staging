import type { Express, Response } from "express";
import { createServer, type Server } from "http";
import multer from "multer";
import crypto from "crypto";
import { z } from "zod";
import { sql } from "drizzle-orm";
import { db } from "./db";
import { storage } from "./storage";
import { insertCouponClaimSchema, insertMailerSubscriptionSchema, insertOrderSchema, insertOrderItemWithoutOrderIdSchema, insertReportSchema, insertDealSchema, insertCaseStudySchema, insertInquirySchema, insertSandboxRunSchema, type BriefSubmission, type Study, type ClientReport, type ClientReportDataFile } from "@shared/schema";
import { INDUSTRY_TAGS } from "@shared/tagConfig";
import type { ResearchStudy, ClientReportContext, CsvDataSummary, AISource } from "./ai-query-handler";
import { getPdfPageCount, getPptxSlideCount } from "./ai-query-handler";
import type { SearchResult } from "./pdf-library";
import { PaymentService } from "./payments/service";
import type { PaymentConfig } from "./payments/types";
import * as emailService from "./emails/email-service";
import { sendAdminOrderNotification, sendCustomerOrderConfirmation, sendContactFormMessage, sendInvoiceRequestNotification, sendBriefConfirmationEmail, sendBriefAdminNotification } from "./emails/email-service";
import { uploadFile, downloadFile, deleteFile, listFiles, fileExists, getStorageLocation } from "./app-storage";
import { runDataManagerAnalysis } from "./data-manager-analysis";
import { digApi, DigApiError } from "./integrations/dig-etl";
import { generateInvoicePdf } from "./invoices/generator";
import { createAndUploadPlaceholderPDF } from "./pdf-generator";
import { extractAndStore } from "./pdf-extractor";
import { hashPassword, verifyPassword, validatePasswordStrength, generateResetToken, hashResetToken, getResetTokenExpiry, generateSessionToken, getSessionExpiry, isExpired, hashSessionToken } from "./auth/password";
import { requireAuth, requireAdmin, optionalAuth, redactUser, redactUsers, isAdminUser as isAdminUserMiddleware, apiError, type AuthenticatedRequest } from "./middleware";
import { getPortalFeedData } from "./portal-feed";
import { applyTenantContextToUser, resolveTenantContext } from "./tenant-context";
import { PROVIDER_MODELS } from "./ra-llm";

// ── Ask Innovatr in-memory error log (last 100 errors) ───────────────────────
interface RaErrorEntry {
  id: string;
  timestamp: string;
  source: "ask_innovatr" | "research_assistant";
  companyId: string | null;
  userId: string | null;
  query: string;
  statusCode: number;
  rawMessage: string;
  provider: string | null;
  model: string | null;
}
const raErrorLog: RaErrorEntry[] = [];
function pushRaError(entry: Omit<RaErrorEntry, "id" | "timestamp">) {
  raErrorLog.unshift({ id: crypto.randomUUID(), timestamp: new Date().toISOString(), ...entry });
  if (raErrorLog.length > 100) raErrorLog.pop();
}

// ── Page-count cache ──────────────────────────────────────────────────────────
// Keyed by reportId. Invalidated explicitly on PDF upload/generate; TTL of 1h
// as a safety net so stale entries are never served indefinitely.
const PAGE_COUNT_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour
const pageCountCache = new Map<string, { pageCount: number | null; cachedAt: number }>();

// ── Phase insights cache ───────────────────────────────────────────────────────
// Keyed by `${companyId}:${phase}`. 30-minute TTL so the briefing feels fresh
// but doesn't cost a token on every page visit.
const PHASE_INSIGHTS_TTL_MS = 30 * 60 * 1000;
const phaseInsightsCache = new Map<string, { data: object; expiresAt: number }>();
const actInsightsCache = new Map<string, { data: object; expiresAt: number }>();
const ACT_INSIGHTS_TTL_MS = 30 * 60 * 1000;

// Multer for handling multipart/form-data (PayFast webhooks and file uploads)
const upload = multer();

// Multer for file uploads with memory storage
const fileUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB max
  fileFilter: (req, file, cb) => {
    const allowedTypes = ["image/jpeg", "image/png", "image/webp", "image/gif", "application/pdf"];
    if (allowedTypes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error("Invalid file type. Only JPEG, PNG, WebP, GIF, and PDF files are allowed."));
    }
  },
});

// Multer for brief file uploads - supports wider range of file types
const briefFileUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 }, // 20MB max per file
  fileFilter: (req, file, cb) => {
    const allowedTypes = [
      "video/mp4", "video/quicktime", "video/webm",
      "audio/mpeg", "audio/mp4", "audio/mp4a-latm",
      "application/pdf",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      "text/plain",
      "image/jpeg", "image/png", "image/gif", "image/webp",
    ];
    if (allowedTypes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error(`Invalid file type: ${file.mimetype}. Supported types: PDF, DOCX, XLSX, PPTX, TXT, images, videos, and audio.`));
    }
  },
});

// Multer for report file uploads - supports PDF and PPTX
const reportFileUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 }, // 20MB max for reports
  fileFilter: (req, file, cb) => {
    const allowedTypes = [
      "application/pdf",
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      "application/vnd.ms-powerpoint",
      "image/jpeg", "image/png", "image/gif", "image/webp",
    ];
    if (allowedTypes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error(`Invalid file type: ${file.mimetype}. Supported types: PDF, PowerPoint (PPTX, PPT), and images.`));
    }
  },
});

// Multer for report asset uploads (admin-only, per client report)
// Accepts CSV data, PPTX decks, PDFs, images, videos, and infographics
const ALLOWED_ASSET_EXTENSIONS = new Set([
  ".csv", ".xlsx", ".xls",
  ".pptx", ".ppt",
  ".pdf",
  ".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg",
  ".mp4", ".mov", ".avi", ".webm",
]);
const reportAssetUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 100 * 1024 * 1024 }, // 100MB max (videos need headroom)
  fileFilter: (_req, file, cb) => {
    const ext = file.originalname.toLowerCase().match(/\.[^.]+$/)?.[0] ?? "";
    if (ALLOWED_ASSET_EXTENSIONS.has(ext)) {
      cb(null, true);
    } else {
      cb(new Error(`File type "${ext}" is not supported. Accepted types: CSV, XLSX, PPTX, PDF, images (PNG/JPG/GIF/WEBP/SVG), videos (MP4/MOV).`));
    }
  },
});

// Multer for member document uploads (PDF, DOCX, CSV only — 25 MB max)
const MEMBER_DOC_ALLOWED_TYPES = new Set([
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "text/csv",
  "application/csv",
  "text/plain",
]);
const MEMBER_DOC_ALLOWED_EXTS = new Set([".pdf", ".docx", ".csv"]);
const memberDocUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 }, // 25 MB max
  fileFilter: (_req, file, cb) => {
    const ext = (file.originalname.toLowerCase().match(/\.[^.]+$/)?.[0] ?? "");
    if (MEMBER_DOC_ALLOWED_TYPES.has(file.mimetype) || MEMBER_DOC_ALLOWED_EXTS.has(ext)) {
      cb(null, true);
    } else {
      cb(new Error(`File type "${ext}" is not supported. Accepted: PDF, DOCX, CSV.`));
    }
  },
});

// Multer for Data Manager document uploads (PDF, PPTX, DOCX, DOC, CSV)
const DATA_MANAGER_ALLOWED_TYPES = new Set([
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/msword",
  "text/csv",
  "application/csv",
  "text/plain",
]);
const DATA_MANAGER_ALLOWED_EXTS = new Set([".pdf", ".pptx", ".ppt", ".docx", ".doc", ".csv"]);
const dataManagerUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 }, // 50MB max
  fileFilter: (_req, file, cb) => {
    const ext = (file.originalname.toLowerCase().match(/\.[^.]+$/)?.[0] ?? "");
    if (DATA_MANAGER_ALLOWED_TYPES.has(file.mimetype) || DATA_MANAGER_ALLOWED_EXTS.has(ext)) {
      cb(null, true);
    } else {
      cb(new Error(`File type "${ext}" is not supported. Accepted: PDF, PPTX, DOC, DOCX, CSV.`));
    }
  },
});

// Helper to check if user is admin
const isAdminUser = (email?: string) => {
  return (
    email === "hannah@innovatr.co.za" ||
    email === "richard@innovatr.co.za" ||
    email === "alroy@innovatr.co.za" ||
    email === "lisle@simulationtheory.co.za"
  );
};

const COMPANY_MANAGER_ROLES = new Set(["OWNER", "ADMIN"]);

function hashInviteToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function canManageActiveCompany(req: AuthenticatedRequest): boolean {
  return !!req.activeMembership && COMPANY_MANAGER_ROLES.has(req.activeMembership.role);
}

function redactInvite(invite: any) {
  const { tokenHash, ...safeInvite } = invite;
  return safeInvite;
}

export async function registerRoutes(app: Express): Promise<Server> {
  // put application routes here
  // prefix all routes with /api

  // use storage to perform CRUD operations on the storage interface
  // e.g. storage.insertUser(user) or storage.getUserByUsername(username)

  // Determine PayFast credentials - support both generic and sandbox/production-specific
  const isSandbox = process.env.PAYFAST_SANDBOX === "true";
  const payfastMerchantId = isSandbox 
    ? process.env.PAYFAST_SANDBOX_MERCHANT_ID || process.env.PAYFAST_MERCHANT_ID
    : process.env.PAYFAST_PRODUCTION_MERCHANT_ID || process.env.PAYFAST_MERCHANT_ID;
  const payfastMerchantKey = isSandbox
    ? process.env.PAYFAST_SANDBOX_MERCHANT_KEY || process.env.PAYFAST_MERCHANT_KEY
    : process.env.PAYFAST_PRODUCTION_MERCHANT_KEY || process.env.PAYFAST_MERCHANT_KEY;
  const payfastPassphrase = isSandbox
    ? process.env.PAYFAST_SANDBOX_PASSPHRASE || process.env.PAYFAST_PASSPHRASE
    : process.env.PAYFAST_PRODUCTION_PASSPHRASE || process.env.PAYFAST_PASSPHRASE;

  const paymentConfig: PaymentConfig = {
    payfast: payfastMerchantId ? {
      merchantId: payfastMerchantId,
      merchantKey: payfastMerchantKey!,
      passphrase: payfastPassphrase,
      sandbox: isSandbox,
    } : undefined,
    zapper: process.env.ZAPPER_MERCHANT_ID ? {
      merchantId: process.env.ZAPPER_MERCHANT_ID,
      siteId: process.env.ZAPPER_SITE_ID!,
      apiKey: process.env.ZAPPER_API_KEY!,
      sandbox: process.env.ZAPPER_SANDBOX === "true",
    } : undefined,
    applePay: process.env.APPLE_PAY_MERCHANT_ID ? {
      merchantId: process.env.APPLE_PAY_MERCHANT_ID,
      provider: "payfast",
    } : undefined,
  };

  const paymentService = new PaymentService(paymentConfig, storage);

  // User registration endpoint - creates new users with FREE tier
  app.post("/api/auth/signup", async (req, res) => {
    try {
      const { email, password, name, surname, company, industry, referralSource, wantsContact, subscribeNewsletter } = req.body;
      
      if (!email || !password) {
        return res.status(400).json({ message: "Email and password are required" });
      }
      
      if (!company || !company.trim()) {
        return res.status(400).json({ message: "Company name is required" });
      }
      
      if (!industry || !industry.trim()) {
        return res.status(400).json({ message: "Industry is required" });
      }
      
      // Validate password strength
      const passwordValidation = validatePasswordStrength(password);
      if (!passwordValidation.valid) {
        return res.status(400).json({ 
          message: "Password does not meet requirements",
          details: passwordValidation.errors 
        });
      }
      
      // Check if user already exists
      const existingUser = await storage.getUserByEmail(email);
      if (existingUser) {
        return res.status(409).json({ message: "User with this email already exists" });
      }
      
      // Hash the password BEFORE creating user (never store plaintext)
      const passwordHash = await hashPassword(password);
      
      // Handle company creation. Public signup must never attach by company name.
      const companyName = company.trim();
      const userIndustry = industry.trim();
      const newCompany = await storage.createCompany({
        name: companyName,
        tier: "FREE",
        industry: userIndustry || null,
        basicCreditsTotal: 0,
        basicCreditsUsed: 0,
        proCreditsTotal: 0,
        proCreditsUsed: 0,
      });
      const companyId = newCompany.id;
      
      // Create user with FREE tier (never STARTER for new signups)
      // If no company is provided, they are an independent member
      const newUser = await storage.createUser({
        username: email.split("@")[0] + "_" + Date.now(),
        email,
        password: "", // Security: never store plaintext passwords
        name: name || email.split("@")[0],
        surname: surname || null,
        company: companyName || null,
        industry: userIndustry || null,
        referralSource: referralSource || null,
        wantsContact: wantsContact || false,
        companyId: companyId,
        membershipTier: "FREE",
        memberType: companyId ? "companyUser" : "independent",
        status: "ACTIVE",
        role: "MEMBER",
        creditsBasic: 0,
        creditsPro: 0,
        pulseSubscribed: subscribeNewsletter !== false,
      });
      
      // Atomically set passwordHash (required for all new accounts)
      await storage.updateUser(newUser.id, { 
        passwordHash,
        emailVerified: false 
      });

      await storage.createCompanyMembership({
        userId: newUser.id,
        companyId,
        role: "OWNER",
        status: "ACTIVE",
      });
      
      // Send welcome email to new user
      try {
        await emailService.sendAccountCreatedEmail(email, name || email.split("@")[0]);
      } catch (emailError) {
        console.error("Failed to send welcome email:", emailError);
        // Don't fail signup if email fails
      }
      
      // Return user without sensitive fields
      const { password: _, passwordHash: __, ...safeUser } = { ...newUser, passwordHash };
      res.status(201).json(safeUser);
    } catch (error: any) {
      console.error("Signup error:", error);
      res.status(400).json({ message: error.message });
    }
  });

  // User login endpoint with bcrypt password verification and session cookie
  app.post("/api/auth/login", async (req, res) => {
    try {
      const { email, password } = req.body;
      
      if (!email || !password) {
        return res.status(400).json({ message: "Email and password are required" });
      }
      
      const user = await storage.getUserByEmail(email);
      if (!user) {
        return res.status(401).json({ message: "Invalid email or password" });
      }
      
      // Check if account is active
      if (!user.isActive) {
        storage.createActivityEvent({
          userId: user.id,
          companyId: user.companyId ?? null,
          actionType: "login_failed",
          metadata: { reason: "account_disabled" },
        }).catch(err => console.error("Failed to log disabled account login:", err));
        
        return res.status(403).json({ message: "Account is disabled. Please contact support." });
      }
      
      // Verify password using bcrypt (passwordHash is required for all accounts)
      let passwordValid = false;
      
      if (user.passwordHash) {
        // Use bcrypt for hashed passwords (preferred path)
        passwordValid = await verifyPassword(password, user.passwordHash);
      } else if (user.password && user.password !== "") {
        // Legacy migration path: compare plaintext and migrate to bcrypt
        passwordValid = user.password === password;
        
        // If valid, migrate to hashed password immediately
        if (passwordValid) {
          const newHash = await hashPassword(password);
          await storage.updateUser(user.id, { 
            passwordHash: newHash,
            password: "" // Clear plaintext after migration
          });
        }
      }
      // Note: if both passwordHash and password are empty/null, login fails
      
      if (!passwordValid) {
        storage.createActivityEvent({
          userId: user.id,
          companyId: user.companyId ?? null,
          actionType: "login_failed",
          metadata: { reason: "invalid_password", ip: req.ip || req.socket.remoteAddress },
        }).catch(err => console.error("Failed to log failed login:", err));
        
        return res.status(401).json({ message: "Invalid email or password" });
      }
      
      // Generate session token
      const { token, tokenHash } = generateSessionToken();
      const expiresAt = getSessionExpiry(30); // 30 days
      
      const tenantContext = await resolveTenantContext(user.id, user.companyId);

      // Create session in storage
      await storage.createSession({
        userId: user.id,
        companyId: tenantContext.activeCompany?.id || undefined,
        tokenHash,
        ipAddress: req.ip || req.socket.remoteAddress || undefined,
        userAgent: req.get("User-Agent") || undefined,
        expiresAt,
      });
      
      // Compute showWelcome BEFORE updating lastLoginAt
      const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
      const showWelcome = !user.lastLoginAt ||
        (Date.now() - new Date(user.lastLoginAt).getTime()) > SEVEN_DAYS_MS;

      // Update last login
      await storage.updateUser(user.id, { 
        lastLoginAt: new Date(),
        lastActivityDate: new Date()
      });

      // Log login activity
      storage.createActivityEvent({
        userId: user.id,
        companyId: user.companyId ?? null,
        actionType: "login",
      }).catch(err => console.error("Failed to log login activity:", err));
      
      // Set HTTP-only secure cookie
      res.cookie("session", token, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days in milliseconds
        path: "/",
      });
      
      // Return user without password fields
      const { password: _, passwordHash: __, ...safeUser } = user;
      res.json({ ...applyTenantContextToUser(safeUser, tenantContext), showWelcome });
    } catch (error: any) {
      console.error("Login error:", error);
      res.status(400).json({ message: error.message });
    }
  });

  // Get current user session - uses HTTP-only session cookie
  app.get("/api/auth/me", async (req, res) => {
    try {
      // Get session token from cookie
      const sessionToken = req.cookies?.session;
      
      if (!sessionToken) {
        return res.status(401).json({ message: "Not authenticated" });
      }
      
      // Hash the token to look up the session
      const tokenHash = hashSessionToken(sessionToken);
      const session = await storage.getSessionByTokenHash(tokenHash);
      
      if (!session) {
        // Clear invalid cookie
        res.clearCookie("session", { path: "/" });
        return res.status(401).json({ message: "Session expired or invalid" });
      }
      
      // Check if session has expired
      if (isExpired(session.expiresAt)) {
        // Delete expired session and clear cookie
        await storage.deleteSession(session.id);
        res.clearCookie("session", { path: "/" });
        return res.status(401).json({ message: "Session expired" });
      }
      
      // Get user from session
      const user = await storage.getUser(session.userId);
      if (!user) {
        await storage.deleteSession(session.id);
        res.clearCookie("session", { path: "/" });
        return res.status(401).json({ message: "User not found" });
      }
      
      // Auto-downgrade: check if company membership has expired
      if (user.companyId && user.membershipTier && user.membershipTier !== "FREE") {
        try {
          const company = await storage.getCompany(user.companyId);
          if (company && company.tier !== "FREE") {
            const contractEnd = company.contractEnd 
              ? new Date(company.contractEnd) 
              : (company.contractStart ? new Date(new Date(company.contractStart).getTime() + 365 * 24 * 60 * 60 * 1000) : null);
            if (contractEnd && contractEnd < new Date()) {
              await storage.updateCompany(company.id, { tier: "FREE" });
              const companyUsers = await storage.getUsersByCompanyId(company.id);
              for (const cu of companyUsers) {
                if (cu.membershipTier !== "FREE" && cu.role !== "ADMIN") {
                  await storage.updateUser(cu.id, { membershipTier: "FREE" });
                }
              }
              user.membershipTier = "FREE";
            }
          }
        } catch (e) {
          console.error("Auto-downgrade check failed:", e);
        }
      }
      
      const tenantContext = await resolveTenantContext(user.id, session.companyId);
      if (tenantContext.activeCompany && tenantContext.activeCompany.id !== session.companyId) {
        await storage.updateSession(session.id, { companyId: tenantContext.activeCompany.id });
      }

      // Roll session expiry forward on each visit (at most once per day to limit DB writes).
      // If less than 29 days remain on the session it means > 1 day has passed since the
      // last refresh, so we extend it back to a full 30 days and resend the cookie.
      const SESSION_DURATION_MS = 30 * 24 * 60 * 60 * 1000;
      const ONE_DAY_MS = 24 * 60 * 60 * 1000;
      const msRemaining = new Date(session.expiresAt).getTime() - Date.now();
      if (msRemaining <= SESSION_DURATION_MS - ONE_DAY_MS) {
        const newExpiry = getSessionExpiry(30);
        await storage.updateSession(session.id, { expiresAt: newExpiry });
        res.cookie("session", sessionToken, {
          httpOnly: true,
          secure: process.env.NODE_ENV === "production",
          sameSite: "lax",
          maxAge: SESSION_DURATION_MS,
          path: "/",
        });
      }

      // Compute showWelcome for session restore (same 7-day rule as login)
      const SEVEN_DAYS_MS_ME = 7 * 24 * 60 * 60 * 1000;
      const showWelcomeMe = !user.lastLoginAt ||
        (Date.now() - new Date(user.lastLoginAt).getTime()) > SEVEN_DAYS_MS_ME;

      // Return user without password fields
      const { password: _, passwordHash: __, ...safeUser } = user;
      res.json({ ...applyTenantContextToUser(safeUser, tenantContext), showWelcome: showWelcomeMe });
    } catch (error: any) {
      console.error("Auth check error:", error);
      res.status(400).json({ message: error.message });
    }
  });
  
  // Logout endpoint - destroys session and clears cookie
  app.post("/api/auth/logout", async (req, res) => {
    try {
      const sessionToken = req.cookies?.session;
      
      if (sessionToken) {
        // Hash the token to find and delete the session
        const tokenHash = hashSessionToken(sessionToken);
        const session = await storage.getSessionByTokenHash(tokenHash);
        
        if (session) {
          await storage.deleteSession(session.id);
        }
      }
      
      // Clear the cookie regardless
      res.clearCookie("session", { path: "/" });
      res.json({ message: "Logged out successfully" });
    } catch (error: any) {
      console.error("Logout error:", error);
      // Still clear the cookie even if there's an error
      res.clearCookie("session", { path: "/" });
      res.json({ message: "Logged out" });
    }
  });

  app.get("/api/member/companies", requireAuth, async (req: AuthenticatedRequest, res) => {
    res.json({
      memberships: req.memberships ?? [],
      activeCompany: req.activeCompany ?? null,
    });
  });

  app.post("/api/member/active-company", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const { companyId } = req.body;
      if (!companyId || typeof companyId !== "string") {
        return res.status(400).json({ error: "companyId is required" });
      }

      const membership = await storage.getCompanyMembership(req.user!.id, companyId);
      if (!membership) {
        return res.status(403).json({ error: "You are not a member of this company" });
      }

      await storage.updateSession(req.session!.id, { companyId });
      const tenantContext = await resolveTenantContext(req.user!.id, companyId);
      res.json({
        memberships: tenantContext.memberships,
        activeCompany: tenantContext.activeCompany,
      });
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  app.post("/api/member/companies", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const { name, industry } = req.body;
      if (!name || typeof name !== "string" || !name.trim()) {
        return res.status(400).json({ error: "Company name is required" });
      }

      const company = await storage.createCompany({
        name: name.trim(),
        industry: typeof industry === "string" && industry.trim() ? industry.trim() : null,
        tier: "FREE",
        basicCreditsTotal: 0,
        basicCreditsUsed: 0,
        proCreditsTotal: 0,
        proCreditsUsed: 0,
      });

      await storage.createCompanyMembership({
        userId: req.user!.id,
        companyId: company.id,
        role: "OWNER",
        status: "ACTIVE",
      });
      await storage.updateSession(req.session!.id, { companyId: company.id });

      const tenantContext = await resolveTenantContext(req.user!.id, company.id);
      res.status(201).json({
        company,
        memberships: tenantContext.memberships,
        activeCompany: tenantContext.activeCompany,
      });
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  app.post("/api/admin/session-company", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const { companyId } = req.body;
      if (!companyId || typeof companyId !== "string") {
        return res.status(400).json({ error: "companyId is required" });
      }

      const company = await storage.getCompany(companyId);
      if (!company) {
        return res.status(404).json({ error: "Company not found" });
      }

      await storage.updateSession(req.session!.id, { companyId });
      res.json({ activeCompany: company });
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  app.delete("/api/admin/session-company", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      await storage.updateSession(req.session!.id, { companyId: null });
      res.json({ activeCompany: null });
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  app.get("/api/member/invites", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      if (!req.activeCompany) {
        return res.status(400).json({ error: "No active company selected" });
      }
      if (!canManageActiveCompany(req)) {
        return res.status(403).json({ error: "Company owner or admin access required" });
      }

      const invites = await storage.getCompanyInvitesByCompanyId(req.activeCompany.id);
      res.json(invites.map(redactInvite));
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  app.post("/api/member/invites", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      if (!req.activeCompany) {
        return res.status(400).json({ error: "No active company selected" });
      }
      if (!canManageActiveCompany(req)) {
        return res.status(403).json({ error: "Company owner or admin access required" });
      }

      const parsed = z.object({
        email: z.string().email(),
        role: z.enum(["ADMIN", "MEMBER"]).default("MEMBER"),
      }).parse(req.body);

      const token = crypto.randomBytes(32).toString("base64url");
      const invite = await storage.createCompanyInvite({
        companyId: req.activeCompany.id,
        email: parsed.email.toLowerCase(),
        role: parsed.role,
        tokenHash: hashInviteToken(token),
        invitedByUserId: req.user!.id,
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      });

      res.status(201).json({ ...redactInvite(invite), token });
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  app.post("/api/member/invites/accept", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const { token } = req.body;
      if (!token || typeof token !== "string") {
        return res.status(400).json({ error: "Invite token is required" });
      }

      const invite = await storage.getCompanyInviteByTokenHash(hashInviteToken(token));
      if (!invite || invite.revokedAt || invite.acceptedAt || new Date(invite.expiresAt) <= new Date()) {
        return res.status(400).json({ error: "Invite is invalid or expired" });
      }
      if (invite.email.toLowerCase() !== req.user!.email.toLowerCase()) {
        return res.status(403).json({ error: "Invite is for a different email address" });
      }

      const existingMembership = await storage.getCompanyMembership(req.user!.id, invite.companyId);
      if (!existingMembership) {
        await storage.createCompanyMembership({
          userId: req.user!.id,
          companyId: invite.companyId,
          role: invite.role as "ADMIN" | "MEMBER",
          status: "ACTIVE",
        });
      }

      await storage.updateCompanyInvite(invite.id, { acceptedAt: new Date() });
      await storage.updateSession(req.session!.id, { companyId: invite.companyId });
      const tenantContext = await resolveTenantContext(req.user!.id, invite.companyId);
      res.json({
        invite: redactInvite({ ...invite, acceptedAt: new Date() }),
        memberships: tenantContext.memberships,
        activeCompany: tenantContext.activeCompany,
      });
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  app.delete("/api/member/invites/:id", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      if (!req.activeCompany) {
        return res.status(400).json({ error: "No active company selected" });
      }
      if (!canManageActiveCompany(req)) {
        return res.status(403).json({ error: "Company owner or admin access required" });
      }

      const invites = await storage.getCompanyInvitesByCompanyId(req.activeCompany.id);
      const invite = invites.find((candidate) => candidate.id === req.params.id);
      if (!invite) {
        return res.status(404).json({ error: "Invite not found" });
      }

      await storage.updateCompanyInvite(invite.id, { revokedAt: new Date() });
      res.json({ success: true });
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  // Request password reset
  app.post("/api/auth/password-reset/request", async (req, res) => {
    try {
      const { email } = req.body;
      
      if (!email) {
        return res.status(400).json({ error: "Email is required" });
      }
      
      const user = await storage.getUserByEmail(email);
      
      // Always return success to prevent email enumeration
      if (!user) {
        return res.json({ message: "If an account exists with this email, you will receive a password reset link." });
      }
      
      // Generate reset token
      const { token, tokenHash } = generateResetToken();
      const expiresAt = getResetTokenExpiry();
      
      // Store hashed token in database
      await storage.createPasswordReset({
        userId: user.id,
        tokenHash,
        expiresAt,
      });
      
      // Send reset email (construct reset URL using current request origin)
      const origin = req.get('origin') || `${req.protocol}://${req.get('host')}`;
      const resetUrl = `${origin}/reset-password?token=${token}&email=${encodeURIComponent(email)}`;
      
      // Send email via Resend
      try {
        await emailService.sendPasswordResetEmail(user.email, user.name || 'User', resetUrl);
      } catch (emailError) {
        console.error("Failed to send password reset email:", emailError);
      }
      
      storage.createActivityEvent({
        userId: user.id,
        companyId: user.companyId ?? null,
        actionType: "password_reset_requested",
      }).catch(err => console.error("Failed to log password reset request:", err));
      
      res.json({ message: "If an account exists with this email, you will receive a password reset link." });
    } catch (error: any) {
      console.error("Password reset request error:", error);
      res.status(400).json({ error: error.message });
    }
  });

  // Confirm password reset
  app.post("/api/auth/password-reset/confirm", async (req, res) => {
    try {
      const { email, token, newPassword } = req.body;
      
      if (!email || !token || !newPassword) {
        return res.status(400).json({ error: "Email, token, and new password are required" });
      }
      
      // Validate new password strength
      const passwordValidation = validatePasswordStrength(newPassword);
      if (!passwordValidation.valid) {
        return res.status(400).json({ 
          error: "Password does not meet requirements",
          details: passwordValidation.errors 
        });
      }
      
      // Find user
      const user = await storage.getUserByEmail(email);
      if (!user) {
        return res.status(400).json({ error: "Invalid or expired reset link" });
      }
      
      // Hash the token and find the reset record
      const tokenHash = hashResetToken(token);
      const resetRecord = await storage.getPasswordResetByTokenHash(tokenHash);
      
      if (!resetRecord) {
        return res.status(400).json({ error: "Invalid or expired reset link" });
      }
      
      // Check if token is for this user
      if (resetRecord.userId !== user.id) {
        return res.status(400).json({ error: "Invalid or expired reset link" });
      }
      
      // Check if token was already used
      if (resetRecord.usedAt) {
        return res.status(400).json({ error: "This reset link has already been used" });
      }
      
      // Check if token is expired
      if (isExpired(resetRecord.expiresAt)) {
        return res.status(400).json({ error: "Reset link has expired. Please request a new one." });
      }
      
      // Hash new password and update user
      const passwordHash = await hashPassword(newPassword);
      await storage.updateUser(user.id, { 
        passwordHash,
        password: "***reset***"
      });
      
      // Mark token as used
      await storage.markPasswordResetUsed(resetRecord.id);
      
      storage.createActivityEvent({
        userId: user.id,
        companyId: user.companyId ?? null,
        actionType: "password_reset_completed",
      }).catch(err => console.error("Failed to log password reset completion:", err));
      
      // Send password reset success email
      try {
        await emailService.sendPasswordResetSuccessEmail(user.email, user.name || 'User');
      } catch (emailError) {
        console.error("Failed to send password reset success email:", emailError);
        // Don't fail the reset if email fails
      }
      
      res.json({ message: "Password has been reset successfully. You can now log in with your new password." });
    } catch (error: any) {
      console.error("Password reset confirm error:", error);
      res.status(400).json({ error: error.message });
    }
  });

  // Change password (while logged in)
  app.post("/api/auth/change-password", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const { currentPassword, newPassword } = req.body;
      
      if (!currentPassword || !newPassword) {
        return res.status(400).json({ error: "Current password and new password are required" });
      }
      
      // Validate new password strength
      const passwordValidation = validatePasswordStrength(newPassword);
      if (!passwordValidation.valid) {
        return res.status(400).json({ 
          error: "Password does not meet requirements",
          details: passwordValidation.errors 
        });
      }
      
      // Get the current user
      const user = await storage.getUser(req.user!.id);
      if (!user || !user.passwordHash) {
        return res.status(400).json({ error: "User not found" });
      }
      
      // Verify current password
      const isCurrentPasswordValid = await verifyPassword(currentPassword, user.passwordHash);
      if (!isCurrentPasswordValid) {
        return res.status(400).json({ error: "Current password is incorrect" });
      }
      
      // Hash new password and update user
      const passwordHash = await hashPassword(newPassword);
      await storage.updateUser(user.id, { 
        passwordHash,
        password: "***changed***"
      });
      
      // Send password change success email
      try {
        await emailService.sendPasswordResetSuccessEmail(user.email, user.name || 'User');
      } catch (emailError) {
        console.error("Failed to send password change success email:", emailError);
      }
      
      res.json({ message: "Password has been changed successfully." });
    } catch (error: any) {
      console.error("Password change error:", error);
      res.status(400).json({ error: error.message });
    }
  });

  app.post("/api/coupon-claims", async (req, res) => {
    try {
      const validatedData = insertCouponClaimSchema.parse(req.body);
      
      const existingClaim = await storage.getCouponClaimByEmail(validatedData.email);
      if (existingClaim) {
        return res.status(200).json(existingClaim);
      }

      const claim = await storage.createCouponClaim(validatedData);
      res.status(201).json(claim);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  app.post("/api/mailer-subscriptions", async (req, res) => {
    try {
      const validatedData = insertMailerSubscriptionSchema.parse(req.body);
      
      const existingSubscription = await storage.getMailerSubscriptionByEmail(validatedData.email);
      if (existingSubscription) {
        return res.status(200).json({ message: "Already subscribed", subscription: existingSubscription });
      }

      const subscription = await storage.createMailerSubscription(validatedData);
      
      // Send subscription confirmation email
      try {
        await emailService.sendSubscriptionConfirmedEmail(validatedData.email, validatedData.name || undefined);
      } catch (emailError) {
        console.error("Failed to send subscription confirmation email:", emailError);
        // Don't fail the subscription if email fails
      }
      
      res.status(201).json({ message: "Successfully subscribed to Pulse Insights", subscription });
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  app.get("/api/admin/mailer-subscriptions", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const subscriptions = await storage.getAllMailerSubscriptions();
      res.json(subscriptions);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/orders", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const validatedOrder = insertOrderSchema.parse(req.body.order);
      const validatedItems = req.body.items?.map((item: any) => insertOrderItemWithoutOrderIdSchema.parse(item)) || [];

      const order = await storage.createOrder(validatedOrder);
      
      for (const itemData of validatedItems) {
        await storage.createOrderItem({
          ...itemData,
          orderId: order.id,
        });
      }

      res.status(201).json(order);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  app.post("/api/inquiries", async (req, res) => {
    try {
      const validatedInquiry = insertInquirySchema.parse(req.body);
      const inquiry = await storage.createInquiry(validatedInquiry);
      res.status(201).json(inquiry);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  // Simple in-memory IP rate limit for contact form (5 per hour per IP)
  const contactRateLimit = new Map<string, number[]>();
  const CONTACT_RATE_LIMIT = 5;
  const CONTACT_RATE_WINDOW_MS = 60 * 60 * 1000;

  app.post("/api/contact", async (req, res) => {
    try {
      const { z } = await import("zod");

      // Honeypot: bots fill in the hidden "website" field
      if (typeof req.body.website === "string" && req.body.website.trim() !== "") {
        return res.status(200).json({ success: true, message: "Message sent successfully" });
      }

      // IP rate limit
      const ip = (req.headers["x-forwarded-for"]?.toString().split(",")[0].trim() || req.socket.remoteAddress || "unknown");
      const now = Date.now();
      const recent = (contactRateLimit.get(ip) || []).filter((t) => now - t < CONTACT_RATE_WINDOW_MS);
      if (recent.length >= CONTACT_RATE_LIMIT) {
        return res.status(429).json({ error: "Too many submissions. Please try again later." });
      }
      recent.push(now);
      contactRateLimit.set(ip, recent);

      const contactSchema = z.object({
        name: z.string().min(1, "Name is required").max(100, "Name is too long"),
        email: z.string().email("Please provide a valid email address"),
        company: z.string().max(100, "Company name is too long").optional(),
        message: z.string().min(10, "Message must be at least 10 characters").max(5000, "Message is too long"),
        website: z.string().optional(),
      });

      const validated = contactSchema.parse(req.body);

      await sendContactFormMessage({
        name: validated.name,
        email: validated.email,
        company: validated.company || "",
        message: validated.message,
      });

      res.status(200).json({ success: true, message: "Message sent successfully" });
    } catch (error: any) {
      console.error("Contact form error:", error);
      if (error.name === "ZodError") {
        const firstError = error.errors?.[0]?.message || "Invalid input";
        return res.status(400).json({ error: firstError });
      }
      res.status(500).json({ error: "Failed to send message. Please try again later." });
    }
  });

  // Manual order endpoint: creates order immediately and sends emails
  app.post("/api/manual-orders", async (req, res) => {
    try {
      const { customerName, customerEmail, customerCompany, amount, currency, purchaseType, items } = req.body;

      // Create order with "pending" status (awaiting manual payment processing)
      const validatedOrder = insertOrderSchema.parse({
        customerName,
        customerEmail,
        customerCompany,
        amount,
        currency: currency || "ZAR",
        purchaseType,
        status: "pending",
      });

      const order = await storage.createOrder(validatedOrder);

      // Create order items
      const validatedItems = items?.map((item: any) => insertOrderItemWithoutOrderIdSchema.parse(item)) || [];
      for (const itemData of validatedItems) {
        await storage.createOrderItem({
          ...itemData,
          orderId: order.id,
        });
      }

      // Send admin email notification
      try {
        await sendAdminOrderNotification({
          customerName: order.customerName || "Unknown",
          customerEmail: order.customerEmail || "No email provided",
          customerCompany: order.customerCompany || "Company Not Provided",
          orderDescription: order.purchaseType || "Order placed",
          orderTotal: `R${Number(order.amount).toLocaleString()}`,
          orderItems: validatedItems.map((item: any) => ({
            type: item.type,
            description: item.description || "",
            quantity: item.quantity,
          })),
        });
      } catch (emailError) {
        console.error("Failed to send admin email notification:", emailError);
      }

      // Send customer order confirmation email
      try {
        await sendCustomerOrderConfirmation({
          customerName: order.customerName || "Valued Customer",
          customerEmail: order.customerEmail,
          customerCompany: order.customerCompany || "Your Company",
          orderDescription: order.purchaseType || "Order",
          orderTotal: `R${Number(order.amount).toLocaleString()}`,
          orderItems: validatedItems.map((item: any) => ({
            type: item.type,
            description: item.description || "",
            quantity: item.quantity,
          })),
        });
      } catch (emailError) {
        console.error("Failed to send customer order confirmation:", emailError);
      }

      res.status(201).json(order);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  /**
   * Invoice Order Flow:
   * - Creates an order with invoiceRequested = true and status = "pending"
   * - Sends email notification to richard@innovatr.co.za and hannah@innovatr.co.za
   * - Does NOT open payment gateway
   * - Credits are only activated when admin manually updates status to "paid"
   */
  app.post("/api/invoice-orders", async (req, res) => {
    try {
      const { customerName, customerEmail, customerCompany, amount, currency, purchaseType, items, businessRegNumber, vatNumber, companyAddress } = req.body;

      // Validate required fields
      if (!customerName || !customerEmail || !customerCompany || !amount || !purchaseType) {
        return res.status(400).json({ error: "Missing required fields" });
      }

      // Create order with invoiceRequested = true and status = "pending" (awaiting payment)
      const validatedOrder = insertOrderSchema.parse({
        customerName,
        customerEmail,
        customerCompany,
        amount,
        currency: currency || "ZAR",
        purchaseType,
        status: "pending", // Will change to "paid" when payment is received
        invoiceRequested: true, // Mark this as an invoice request
        businessRegNumber: businessRegNumber || null,
        vatNumber: vatNumber || null,
        companyAddress: companyAddress || null,
      });

      const order = await storage.createOrder(validatedOrder);

      // Create order items
      const validatedItems = items?.map((item: any) => insertOrderItemWithoutOrderIdSchema.parse(item)) || [];
      for (const itemData of validatedItems) {
        await storage.createOrderItem({
          ...itemData,
          orderId: order.id,
        });
      }

      // Send invoice request notification to admin team
      try {
        await sendInvoiceRequestNotification({
          orderId: order.id,
          customerName: order.customerName || "Unknown",
          customerEmail: order.customerEmail || "No email provided",
          customerCompany: order.customerCompany || "Company Not Provided",
          packDescription: order.purchaseType || "Credit Pack",
          totalAmount: `R${Number(order.amount).toLocaleString()}`,
          orderItems: validatedItems.map((item: any) => ({
            type: item.type,
            description: item.description || "",
            quantity: item.quantity,
          })),
        });
      } catch (emailError) {
        console.error("Failed to send invoice request notification:", emailError);
        // Don't fail the order creation if email fails
      }

      res.status(201).json(order);
    } catch (error: any) {
      console.error("Invoice order creation failed:", error);
      res.status(400).json({ error: error.message });
    }
  });

  // Get user's orders (for Credits & Billing page) - protected with session auth
  app.get("/api/user-orders", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const sessionUser = req.user!;
      const orders = await storage.getOrdersByEmail(sessionUser.email);
      res.json(orders);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/payment-intents", async (req, res) => {
    try {
      const { orderId, items, providerKey } = req.body;

      const order = await storage.getOrder(orderId);
      if (!order) {
        return res.status(404).json({ error: "Order not found" });
      }

      const intent = await paymentService.createPaymentIntent(order, items || [], providerKey);
      res.status(201).json(intent);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  app.get("/api/payment-intents/:id/checkout", async (req, res) => {
    try {
      const payload = await paymentService.getCheckoutPayload(req.params.id);
      res.json(payload);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  app.get("/api/payment/providers", async (req, res) => {
    try {
      const currency = (req.query.currency as string) || "ZAR";
      const providers = paymentService.getAvailableProviders(currency);
      res.json({ providers });
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  // New endpoint: Create checkout without creating order first
  // Order will be created on successful payment webhook
  app.post("/api/payment/checkout", async (req, res) => {
    try {
      const { customerName, customerEmail, customerCompany, amount, currency, purchaseType, items, providerKey, subscription, invoiceRequested, businessRegNumber, vatNumber, companyAddress } = req.body;
      
      // Store order data in payment intent metadata for later creation
      const pendingOrderData = {
        customerName,
        customerEmail,
        customerCompany,
        amount,
        currency: currency || "ZAR",
        purchaseType,
        items,
        recurringAmount: subscription?.recurringAmount,
        invoiceRequested: invoiceRequested || false,
        businessRegNumber: businessRegNumber || null,
        vatNumber: vatNumber || null,
        companyAddress: companyAddress || null,
      };

      const checkout = await paymentService.createCheckoutWithPendingOrder(
        pendingOrderData, 
        providerKey || "payfast",
        subscription ? {
          subscriptionType: subscription.subscriptionType || 1,
          frequency: subscription.frequency || 3,
          cycles: subscription.cycles || 12,
          recurringAmount: subscription.recurringAmount,
        } : undefined
      );
      res.status(201).json(checkout);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  app.post("/api/webhooks/payfast", upload.none(), async (req, res) => {
    try {
      console.log("=== Webhook Debug ===");
      console.log("Content-Type:", req.headers["content-type"]);
      console.log("req.body type:", typeof req.body);
      console.log("req.body:", req.body);
      
      // With multer, form fields are in req.body as an object
      const formData = req.body;
      
      const { intent, orderCreated, subscriptionData, eventType } = await paymentService.handleWebhook("payfast", formData, req.headers as Record<string, string>);
      
      // Handle subscription events
      if (subscriptionData?.token && eventType) {
        console.log("=== Processing Subscription Event ===");
        console.log("Event Type:", eventType);
        console.log("Token:", subscriptionData.token);
        
        if (eventType === "subscription.created" || eventType === "subscription.payment") {
          // Check if subscription already exists
          const existingSubscription = await storage.getSubscriptionByToken(subscriptionData.token);
          
          if (existingSubscription) {
            // Update existing subscription with new payment (only for subsequent payments, not first)
            if (eventType === "subscription.payment") {
              const cyclesCompleted = (existingSubscription.cyclesCompleted || 0) + 1;
              const nextBillingDate = new Date();
              nextBillingDate.setMonth(nextBillingDate.getMonth() + 1);
              
              await storage.updateSubscription(existingSubscription.id, {
                cyclesCompleted,
                nextBillingDate,
                status: cyclesCompleted >= existingSubscription.cyclesTotal ? "completed" : "active",
              });
              
              console.log("Subscription updated - Cycles completed:", cyclesCompleted);
            }
          } else if (intent) {
            // Create new subscription record on first payment or subscription.created event
            const metadata = intent.metadata as Record<string, any> | null;
            const pendingOrder = metadata?.pendingOrder as Record<string, any> | undefined;
            const subscriptionOptions = metadata?.subscriptionOptions as Record<string, any> | undefined;
            
            const nextBillingDate = new Date();
            nextBillingDate.setMonth(nextBillingDate.getMonth() + 1);
            
            const newSubscription = await storage.createSubscription({
              userId: pendingOrder?.userId || null,
              payfastToken: subscriptionData.token,
              customerName: subscriptionData.customerName || pendingOrder?.customerName || "Unknown",
              customerEmail: subscriptionData.customerEmail || pendingOrder?.customerEmail || "",
              customerCompany: pendingOrder?.customerCompany || null,
              planType: pendingOrder?.purchaseType || "entry_membership",
              amount: String(subscriptionData.amount || pendingOrder?.recurringAmount || subscriptionOptions?.recurringAmount || 5000),
              currency: "ZAR",
              frequency: subscriptionOptions?.frequency || 3, // Monthly
              cyclesTotal: subscriptionOptions?.cycles || 12, // 12 months
              cyclesCompleted: 1, // First payment just completed
              status: "active",
              nextBillingDate,
              startDate: new Date(),
            });
            
            console.log("New subscription created:", newSubscription.id, "for:", subscriptionData.customerEmail || pendingOrder?.customerEmail);
          }
        } else if (eventType === "subscription.cancelled") {
          // Handle subscription cancellation
          const existingSubscription = await storage.getSubscriptionByToken(subscriptionData.token);
          if (existingSubscription) {
            await storage.updateSubscription(existingSubscription.id, {
              status: "cancelled",
              cancelledAt: new Date(),
            });
            console.log("Subscription cancelled:", existingSubscription.id);
          }
        }
        
        console.log("=====================================");
      }

      // Handle brief payments - check if this payment is for a brief
      if (intent && orderCreated) {
        const metadata = intent.metadata as Record<string, any> | null;
        const pendingOrder = metadata?.pendingOrder as Record<string, any> | undefined;
        
        if (pendingOrder?.briefId) {
          console.log("=== Processing Brief Payment ===");
          console.log("Brief ID:", pendingOrder.briefId);
          
          // Update brief payment status to completed
          const brief = await storage.getBriefSubmission(pendingOrder.briefId);
          if (brief) {
            await storage.updateBriefSubmission(pendingOrder.briefId, {
              paymentStatus: "completed",
            });
            console.log("Brief payment status updated to completed");
            
            // Get files array for emails (cast to expected type)
            const briefFiles = (brief.files || []) as Array<{
              id: string;
              fileName: string;
              fileSize: number;
              mimeType: string;
              url: string;
              uploadedAt: string;
            }>;

            // Send client confirmation email
            try {
              await sendBriefConfirmationEmail({
                submittedByName: brief.submittedByName,
                submittedByEmail: brief.submittedByEmail,
                companyName: brief.companyName,
                studyType: brief.studyType,
                numIdeas: brief.numIdeas,
                researchObjective: brief.researchObjective,
                files: briefFiles,
              });
              console.log("Brief confirmation email sent to:", brief.submittedByEmail);
            } catch (emailError) {
              console.error("Failed to send brief confirmation email:", emailError);
            }

            // Send admin notification email
            try {
              await sendBriefAdminNotification({
                id: brief.id,
                submittedByName: brief.submittedByName,
                submittedByEmail: brief.submittedByEmail,
                submittedByContact: brief.submittedByContact,
                companyName: brief.companyName,
                companyBrand: brief.companyBrand,
                studyType: brief.studyType,
                numIdeas: brief.numIdeas,
                researchObjective: brief.researchObjective,
                regions: brief.regions ?? [],
                ages: brief.ages ?? [],
                genders: brief.genders ?? [],
                incomes: brief.incomes ?? [],
                industry: brief.industry,
                competitors: brief.competitors ?? [],
                projectFileUrls: brief.projectFileUrls ?? [],
                files: briefFiles,
                createdAt: brief.createdAt,
              });
              console.log("Brief admin notification sent");
            } catch (emailError) {
              console.error("Failed to send brief admin notification:", emailError);
            }
          } else {
            console.error("Brief not found for ID:", pendingOrder.briefId);
          }
          
          console.log("================================");
        }
      }
      
      // Send emails only after successful payment and order creation (for non-brief orders)
      // Skip this block if this was a brief payment - those emails are handled above
      if (intent && orderCreated) {
        const intentMetadata = intent.metadata as Record<string, any> | null;
        const intentPendingOrder = intentMetadata?.pendingOrder as Record<string, any> | undefined;
        
        // Only send generic order emails if this is NOT a brief payment
        if (!intentPendingOrder?.briefId) {
          const order = await storage.getOrder(intent.orderId);
          if (order) {
            const items = await storage.getOrderItems(order.id);
            
            // Send admin email notification
            try {
              await sendAdminOrderNotification({
              customerName: order.customerName || "Unknown",
              customerEmail: order.customerEmail || "No email provided",
              customerCompany: order.customerCompany || "Company Not Provided",
              orderDescription: order.purchaseType || "Order placed via checkout",
              orderTotal: `R${Number(order.amount).toLocaleString()}`,
              orderItems: items.map((item) => ({
                type: item.type,
                description: item.description || "",
                quantity: item.quantity,
              })),
            });
          } catch (emailError) {
            console.error("Failed to send admin email notification:", emailError);
          }

          // Send customer order confirmation email (with invoice if requested)
          try {
            let invoiceAttachment: { filename: string; content: Buffer } | undefined;
            
            if (order.invoiceRequested && order.invoiceNumber) {
              console.log("Generating invoice PDF for:", order.invoiceNumber);
              const invoicePdf = await generateInvoicePdf({
                invoiceNumber: order.invoiceNumber,
                invoiceDate: order.createdAt,
                customerName: order.customerName || "Valued Customer",
                customerEmail: order.customerEmail,
                customerCompany: order.customerCompany || "Company",
                businessRegNumber: order.businessRegNumber || undefined,
                vatNumber: order.vatNumber || undefined,
                companyAddress: order.companyAddress || undefined,
                orderItems: items.map((item) => ({
                  type: item.type,
                  description: item.description || item.type,
                  quantity: item.quantity,
                  unitAmount: String(item.unitAmount),
                })),
                currency: order.currency,
              });
              
              invoiceAttachment = {
                filename: `Innovatr-Tax-Invoice-${order.invoiceNumber}.pdf`,
                content: invoicePdf,
              };
              console.log("Invoice PDF generated successfully");
            }

            await sendCustomerOrderConfirmation({
              customerName: order.customerName || "Valued Customer",
              customerEmail: order.customerEmail,
              customerCompany: order.customerCompany || "Your Company",
              orderDescription: order.purchaseType || "Order",
              orderTotal: `R${Number(order.amount).toLocaleString()}`,
              orderItems: items.map((item) => ({
                type: item.type,
                description: item.description || "",
                quantity: item.quantity,
              })),
              invoiceAttachment,
            });
          } catch (emailError) {
            console.error("Failed to send customer order confirmation:", emailError);
          }
          }
        }
      }

      // Handle failed/cancelled brief payments - clean up uploaded files
      // SECURITY: Only process if intent.status === "failed" since that's only set after
      // verified payment failure (see PaymentService.handleWebhook line 370-371)
      // This prevents unverified webhooks from triggering file deletion
      if (intent && !orderCreated && intent.status === "failed") {
        const failedPaymentEvents = ["payment.failed", "payment.cancelled", "payment.declined"];
        const isFailedByEventType = eventType && failedPaymentEvents.includes(eventType);
        
        // Log if intent.status is failed but eventType doesn't match expected failure events
        if (!isFailedByEventType) {
          console.log(`Note: Intent ${intent.id} marked failed but eventType='${eventType}' is not a known failure event`);
        }
        
        // Proceed with cleanup since intent.status === "failed" implies verified failure
        {
          const metadata = intent.metadata as Record<string, any> | null;
          const pendingOrder = metadata?.pendingOrder as Record<string, any> | undefined;
          
          // Validate briefId exists and is a valid UUID format
          const briefId = pendingOrder?.briefId;
          if (briefId && typeof briefId === "string" && briefId.match(/^[0-9a-f-]{36}$/i)) {
            console.log("=== Processing Failed Brief Payment - Cleaning Up Files ===");
            console.log("Brief ID:", briefId);
            console.log("Event Type:", eventType);
            
            const brief = await storage.getBriefSubmission(briefId);
            if (brief) {
              // Only process if brief payment is still pending (prevents duplicate processing)
              if (brief.paymentStatus === "pending") {
                // Update brief payment status to failed first
                await storage.updateBriefSubmission(briefId, {
                  paymentStatus: "failed",
                });
                console.log("Brief payment status updated to failed");
                
                // Delete uploaded files from object storage
                const briefFiles = (brief.files || []) as Array<{
                  id: string;
                  fileName: string;
                  fileSize: number;
                  mimeType: string;
                  url: string;
                  uploadedAt: string;
                }>;
                
                if (briefFiles.length > 0) {
                  console.log(`Attempting to delete ${briefFiles.length} files from failed brief...`);
                  const successfullyDeleted: string[] = [];
                  const failedToDelete: string[] = [];
                  
                  for (const file of briefFiles) {
                    // Extract storage path and validate it starts with "briefs/" (security check)
                    const storagePath = file.url.replace("/api/files/", "");
                    
                    // Security: Only delete files under the briefs/ prefix to prevent path traversal
                    if (!storagePath.startsWith("briefs/") || storagePath.includes("..")) {
                      console.warn(`Skipping invalid file path: ${storagePath}`);
                      failedToDelete.push(file.fileName);
                      continue;
                    }
                    
                    try {
                      const deleted = await deleteFile(storagePath);
                      if (deleted) {
                        console.log(`Deleted file: ${storagePath}`);
                        successfullyDeleted.push(file.id);
                      } else {
                        console.warn(`Failed to delete file: ${storagePath}`);
                        failedToDelete.push(file.fileName);
                      }
                    } catch (deleteError) {
                      console.error(`Error deleting file ${storagePath}:`, deleteError);
                      failedToDelete.push(file.fileName);
                    }
                  }
                  
                  // Only remove successfully deleted files from brief record
                  // Keep references to files that failed to delete for manual cleanup
                  if (successfullyDeleted.length > 0) {
                    const remainingFiles = briefFiles.filter(f => !successfullyDeleted.includes(f.id));
                    await storage.updateBriefSubmission(briefId, {
                      files: remainingFiles,
                    });
                    console.log(`Cleaned up ${successfullyDeleted.length} files, ${remainingFiles.length} remaining`);
                  }
                  
                  if (failedToDelete.length > 0) {
                    console.warn(`Failed to delete ${failedToDelete.length} files - manual cleanup may be needed:`, failedToDelete);
                  }
                }
              } else {
                console.log(`Brief ${briefId} payment status is already ${brief.paymentStatus}, skipping cleanup`);
              }
            } else {
              console.error("Brief not found for cleanup:", briefId);
            }
            
            console.log("=== End Failed Brief Cleanup ===");
          }
        }
      }
      
      res.status(200).send("OK");
    } catch (error: any) {
      console.error("PayFast webhook error:", error);
      res.status(400).json({ error: error.message });
    }
  });

  app.post("/api/webhooks/zapper", async (req, res) => {
    try {
      const rawBody = (req as any).rawBody || JSON.stringify(req.body);
      await paymentService.handleWebhook("zapper", rawBody, req.headers as Record<string, string>);
      res.status(200).send("OK");
    } catch (error: any) {
      console.error("Zapper webhook error:", error);
      res.status(400).json({ error: error.message });
    }
  });

  app.post("/api/webhooks/applepay", async (req, res) => {
    try {
      const rawBody = (req as any).rawBody || JSON.stringify(req.body);
      await paymentService.handleWebhook("applepay", rawBody, req.headers as Record<string, string>);
      res.status(200).send("OK");
    } catch (error: any) {
      console.error("Apple Pay webhook error:", error);
      res.status(400).json({ error: error.message });
    }
  });

  // Brief payment checkout endpoint - creates PayFast checkout for pending brief payments
  app.post("/api/briefs/:briefId/checkout", async (req, res) => {
    try {
      const { briefId } = req.params;
      const { providerKey = "payfast" } = req.body;

      // Get the brief
      const brief = await storage.getBriefSubmission(briefId);
      if (!brief) {
        return res.status(404).json({ error: "Brief not found" });
      }

      // Verify the brief is pending payment
      if (brief.paymentMethod !== "online" || brief.paymentStatus !== "pending") {
        return res.status(400).json({ error: "Brief does not require online payment or has already been paid" });
      }

      // Check if user is logged in to determine pricing tier
      let isMember = false;
      const sessionToken = req.cookies?.session;
      if (sessionToken) {
        try {
          const tokenHash = hashSessionToken(sessionToken);
          const session = await storage.getSessionByTokenHash(tokenHash);
          if (session && !isExpired(session.expiresAt)) {
            isMember = true;
          }
        } catch (e) {
          // Session check failed, treat as non-member
        }
      }

      // Calculate the payment amount - member vs standard pricing
      const isBasicStudy = brief.studyType.toLowerCase().includes("basic");
      const BASIC_PRICE_STANDARD = 5500;  // R5,500 for non-members
      const BASIC_PRICE_MEMBER = 5000;    // R5,000 for members
      const PRO_PRICE_STANDARD = 50000;   // R50,000 for non-members
      const PRO_PRICE_MEMBER = 45000;     // R45,000 for members
      
      const basicPrice = isMember ? BASIC_PRICE_MEMBER : BASIC_PRICE_STANDARD;
      const proPrice = isMember ? PRO_PRICE_MEMBER : PRO_PRICE_STANDARD;
      const pricePerConcept = isBasicStudy ? basicPrice : proPrice;
      const totalAmount = pricePerConcept * brief.numIdeas;

      // Create checkout with brief metadata
      const pendingOrderData = {
        customerName: brief.submittedByName,
        customerEmail: brief.submittedByEmail,
        customerCompany: brief.companyName,
        amount: totalAmount.toFixed(2),
        currency: "ZAR",
        purchaseType: `${brief.studyType} - ${brief.numIdeas} concept${brief.numIdeas > 1 ? "s" : ""}`,
        items: [{
          type: "brief_payment",
          description: `${brief.studyType} Research Study`,
          quantity: brief.numIdeas,
          unitAmount: pricePerConcept.toFixed(2),
        }],
        briefId: briefId, // Store briefId in metadata for webhook processing
      };

      const checkout = await paymentService.createCheckoutWithPendingOrder(
        pendingOrderData,
        providerKey
      );

      // Update brief with payment intent ID for tracking
      await storage.updateBriefSubmission(briefId, {
        paymentIntentId: checkout.intentId || null,
      });

      res.status(201).json(checkout);
    } catch (error: any) {
      console.error("Brief checkout error:", error);
      res.status(400).json({ error: error.message });
    }
  });

  // User lookup endpoint - requires admin access
  app.get("/api/users/email/:email", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const { email } = req.params;
      const user = await storage.getUserByEmail(email);
      if (!user) {
        return res.status(404).json({ error: "User not found" });
      }
      res.json(redactUser(user));
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  // Admin API endpoints - All require admin authentication
  app.get("/api/admin/engagement-stats", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const users = await storage.getAllUsers();
      const companies = await storage.getAllCompanies();
      const allStudies = await storage.getAllStudies();
      
      const thirtyDaysAgo = new Date();
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
      
      const nonAdminUsers = users.filter(u => u.role !== "ADMIN");
      const activeUsers30d = nonAdminUsers.filter(u => u.lastLoginAt && new Date(u.lastLoginAt) >= thirtyDaysAgo).length;
      const neverLoggedIn = nonAdminUsers.filter(u => !u.lastLoginAt).length;
      
      let totalReportViews = 0;
      try {
        const adminUserIds = new Set(users.filter(u => u.role === "ADMIN").map(u => u.id));
        const allEvents = await storage.getActivityEventsSince(new Date(0));
        totalReportViews = allEvents.filter((e: any) => 
          (e.actionType === "view_report" || e.actionType === "view_client_report" || e.actionType === "report_view") &&
          !adminUserIds.has(e.userId)
        ).length;
      } catch (e) {
        // fallback
      }
      
      res.json({
        totalUsers: nonAdminUsers.length,
        activeUsers30d,
        totalCompanies: companies.filter(c => c.name !== "Innovatr").length,
        totalBriefs: allStudies.length,
        neverLoggedIn,
        totalReportViews,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/admin/users", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const users = await storage.getAllUsers();
      res.json(redactUsers(users));
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  app.post("/api/admin/users", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const user = await storage.createUser(req.body);
      res.status(201).json(redactUser(user));
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  app.get("/api/admin/users/:id", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const { id } = req.params;
      const user = await storage.getUser(id);
      if (!user) {
        return res.status(404).json({ error: "User not found" });
      }
      res.json(redactUser(user));
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  app.patch("/api/admin/users/:id", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const { id } = req.params;
      const { membershipTier, status, role, creditsBasic, creditsPro, companyId, company, name, memberType, email, phone, isPaidSeat } = req.body;
      
      const user = await storage.getUser(id);
      if (!user) {
        return res.status(404).json({ error: "User not found" });
      }

      // Validate email if being changed
      if (email && email !== user.email) {
        const existingUser = await storage.getUserByEmail(email);
        if (existingUser && existingUser.id !== id) {
          return res.status(400).json({ error: "Email is already in use by another user" });
        }
      }

      // Determine if this is an independent member
      const isIndependentType = memberType === "independent";
      const isIndependentCompany = companyId === "none" || companyId === "independent" || companyId === null;
      
      // Validate company exists if provided and not independent
      if (companyId && !isIndependentType && !isIndependentCompany) {
        const companyRecord = await storage.getCompany(companyId);
        if (!companyRecord) {
          return res.status(400).json({ error: "Company not found" });
        }
      }

      await storage.updateUser(id, {
        membershipTier: membershipTier || user.membershipTier,
        status: status || user.status,
        role: role || user.role,
        creditsBasic: creditsBasic !== undefined ? creditsBasic : user.creditsBasic,
        creditsPro: creditsPro !== undefined ? creditsPro : user.creditsPro,
        companyId: isIndependentType ? null : (isIndependentCompany ? null : (companyId !== undefined ? companyId : user.companyId)),
        company: isIndependentType ? null : (isIndependentCompany ? null : (company !== undefined ? company : user.company)),
        name: name !== undefined ? name : user.name,
        email: email || user.email,
        phone: phone !== undefined ? phone : user.phone,
        memberType: memberType || user.memberType || "companyUser",
        isPaidSeat: isPaidSeat !== undefined ? isPaidSeat : user.isPaidSeat,
      });

      res.json({ success: true });
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  app.get("/api/admin/overview", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const users = await storage.getAllUsers();
      const starterCount = users.filter(u => u.membershipTier === "STARTER").length;
      const growthCount = users.filter(u => u.membershipTier === "GROWTH").length;
      const scaleCount = users.filter(u => u.membershipTier === "SCALE").length;
      
      // Get active subscriptions count
      const subscriptions = await storage.getAllSubscriptions();
      const activeSubscriptions = subscriptions.filter(s => s.status === "active").length;
      
      res.json({
        totalUsers: users.length,
        starterMembers: starterCount,
        growthMembers: growthCount,
        scaleMembers: scaleCount,
        activeDeals: 0,
        activeSubscriptions,
        timestamp: new Date(),
      });
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  // Comprehensive admin analytics endpoint
  app.get("/api/admin/analytics", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const { period } = req.query;
      const now = new Date();
      let startDate: Date;
      
      let periodLabel: string;
      switch (period) {
        case "1d":
          startDate = new Date(now.getTime() - 1 * 24 * 60 * 60 * 1000);
          periodLabel = "Last 24 hrs";
          break;
        case "3d":
          startDate = new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000);
          periodLabel = "Last 3 days";
          break;
        case "7d":
          startDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
          periodLabel = "Last 7 days";
          break;
        case "30d":
          startDate = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
          periodLabel = "Last 30 days";
          break;
        case "year":
          startDate = new Date(now.getFullYear(), 0, 1);
          periodLabel = "This year";
          break;
        case "all":
          startDate = new Date(0);
          periodLabel = "All time";
          break;
        default:
          startDate = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
          periodLabel = "Last 30 days";
      }

      // Fetch all data
      const [users, companies, orders, initialStudies, briefs, subscriptions, deals] = await Promise.all([
        storage.getAllUsers(),
        storage.getAllCompanies(),
        storage.getAllOrders(),
        storage.getAllStudies(),
        storage.getAllBriefSubmissions(),
        storage.getAllSubscriptions(),
        storage.getAllDeals(),
      ]);

      // Backfill: auto-create studies for briefs that don't have one yet
      const existingBriefIds = new Set(initialStudies.filter(s => s.briefId).map(s => s.briefId));
      for (const brief of briefs) {
        if (!existingBriefIds.has(brief.id)) {
          try {
            const isBasic = brief.studyType?.toLowerCase().includes("basic");
            await storage.createStudy({
              briefId: brief.id,
              companyId: brief.companyId || undefined,
              companyName: brief.companyName,
              title: `${brief.companyBrand || brief.companyName} - ${isBasic ? "Test24 Basic" : "Test24 Pro"}`,
              description: brief.researchObjective?.slice(0, 200) || "",
              studyType: isBasic ? "basic" : "pro",
              status: brief.status === "in_progress" ? "AUDIENCE_LIVE" : "NEW",
              isTest24: true,
              tags: [brief.companyName, isBasic ? "basic" : "pro", brief.industry || ""].filter(Boolean),
              submittedByEmail: brief.submittedByEmail,
              submittedByName: brief.submittedByName || undefined,
            });
          } catch (e) {
            // Skip if study creation fails (e.g. duplicate)
          }
        }
      }
      // Re-fetch studies after backfill
      const studies = await storage.getAllStudies();
      const allClientReports = await storage.getAllClientReports();
      const companyMap = new Map(companies.map(c => [c.id, c.name]));

      // Filter data by period
      const filterByDate = <T extends { createdAt: Date | string }>(items: T[]) => 
        items.filter((i: T) => new Date(i.createdAt) >= startDate);

      const periodUsers = filterByDate(users);
      const periodOrders = filterByDate(orders);
      const periodBriefs = filterByDate(briefs);
      const periodStudies = filterByDate(studies);

      // Calculate metrics (exclude Innovatr's fictional credits from totals)
      const realCompanies = companies.filter(c => c.name !== "Innovatr");
      const totalBasicCredits = realCompanies.reduce((sum: number, c) => sum + (c.basicCreditsTotal || 0), 0);
      const usedBasicCredits = realCompanies.reduce((sum: number, c) => sum + (c.basicCreditsUsed || 0), 0);
      const totalProCredits = realCompanies.reduce((sum: number, c) => sum + (c.proCreditsTotal || 0), 0);
      const usedProCredits = realCompanies.reduce((sum: number, c) => sum + (c.proCreditsUsed || 0), 0);

      const orderTotals = periodOrders.reduce((sum: number, o) => sum + parseFloat(String(o.amount) || "0"), 0);
      
      // Studies by company for bar chart
      const studiesByCompany = companies.map((c) => ({
        name: c.name,
        studies: studies.filter((s) => s.companyId === c.id).length,
        basicCredits: c.basicCreditsUsed || 0,
        proCredits: c.proCreditsUsed || 0,
      })).filter((c) => c.studies > 0 || c.basicCredits > 0 || c.proCredits > 0);

      // Orders by month for trend chart
      const ordersByMonth: Record<string, { month: string; orders: number; revenue: number }> = {};
      orders.forEach((o) => {
        const date = new Date(o.createdAt);
        const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
        if (!ordersByMonth[key]) {
          ordersByMonth[key] = { month: key, orders: 0, revenue: 0 };
        }
        ordersByMonth[key].orders++;
        ordersByMonth[key].revenue += parseFloat(String(o.amount) || "0");
      });
      const orderTrend = Object.values(ordersByMonth).sort((a, b) => a.month.localeCompare(b.month)).slice(-12);

      // Studies by month
      const studiesByMonth: Record<string, number> = {};
      studies.forEach((s) => {
        const date = new Date(s.createdAt);
        const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
        studiesByMonth[key] = (studiesByMonth[key] || 0) + 1;
      });
      const studyTrend = Object.entries(studiesByMonth)
        .map(([month, count]) => ({ month, studies: count }))
        .sort((a, b) => a.month.localeCompare(b.month))
        .slice(-12);

      // Study stats for Research Snapshot (using studies table, not briefs)
      const briefStats = {
        new: studies.filter((s) => s.status === "NEW" || s.status === "new").length,
        inProgress: studies.filter((s) => 
          ["in_progress", "IN_PROGRESS", "AUDIENCE_LIVE", "ANALYSING_DATA"].includes(s.status)
        ).length,
        completed: studies.filter((s) => 
          s.status === "COMPLETED" || s.status === "completed" || s.status === "complete"
        ).length,
        onHold: studies.filter((s) => s.status === "ON_HOLD" || s.status === "on_hold").length,
      };

      // Credits by company for prediction
      const creditUsageRate = studiesByCompany.map((c) => {
        const company = companies.find((co) => co.name === c.name);
        if (!company) return null;
        const remaining = (company.basicCreditsTotal || 0) - (company.basicCreditsUsed || 0);
        return {
          name: c.name,
          remaining,
          used: c.basicCredits,
          rate: c.basicCredits / Math.max(1, studies.filter((s) => s.companyId === company.id).length),
        };
      }).filter(Boolean) as { name: string; remaining: number; used: number; rate: number }[];

      // Find company most likely to run out
      const nextToRunOut = creditUsageRate
        .filter((c) => c.remaining > 0 && c.rate > 0)
        .sort((a, b) => a.remaining / a.rate - b.remaining / b.rate)[0];

      // Get Test24 studies - all studies marked as Test24, sorted: in-progress first, then completed
      const statusOrder: Record<string, number> = {
        "AUDIENCE_LIVE": 0, "ANALYSING_DATA": 1, "IN_PROGRESS": 2, "NEW": 3, "COMPLETED": 4
      };
      const test24Studies = studies
        .filter((s) => s.isTest24)
        .sort((a, b) => {
          const oa = statusOrder[a.status] ?? 5;
          const ob = statusOrder[b.status] ?? 5;
          if (oa !== ob) return oa - ob;
          return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        })
        .map((s) => ({
          id: s.id,
          title: s.title,
          companyName: s.companyName,
          status: s.status,
          studyType: s.studyType,
          isTest24: s.isTest24,
          submittedByName: s.submittedByName || "Unknown",
          createdAt: s.createdAt,
          deliveryDate: s.deliveryDate,
          clientReportId: s.clientReportId || null,
        }));

      // Get all reports for free reports library (only PUBLIC access level)
      const reports = await storage.getAllReports();
      const freeReports = reports
        .filter((r) => r.status === "published" && !r.isArchived && (r.accessLevel === "PUBLIC" || r.accessLevel === "public"))
        .sort((a, b) => new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime())
        .map((r) => ({
          id: r.id,
          title: r.title,
          category: r.category || "General",
          accessLevel: r.accessLevel,
          status: r.status,
          date: r.date || r.createdAt,
          topics: r.topics || [],
        }));

      // Calendar "this month" for absolute counters (always calendar-month, not period-dependent)
      const calendarMonthStart = new Date(now.getFullYear(), now.getMonth(), 1);
      const usersThisMonth = users.filter((u) => new Date(u.createdAt) >= calendarMonthStart).length;
      const companiesThisMonth = companies.filter((c) => new Date(c.createdAt) >= calendarMonthStart).length;
      
      // Period-based "new" counters for sub-labels that respond to period selector
      const newUsersInPeriod = users.filter((u) => new Date(u.createdAt) >= startDate).length;
      const newCompaniesInPeriod = companies.filter((c) => new Date(c.createdAt) >= startDate).length;
      
      // Count PUBLIC reports (truly free to all)
      const freeReportsCount = reports.filter((r) => 
        r.status === "published" && 
        !r.isArchived && 
        (r.accessLevel === "PUBLIC" || r.accessLevel === "public")
      ).length;

      // Combined "My Research" — all studies + standalone client_reports (not already linked via study.clientReportId)
      const linkedClientReportIds = new Set(studies.map(s => s.clientReportId).filter(Boolean));
      const standaloneClientReports = allClientReports.filter(cr => !linkedClientReportIds.has(cr.id));
      
      const allResearchItems: {
        id: string; title: string; companyName: string; status: string;
        studyType: string | null; clientReportId: string | null;
        deliveryDate: Date | string | null; kind: "study" | "report";
      }[] = [
        ...studies.map(s => ({
          id: s.id, title: s.title, companyName: s.companyName || "",
          status: s.status, studyType: s.studyType || null,
          clientReportId: s.clientReportId || null,
          deliveryDate: s.deliveryDate || null, kind: "study" as const,
        })),
        ...standaloneClientReports.map(cr => ({
          id: cr.id, title: cr.title,
          companyName: cr.companyId ? (companyMap.get(cr.companyId) || "") : "",
          status: cr.status || "Completed",
          studyType: cr.studyType || null, clientReportId: null,
          deliveryDate: cr.deliveredAt || null, kind: "report" as const,
        })),
      ].sort((a, b) => {
        const activeStatuses = ["AUDIENCE_LIVE","ANALYSING_DATA","IN_PROGRESS","NEW","Brief Submitted","In Progress"];
        const aActive = activeStatuses.some(s => a.status?.includes(s));
        const bActive = activeStatuses.some(s => b.status?.includes(s));
        if (aActive !== bActive) return aActive ? -1 : 1;
        return a.title.localeCompare(b.title);
      });
      
      const researchStats = {
        total: allResearchItems.length,
        active: allResearchItems.filter(i => {
          const s = i.status?.toLowerCase();
          return s && !s.includes("complet") && s !== "";
        }).length,
        completed: allResearchItems.filter(i => i.status?.toLowerCase().includes("complet")).length,
      };

      // Test24 tracker stats — all-time totals stay all-time; period stats use startDate
      const test24BasicTotal = studies.filter((s) => s.isTest24 && s.studyType === "basic").length;
      const test24ProTotal = studies.filter((s) => s.isTest24 && s.studyType === "pro").length;
      const test24InPeriod = studies.filter((s) => s.isTest24 && new Date(s.createdAt) >= startDate);
      const test24BasicThisMonth = test24InPeriod.filter((s) => s.studyType === "basic").length;
      const test24ProThisMonth = test24InPeriod.filter((s) => s.studyType === "pro").length;
      const test24InProgress = studies.filter((s) => 
        s.isTest24 && 
        (s.status === "in_progress" || s.status === "AUDIENCE_LIVE" || s.status === "ANALYSING_DATA" || s.status === "IN_PROGRESS")
      ).length;
      const test24CompletedBasic = studies.filter((s) => s.isTest24 && s.studyType === "basic" && s.status === "COMPLETED").length;
      const test24CompletedPro = studies.filter((s) => s.isTest24 && s.studyType === "pro" && s.status === "COMPLETED").length;
      const test24Completed = test24CompletedBasic + test24CompletedPro;

      // Activity metrics — now use startDate so they respond to the selected period
      const recentActivity = await storage.getActivityEventsSince(startDate);
      const loginFailures = recentActivity.filter(a => a.actionType === "login_failed").length;
      const passwordResetRequests = recentActivity.filter(a => a.actionType === "password_reset_requested").length;
      const passwordResetCompletions = recentActivity.filter(a => a.actionType === "password_reset_completed").length;
      const totalLogins = recentActivity.filter(a => a.actionType === "login").length;
      
      const activeUsersInPeriod = new Set(
        recentActivity.filter(a => a.actionType === "login").map(a => a.userId)
      ).size;
      
      const usersNeverLoggedIn = users.filter(u => !u.lastLoginAt).length;
      const usersInactive30Days = users.filter(u => {
        if (!u.lastLoginAt) return true;
        const lastLogin = new Date(u.lastLoginAt);
        const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
        return lastLogin < thirtyDaysAgo;
      }).length;

      res.json({
        metrics: {
          totalUsers: users.length,
          totalCompanies: companies.length,
          activeSubscriptions: subscriptions.filter((s) => s.status === "active").length,
          activeStudies: studies.filter((s) => s.status === "in_progress" || s.status === "AUDIENCE_LIVE" || s.status === "ANALYSING_DATA").length,
          briefsThisPeriod: periodBriefs.length,
          reportsPublished: reports.filter((r) => r.status === "published").length,
          freeReportsCount,
          creditsRemaining: {
            basic: totalBasicCredits - usedBasicCredits,
            pro: totalProCredits - usedProCredits,
          },
          newUsersThisMonth: usersThisMonth,
          newCompaniesThisMonth: companiesThisMonth,
          newUsersInPeriod,
          newCompaniesInPeriod,
        },
        authActivity: {
          loginsThisMonth: totalLogins,
          loginFailuresThisMonth: loginFailures,
          passwordResetRequestsThisMonth: passwordResetRequests,
          passwordResetCompletionsThisMonth: passwordResetCompletions,
          activeUsersThisMonth: activeUsersInPeriod,
          usersNeverLoggedIn,
          usersInactive30Days,
        },
        periodLabel,
        test24Stats: {
          totalBasic: test24BasicTotal,
          totalPro: test24ProTotal,
          completedBasic: test24CompletedBasic,
          completedPro: test24CompletedPro,
          completed: test24Completed,
          basicThisMonth: test24BasicThisMonth,
          proThisMonth: test24ProThisMonth,
          inProgress: test24InProgress,
          briefsInPipeline: briefs.filter((b) => b.status !== "completed").length,
        },
        people: {
          newUsers: periodUsers.length,
          newCompanies: filterByDate(companies).length,
          topActiveCompany: studiesByCompany.sort((a, b) => b.studies - a.studies)[0]?.name || "N/A",
          usersByTier: {
            starter: users.filter((u) => u.membershipTier === "STARTER").length,
            growth: users.filter((u) => u.membershipTier === "GROWTH").length,
            scale: users.filter((u) => u.membershipTier === "SCALE").length,
            custom: users.filter((u) => u.membershipTier === "CUSTOM").length,
          },
        },
        revenue: {
          ordersThisPeriod: periodOrders.length,
          totalOrderValue: orderTotals,
          averageOrderValue: periodOrders.length > 0 ? orderTotals / periodOrders.length : 0,
          creditsPurchased: totalBasicCredits + totalProCredits,
          creditsUsed: usedBasicCredits + usedProCredits,
          nextToRunOut: nextToRunOut?.name || "N/A",
        },
        pipeline: {
          totalBriefs: studies.length,
          briefStats,
          activeStudies: studies.filter((s) => s.status !== "complete" && s.status !== "COMPLETED").length,
          studyTrend,
        },
        charts: {
          studiesByCompany,
          orderTrend,
          studyTrend,
        },
        test24Studies,
        allResearchItems,
        researchStats,
        freeReports,
        activeDeals: deals.filter((d) => d.isActive).length,
        reportEngagement: await storage.getGlobalReportEngagement(startDate),
        timestamp: new Date(),
      });
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  // Orders endpoints
  app.get("/api/admin/orders", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const orders = await storage.getAllOrders();
      const ordersWithItems = await Promise.all(
        orders.map(async (order) => ({
          ...order,
          items: await storage.getOrderItems(order.id),
        }))
      );
      res.json(ordersWithItems);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  app.patch("/api/admin/orders/:id", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const { id } = req.params;
      const { status } = req.body;
      
      const order = await storage.getOrder(id);
      if (!order) {
        return res.status(404).json({ error: "Order not found" });
      }

      const validStatuses = ["pending", "processing", "completed", "paid", "failed"];
      if (!validStatuses.includes(status)) {
        return res.status(400).json({ error: `Invalid status. Must be one of: ${validStatuses.join(", ")}` });
      }

      await storage.updateOrder(id, { status });

      // Auto-allocate credits when order is marked as completed or paid (idempotent - only on first transition)
      if ((status === "completed" || status === "paid") && order.status !== "completed" && order.status !== "paid") {
        try {
          // Find the user's company to credit
          let companyId: string | null = null;
          if (order.userId) {
            const orderUser = await storage.getUser(order.userId);
            if (orderUser?.companyId) {
              companyId = orderUser.companyId;
            }
          }
          // If no userId, try to find user by email
          if (!companyId && order.customerEmail) {
            const users = await storage.getAllUsers();
            const matchedUser = users.find(u => u.email === order.customerEmail);
            if (matchedUser?.companyId) {
              companyId = matchedUser.companyId;
            }
          }

          // Parse credit info from order items or purchase type
          if (companyId) {
            const orderItems = await storage.getOrderItems(order.id);
            const purchaseDesc = (order.purchaseType || "").toLowerCase();
            
            for (const item of orderItems) {
              const desc = (item.description || "").toLowerCase();
              const qty = item.quantity || 1;
              
              if (desc.includes("basic") && desc.includes("credit")) {
                const company = await storage.getCompany(companyId);
                if (company) {
                  const newTotal = (company.basicCreditsTotal || 0) + qty;
                  await storage.updateCompany(companyId, { basicCreditsTotal: newTotal });
                  await storage.createCreditLedgerEntry({
                    companyId,
                    creditType: "basic",
                    transactionType: "purchase",
                    amount: qty,
                    balanceAfter: newTotal - (company.basicCreditsUsed || 0),
                    description: `Order ${order.id.slice(0, 8)}: ${item.description}`,
                    userId: order.userId || null,
                  });
                }
              } else if (desc.includes("pro") && desc.includes("credit")) {
                const company = await storage.getCompany(companyId);
                if (company) {
                  const newTotal = (company.proCreditsTotal || 0) + qty;
                  await storage.updateCompany(companyId, { proCreditsTotal: newTotal });
                  await storage.createCreditLedgerEntry({
                    companyId,
                    creditType: "pro",
                    transactionType: "purchase",
                    amount: qty,
                    balanceAfter: newTotal - (company.proCreditsUsed || 0),
                    description: `Order ${order.id.slice(0, 8)}: ${item.description}`,
                    userId: order.userId || null,
                  });
                }
              }
            }

            // Fallback: check purchase type if no items matched
            if (orderItems.length === 0 && companyId) {
              if (purchaseDesc.includes("basic") && purchaseDesc.includes("credit")) {
                const company = await storage.getCompany(companyId);
                if (company) {
                  const newTotal = (company.basicCreditsTotal || 0) + 1;
                  await storage.updateCompany(companyId, { basicCreditsTotal: newTotal });
                  await storage.createCreditLedgerEntry({
                    companyId,
                    creditType: "basic",
                    transactionType: "purchase",
                    amount: 1,
                    balanceAfter: newTotal - (company.basicCreditsUsed || 0),
                    description: `Order ${order.id.slice(0, 8)}: ${order.purchaseType}`,
                    userId: order.userId || null,
                  });
                }
              } else if (purchaseDesc.includes("pro") && purchaseDesc.includes("credit")) {
                const company = await storage.getCompany(companyId);
                if (company) {
                  const newTotal = (company.proCreditsTotal || 0) + 1;
                  await storage.updateCompany(companyId, { proCreditsTotal: newTotal });
                  await storage.createCreditLedgerEntry({
                    companyId,
                    creditType: "pro",
                    transactionType: "purchase",
                    amount: 1,
                    balanceAfter: newTotal - (company.proCreditsUsed || 0),
                    description: `Order ${order.id.slice(0, 8)}: ${order.purchaseType}`,
                    userId: order.userId || null,
                  });
                }
              }
            }
          }
        } catch (creditError) {
          console.error("Auto-credit allocation failed:", creditError);
        }
      }

      const updatedOrder = await storage.getOrder(id);
      res.json(updatedOrder);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  // Public reports endpoint (excludes company-only reports)
  app.get("/api/reports", async (req, res) => {
    try {
      // Auto-process scheduled reports before returning results
      await storage.processScheduledReports();
      
      const reports = await storage.getAllReports();
      // Filter to only published, non-archived reports for public access
      // Exclude any reports with clientCompanyIds (those are company-specific)
      const publicReports = reports.filter(r => 
        r.status === "published" && 
        !r.isArchived &&
        (!r.clientCompanyIds || r.clientCompanyIds.length === 0)
      );
      res.json(publicReports);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  // Get single report by slug (public endpoint - excludes client-specific reports)
  app.get("/api/reports/:slug", async (req, res) => {
    try {
      const { slug } = req.params;
      const reports = await storage.getAllReports();
      const report = reports.find(r => 
        r.slug === slug && 
        r.status === "published" && 
        !r.isArchived &&
        (!r.clientCompanyIds || r.clientCompanyIds.length === 0)
      );
      
      if (!report) {
        return res.status(404).json({ error: "Report not found" });
      }
      
      res.json(report);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  // Check if there are new trends/reports since user's last visit
  app.get("/api/trends/has-new", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const sessionUser = req.user!;
      const reports = await storage.getAllReports();
      const publishedReports = reports.filter(r => r.status === "published" && !r.isArchived);
      
      if (publishedReports.length === 0) {
        return res.json({ hasNew: false });
      }
      
      const latestReportDate = publishedReports.reduce((latest, r) => {
        const d = new Date(r.date);
        return d > latest ? d : latest;
      }, new Date(0));

      const userLastSeen = sessionUser.trendsLastSeenAt ? new Date(sessionUser.trendsLastSeenAt) : null;
      const hasNew = !userLastSeen || latestReportDate > userLastSeen;
      
      res.json({ hasNew });
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  // Mark trends as seen (update user's last seen timestamp)
  app.post("/api/trends/mark-seen", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const sessionUser = req.user!;
      await storage.updateUser(sessionUser.id, { trendsLastSeenAt: new Date() });
      res.json({ success: true });
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  // Member single report by slug (authenticated, includes client-specific reports for user's company)
  app.get("/api/member/reports/:slug", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const { slug } = req.params;
      const sessionUser = req.user!;
      const userCompanyId = sessionUser.companyId;
      const reports = await storage.getAllReports();
      
      // Members can see public reports and reports assigned to the active company.
      const report = reports.find(r => {
        if (r.slug !== slug || r.status !== "published" || r.isArchived) {
          return false;
        }
        // Public report (no client company IDs)
        if (!r.clientCompanyIds || r.clientCompanyIds.length === 0) {
          return true;
        }
        // Client-specific report for user's company
        return userCompanyId && r.clientCompanyIds.includes(userCompanyId);
      });
      
      if (!report) {
        return res.status(404).json({ error: "Report not found" });
      }
      
      res.json(report);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  // AI recommendation reasons for reports
  app.post("/api/member/reports/recommendation-reasons", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const { reports, companyIndustry } = req.body as {
        reports: { id: string; title: string; category: string; teaser?: string; industry?: string }[];
        companyIndustry?: string;
      };
      if (!reports?.length) return res.json({ reasons: {} });

      const { default: OpenAI } = await import("openai");
      const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

      const reportList = reports
        .map((r) => `ID:${r.id} | "${r.title}" | ${r.category}${r.industry ? ` | ${r.industry}` : ""}${r.teaser ? ` | ${r.teaser.substring(0, 80)}` : ""}`)
        .join("\n");

      const industryCtx = companyIndustry ? `a company in the "${companyIndustry}" sector` : "this company";

      const chat = await openai.chat.completions.create({
        model: "gpt-4o-mini",
        messages: [{
          role: "user",
          content: `Generate a 4-6 word reason why each market research report is relevant to ${industryCtx}. Be specific and punchy (e.g. "Matches your FMCG audience", "Key rival pricing data"). Reply ONLY with valid JSON: {"<reportId>": "<reason>", ...}\n\nReports:\n${reportList}`,
        }],
        max_completion_tokens: 300,
        temperature: 0.7,
      });

      const text = chat.choices[0]?.message?.content?.trim() || "{}";
      let reasons: Record<string, string> = {};
      try {
        const m = text.match(/\{[\s\S]*\}/);
        if (m) reasons = JSON.parse(m[0]);
      } catch {}

      res.json({ reasons });
    } catch (err: any) {
      res.status(500).json({ error: err?.message });
    }
  });

  // Member reports endpoint (authenticated, includes client-specific reports)
  app.get("/api/member/reports", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const sessionUser = req.user!;
      const userCompanyId = sessionUser.companyId;
      const reports = await storage.getAllReports();
      
      // Resolve the user's industry groups for trend-report filtering
      const { resolveIndustryGroups } = await import("./pdf-library");
      const company = userCompanyId ? await storage.getCompany(userCompanyId) : null;
      const industryGroups = resolveIndustryGroups(company?.industry ?? null);

      /**
       * Maps a report's `industry` field to the set of audience tags whose members
       * should see it. "cross-industry" means everyone can see it.
       */
      const resolveReportAudience = (reportIndustry: string | null | undefined): string[] => {
        if (!reportIndustry) return ["cross-industry"];
        const k = reportIndustry.toLowerCase().trim();
        if (/bank|financ|fintech|insur/.test(k))           return ["finance"];
        if (/^fmcg$/.test(k))                              return ["fmcg", "food", "beverage", "qsr", "retail"];
        if (/^food$|food manufactur|food prod/.test(k))    return ["food", "beverage", "fmcg"];
        if (/beverag|drink|wine|spirit|brew|alco/.test(k)) return ["beverage", "food", "fmcg"];
        if (/beauty|cosmetic|skincare|hair/.test(k))       return ["beauty"];
        if (/personal care/.test(k))                       return ["beauty", "health"];
        if (/health|wellness|pharma|medical|nutrition|fitness/.test(k)) return ["health", "beauty"];
        if (/retail|ecommerce|e-commerce|supermarket|grocery/.test(k)) return ["retail", "food", "beverage"];
        if (/agri|farm|crop/.test(k))                      return ["food"];
        if (/restaurant|qsr|quick service|fast food/.test(k)) return ["qsr", "food", "beverage"];
        // Services, Inside, IRL, general / unrecognised → cross-industry (everyone)
        return ["cross-industry"];
      };
      
      // Filter reports based on access rules for regular users
      const filteredReports = reports.filter(r => {
        // Must be published and not archived
        if (r.status !== "published" || r.isArchived) return false;

        // Client-specific reports: only show to the linked company
        if (r.clientCompanyIds && r.clientCompanyIds.length > 0) {
          return !!(userCompanyId && r.clientCompanyIds.includes(userCompanyId));
        }

        // All public trend reports are visible to every member regardless of industry.
        // Industry is used client-side for "My Industry" / "General Market" filtering only.
        return true;
      });

      res.json(filteredReports);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  // Reports endpoints
  app.get("/api/admin/reports", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const reports = await storage.getAllReports();
      res.json(reports);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  app.post("/api/admin/reports", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const validatedData = insertReportSchema.parse(req.body);
      const report = await storage.createReport(validatedData);
      // Trigger PDF extraction if a PDF file was attached
      if (report.pdfUrl) {
        let sp = report.pdfUrl; while (sp.startsWith("/api/files/")) sp = sp.slice("/api/files/".length);
        const fn = sp.split("/").pop() ?? "report.pdf";
        extractAndStore("report", report.id, sp, fn).catch(console.error);
      }
      res.status(201).json(report);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  app.patch("/api/admin/reports/:id", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const { id } = req.params;
      const report = await storage.getReport(id);
      if (!report) {
        return res.status(404).json({ error: "Report not found" });
      }
      await storage.updateReport(id, req.body);
      // Re-extract when the PDF URL changes
      if (req.body.pdfUrl) {
        let sp = req.body.pdfUrl; while (sp.startsWith("/api/files/")) sp = sp.slice("/api/files/".length);
        const fn = sp.split("/").pop() ?? "report.pdf";
        extractAndStore("report", id, sp, fn).catch(console.error);
      }
      res.json({ success: true });
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  // Publish report immediately
  app.post("/api/admin/reports/:id/publish-now", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const { id } = req.params;
      const report = await storage.getReport(id);
      if (!report) {
        return res.status(404).json({ error: "Report not found" });
      }
      await storage.updateReport(id, { status: "published", publishAt: null });
      res.json({ success: true, message: "Report published successfully" });
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  // Process scheduled reports (auto-publish and auto-unpublish)
  app.post("/api/admin/reports/process-scheduled", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const result = await storage.processScheduledReports();
      res.json({ 
        success: true, 
        published: result.published, 
        unpublished: result.unpublished,
        message: `Processed ${result.published} published, ${result.unpublished} unpublished`
      });
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  // Report file upload endpoint (PDF, PPTX, images)
  app.post("/api/admin/reports/upload", requireAdmin, reportFileUpload.single("file"), async (req: AuthenticatedRequest, res) => {
    try {
      const file = req.file;
      const fileType = req.body.fileType || "pdf"; // "pdf", "thumbnail", "cover"
      
      if (!file) {
        return res.status(400).json({ error: "No file uploaded" });
      }

      const timestamp = Date.now();
      const originalName = file.originalname;
      const lastDotIndex = originalName.lastIndexOf(".");
      const baseName = lastDotIndex > 0 ? originalName.slice(0, lastDotIndex) : originalName;
      const extension = lastDotIndex > 0 ? originalName.slice(lastDotIndex) : "";
      
      // Sanitize filename
      const sanitizedBaseName = baseName
        .replace(/[^a-zA-Z0-9._-]/g, "-")
        .replace(/--+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 100);
      
      // Determine storage path based on file type
      let storagePath: string;
      if (fileType === "thumbnail" || fileType === "cover") {
        storagePath = `reports/images/${sanitizedBaseName}_${timestamp}${extension}`;
      } else {
        storagePath = `reports/${sanitizedBaseName}_${timestamp}${extension}`;
      }

      // Upload to object storage
      await uploadFile(file.buffer, storagePath);

      // Return the URL path
      const fileUrl = `/api/files/${storagePath}`;
      
      res.json({
        success: true,
        url: fileUrl,
        fileName: originalName,
        fileSize: file.size,
        mimeType: file.mimetype,
      });
    } catch (error: any) {
      console.error("Report file upload error:", error);
      res.status(500).json({ error: error.message || "File upload failed" });
    }
  });

  // Delete report
  app.delete("/api/admin/reports/:id", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const { id } = req.params;
      const report = await storage.getReport(id);
      if (!report) {
        return res.status(404).json({ error: "Report not found" });
      }
      
      // Permanently delete the report
      await storage.deleteReport(id);
      res.json({ success: true });
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  // List all PDF extraction statuses
  app.get("/api/admin/report-extracts", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const extracts = await storage.listReportExtracts();
      res.json(extracts);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Trigger re-extraction for a library report
  app.post("/api/admin/reports/:id/extract", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const { id } = req.params;
      const report = await storage.getReport(id);
      if (!report) return res.status(404).json({ error: "Report not found" });
      if (!report.pdfUrl) return res.status(400).json({ error: "Report has no PDF attached" });
      let sp = report.pdfUrl; while (sp.startsWith("/api/files/")) sp = sp.slice("/api/files/".length);
      const fn = sp.split("/").pop() ?? "report.pdf";
      extractAndStore("report", id, sp, fn).catch(console.error);
      res.json({ success: true, message: "Extraction started" });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Upload a PDF directly to a library report and trigger extraction
  app.post("/api/admin/reports/:id/upload-pdf", requireAdmin, reportFileUpload.single("pdf"), async (req: AuthenticatedRequest, res) => {
    try {
      const { id } = req.params;
      const file = req.file;
      if (!file) return res.status(400).json({ error: "No file uploaded" });
      const report = await storage.getReport(id);
      if (!report) return res.status(404).json({ error: "Report not found" });
      const storagePath = `reports/${id.slice(0, 8)}_${Date.now()}.pdf`;
      await uploadFile(file.buffer, storagePath);
      const pdfUrl = `/api/files/${storagePath}`;
      await storage.updateReport(id, { pdfUrl } as any);
      extractAndStore("report", id, storagePath, file.originalname).catch(console.error);
      res.json({ success: true, pdfUrl });
    } catch (err: any) {
      res.status(500).json({ error: err?.message ?? "Upload failed" });
    }
  });

  // Backfill report_extracts from body text for reports with body content but failed/missing extraction
  app.post("/api/admin/reports/backfill-body", requireAdmin, async (_req: AuthenticatedRequest, res) => {
    try {
      const [allReports, allExtracts] = await Promise.all([
        storage.getAllReports(),
        storage.listReportExtracts(),
      ]);
      const extractMap = new Map(allExtracts.filter(e => e.sourceType === "report").map(e => [e.sourceId, e]));
      const toBackfill = allReports.filter(r => {
        const body = (r as any).body as string | null;
        if (!body || body.trim().length < 50) return false;
        const extract = extractMap.get(r.id);
        return !extract || extract.status === "failed" || !extract.extractedText;
      });
      if (toBackfill.length === 0) return res.json({ success: true, queued: 0 });
      (async () => {
        for (const report of toBackfill) {
          try {
            const text = [(report as any).title, (report as any).teaser, (report as any).body].filter(Boolean).join("\n\n");
            const wordCount = text.split(/\s+/).filter(Boolean).length;
            await storage.upsertReportExtract({
              sourceType: "report", sourceId: report.id,
              storagePath: "body_text", fileName: (report as any).title,
              status: "extracted", extractedText: text,
              pageCount: null, wordCount, errorMessage: null, extractedAt: new Date(),
            } as any);
          } catch (e) { console.warn(`[backfill-body] ${report.id}:`, e); }
        }
      })().catch(console.error);
      res.json({ success: true, queued: toBackfill.length });
    } catch (err: any) {
      res.status(500).json({ error: err?.message ?? "Backfill failed" });
    }
  });

  // Extract PDF for a single library report (admin only)
  app.post("/api/admin/reports/:id/extract-pdf", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const { id } = req.params;
      const report = await storage.getReport(id);
      if (!report) return res.status(404).json({ error: "Report not found" });
      const pdfUrl = (report as any).pdfUrl as string | null;
      if (!pdfUrl) return res.status(400).json({ error: "Report has no pdfUrl" });
      // SSRF guard: only allow relative paths rooted at /api/files/ or known storage prefixes.
      // Reject any absolute URL that is not our own loopback so we cannot be used to probe internal networks.
      const isRelative = pdfUrl.startsWith("/");
      const isTrustedAbsolute = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(pdfUrl);
      if (!isRelative && !isTrustedAbsolute) {
        return res.status(400).json({ error: "Report pdfUrl must be a relative path (e.g. /api/files/…)" });
      }

      res.json({ ok: true, message: "Extraction queued" });

      (async () => {
        try {
          const { extractDocumentText } = await import("./data-manager-extractor");
          const baseUrl = `http://127.0.0.1:${process.env.PORT ?? 5000}`;
          const absoluteUrl = isRelative ? `${baseUrl}${pdfUrl}` : pdfUrl;
          const fetchRes = await fetch(absoluteUrl);
          if (!fetchRes.ok) throw new Error(`HTTP ${fetchRes.status} fetching PDF`);
          const arrayBuf = await fetchRes.arrayBuffer();
          const buf = Buffer.from(arrayBuf);
          const result = await extractDocumentText(buf, "pdf", report.title, id);
          if (result.text && result.characterCount > 50) {
            const wordCount = result.text.split(/\s+/).filter(Boolean).length;
            await storage.upsertReportExtract({
              sourceType: "report", sourceId: id,
              storagePath: pdfUrl, fileName: report.title,
              status: "extracted", extractedText: result.text,
              pageCount: result.pageCount, wordCount, errorMessage: null, extractedAt: new Date(),
            } as any);
            await storage.updateReport(id, { body: result.text } as any);
            console.log(`[extract-pdf] Extracted text from library report "${report.title}" (${wordCount} words)`);
          } else {
            // No text found — treat as scanned/image PDF (not a processing failure)
            await storage.upsertReportExtract({
              sourceType: "report", sourceId: id,
              storagePath: pdfUrl, fileName: report.title,
              status: "scanned_pdf", extractedText: null,
              pageCount: null, wordCount: 0,
              errorMessage: result.error ?? "No text extracted — likely a scanned PDF", extractedAt: new Date(),
            } as any);
            console.warn(`[extract-pdf] No text extracted from "${report.title}" — marked as scanned_pdf`);
          }
        } catch (e: any) {
          console.error(`[extract-pdf] Error for report ${id}:`, e?.message);
        }
      })().catch(console.error);
    } catch (err: any) {
      res.status(500).json({ error: err?.message ?? "Extract failed" });
    }
  });

  // Report Analytics Endpoints
  app.get("/api/admin/reports/:id/analytics", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const { id } = req.params;
      const range = (req.query.range as 'today' | '30d' | '12m') || '30d';
      
      const report = await storage.getReport(id);
      if (!report) {
        return res.status(404).json({ error: "Report not found" });
      }
      
      const analytics = await storage.getReportAnalytics(id, range);
      res.json(analytics);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  app.get("/api/admin/reports/:id/viewers", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const { id } = req.params;
      
      const report = await storage.getReport(id);
      if (!report) {
        return res.status(404).json({ error: "Report not found" });
      }
      
      const viewers = await storage.getReportViewers(id);
      res.json(viewers);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  // Record report event (public endpoint with optional authentication)
  app.post("/api/reports/:id/events", async (req, res) => {
    try {
      const { id } = req.params;
      const { eventType, sessionId, metadata } = req.body;
      
      if (!eventType || !['view', 'download'].includes(eventType)) {
        return res.status(400).json({ error: "Invalid event type" });
      }
      
      const report = await storage.getReport(id);
      if (!report) {
        return res.status(404).json({ error: "Report not found" });
      }
      
      // Determine if this is a member or guest
      let userId: string | null = null;
      let actorType: 'member' | 'guest' = 'guest';
      let memberTier: string | null = null;
      let userName: string | null = null;
      let userEmail: string | null = null;
      let companyName: string | null = null;
      
      // Check for session cookie
      const sessionToken = req.cookies?.session;
      if (sessionToken) {
        const { hashSessionToken } = await import("./auth/password");
        const tokenHash = hashSessionToken(sessionToken);
        const session = await storage.getSessionByTokenHash(tokenHash);
        if (session) {
          const user = await storage.getUser(session.userId);
          if (user) {
            userId = user.id;
            actorType = 'member';
            memberTier = user.membershipTier;
            userName = user.name || null;
            userEmail = user.email;
            if (user.companyId) {
              const company = await storage.getCompany(user.companyId);
              companyName = company?.name || null;
            }
          }
        }
      }
      
      // Create the event
      const event = await storage.createReportEvent({
        reportId: id,
        userId,
        sessionId: sessionId || null,
        eventType,
        actorType,
        memberTier,
        metadata: metadata || null,
      });
      
      // Increment view/download count on the report
      if (eventType === 'view') {
        await storage.updateReport(id, { viewCount: (report.viewCount || 0) + 1 });
      } else if (eventType === 'download') {
        await storage.updateReport(id, { downloadCount: (report.downloadCount || 0) + 1 });
      }

      // If member viewed, also update the last viewed record
      if (userId && eventType === 'view') {
        await storage.upsertReportLastViewed({
          reportId: id,
          userId,
          userName: userName || undefined,
          userEmail: userEmail || undefined,
          memberTier: memberTier || undefined,
          companyName: companyName || undefined,
        });
      }
      
      res.json({ success: true, eventId: event.id });
    } catch (error: any) {
      console.error("Report event tracking error:", error);
      res.status(400).json({ error: error.message });
    }
  });

  // Report Requests endpoints
  app.post("/api/report-requests", async (req, res) => {
    try {
      const { name, email, industry, topic, reason, companyName } = req.body;
      
      if (!name || !email || !industry || !topic || !reason) {
        return res.status(400).json({ error: "Name, email, industry, topic, and reason are required" });
      }

      let userId: string | undefined;
      let companyId: string | undefined;
      let resolvedCompanyName = companyName;

      const sessionToken = req.cookies?.session;
      if (sessionToken) {
        const { hashSessionToken } = await import("./auth/password");
        const tokenHash = hashSessionToken(sessionToken);
        const session = await storage.getSessionByTokenHash(tokenHash);
        if (session) {
          const user = await storage.getUser(session.userId);
          if (user) {
            userId = user.id;
            const tenantContext = await resolveTenantContext(user.id, session.companyId);
            companyId = tenantContext.activeCompany?.id || user.companyId || undefined;
            resolvedCompanyName = tenantContext.activeCompany?.name || companyName || user.company || undefined;
          }
        }
      }

      const request = await storage.createReportRequest({
        name,
        email,
        companyName: resolvedCompanyName || null,
        industry,
        topic,
        reason,
        status: "pending",
        userId: userId || null,
        companyId: companyId || null,
        adminNotes: null,
      });

      try {
        await emailService.sendReportRequestNotification({ name, email, companyName: resolvedCompanyName, industry, topic, reason });
      } catch (emailErr) {
        console.error("Failed to send report request notification email:", emailErr);
      }

      res.status(201).json({ success: true, id: request.id });
    } catch (error: any) {
      console.error("Report request error:", error);
      res.status(400).json({ error: error.message });
    }
  });

  app.get("/api/admin/report-requests", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const requests = await storage.getAllReportRequests();
      res.json(requests);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  app.patch("/api/admin/report-requests/:id", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const { id } = req.params;
      const request = await storage.getReportRequest(id);
      if (!request) {
        return res.status(404).json({ error: "Report request not found" });
      }

      const { status, adminNotes } = req.body;
      await storage.updateReportRequest(id, { ...(status && { status }), ...(adminNotes !== undefined && { adminNotes }) });

      if (status === "received") {
        try {
          await emailService.sendReportRequestConfirmation(request.email, request.name, request.topic);
        } catch (emailErr) {
          console.error("Failed to send report request confirmation:", emailErr);
        }
      }

      res.json({ success: true });
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  // Insight Mailers endpoints
  app.get("/api/admin/insight-mailers", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const mailers = await storage.getAllInsightMailers();
      res.json(mailers);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  app.get("/api/admin/insight-mailers/:id", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const mailer = await storage.getInsightMailer(req.params.id);
      if (!mailer) return res.status(404).json({ error: "Mailer not found" });
      res.json(mailer);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  app.patch("/api/admin/insight-mailers/:id", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const mailer = await storage.getInsightMailer(req.params.id);
      if (!mailer) return res.status(404).json({ error: "Mailer not found" });
      const updateSchema = z.object({
        status: z.enum(["scheduled", "sent", "draft"]).optional(),
        subjectLine: z.string().optional(),
        previewText: z.string().optional(),
        bodyContent: z.string().optional(),
        topic: z.string().optional(),
        channel: z.enum(["inside", "insights", "launch", "irl"]).optional(),
        attachmentType: z.enum(["video", "gif", "infographic", "report"]).nullable().optional(),
      });
      const validated = updateSchema.parse(req.body);
      await storage.updateInsightMailer(req.params.id, validated);
      res.json({ success: true });
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  // Send a preview mailer to a single address (for internal testing)
  app.post("/api/admin/send-preview-mailer", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const { type, to } = req.body;
      const recipient = to || "hannah@innovatr.co.za";
      const firstName = "Hannah";
      let response: any;
      if (type === "predictive-modelling") {
        response = await emailService.sendPredictiveModellingMailer(recipient, firstName);
      } else {
        return res.status(400).json({ error: "Unknown preview type" });
      }
      res.json({ success: true, response });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Send full industry batch mailer (all 5 industries, deduplicated)
  app.post("/api/admin/send-industry-mailer-batch", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const INDUSTRY_ORDER = ["financial", "beauty", "health", "food", "bev"];
      const mailerFnMap: Record<string, (to: string, firstName: string) => Promise<any>> = {
        financial: emailService.sendFinancialPulseMailer,
        beauty: emailService.sendBeautyPulseMailer,
        health: emailService.sendHealthPulseMailer,
        food: emailService.sendFoodPulseMailer,
        bev: emailService.sendPulseMailer,
      };

      const seenEmails = new Set<string>();
      const summary: Record<string, number> = {};
      let totalSent = 0;
      let totalSkipped = 0;

      for (const industry of INDUSTRY_ORDER) {
        const subscribers = await storage.getPulseSubscribersByIndustry(industry);
        let sent = 0;
        for (const sub of subscribers) {
          const email = sub.email.toLowerCase();
          if (seenEmails.has(email)) { totalSkipped++; continue; }
          seenEmails.add(email);
          const rawFirst = sub.name?.split(" ")[0] || "there";
          const firstName = rawFirst.charAt(0).toUpperCase() + rawFirst.slice(1).toLowerCase();
          await mailerFnMap[industry](sub.email, firstName);
          sent++;
          totalSent++;
        }
        summary[industry] = sent;
      }

      // Mark all scheduled insight mailer entries as sent
      const allMailers = await storage.getAllInsightMailers();
      for (const m of allMailers) {
        if (m.targetIndustry && INDUSTRY_ORDER.includes(m.targetIndustry) && m.status === "scheduled") {
          await storage.updateInsightMailer(m.id, { status: "sent" });
        }
      }

      // Auto-publish the associated reports now that the mailers have been sent
      const INDUSTRY_SLUG_MAP: Record<string, string> = {
        financial: "cash-is-king-again",
        beauty: "township-beauty-economy",
        health: "clinic-vs-clicks-vs-creator",
        food: "price-memory-is-brutal",
        bev: "home-is-the-new-bar",
      };
      const allReports = await storage.getAllReports();
      for (const [, slug] of Object.entries(INDUSTRY_SLUG_MAP)) {
        const report = allReports.find((r) => r.slug === slug);
        if (report && report.status === "draft") {
          await storage.updateReport(report.id, { status: "published" });
        }
      }

      res.json({ success: true, sent: totalSent, skipped: totalSkipped, byIndustry: summary });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Send all 5 industry mailers to a single test address
  app.post("/api/admin/send-all-test-mailers", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const to: string = req.body?.to || "hannah@innovatr.co.za";
      const firstName: string = req.body?.firstName || "Hannah";
      const results: Record<string, any> = {};
      const mailerFnMap: Record<string, (to: string, firstName: string) => Promise<any>> = {
        financial: emailService.sendFinancialPulseMailer,
        beauty: emailService.sendBeautyPulseMailer,
        health: emailService.sendHealthPulseMailer,
        food: emailService.sendFoodPulseMailer,
        bev: emailService.sendPulseMailer,
      };
      for (const [industry, fn] of Object.entries(mailerFnMap)) {
        try {
          const r = await fn(to, firstName);
          results[industry] = { success: true, messageId: (r as any)?.data?.id };
        } catch (err: any) {
          results[industry] = { success: false, error: err.message };
        }
      }
      res.json({ success: true, to, results });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Send Pulse industry mailer
  app.post("/api/admin/send-pulse-mailer", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const to: string = req.body?.to || "hannah@innovatr.co.za";
      const allUsers = await storage.getAllUsers();
      const recipient = allUsers.find((u) => u.email?.toLowerCase() === to.toLowerCase());
      const rawFirst = recipient?.name?.split(" ")[0] || "there";
      const firstName = rawFirst.charAt(0).toUpperCase() + rawFirst.slice(1).toLowerCase();
      const result = await emailService.sendPulseMailer(to, firstName);
      res.json({ success: true, messageId: (result as any)?.data?.id });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Deals endpoints
  app.get("/api/admin/deals", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const deals = await storage.getAllDeals();
      res.json(deals);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  app.post("/api/admin/deals", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const validatedData = insertDealSchema.parse(req.body);
      const deal = await storage.createDeal(validatedData);
      res.status(201).json(deal);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  app.patch("/api/admin/deals/:id", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const { id } = req.params;
      const deal = await storage.getDeal(id);
      if (!deal) {
        return res.status(404).json({ error: "Deal not found" });
      }
      await storage.updateDeal(id, req.body);
      res.json({ success: true });
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  app.delete("/api/admin/deals/:id", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const { id } = req.params;
      const deal = await storage.getDeal(id);
      if (!deal) {
        return res.status(404).json({ error: "Deal not found" });
      }
      await storage.deleteDeal(id);
      res.json({ success: true });
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  app.get("/api/member/deals", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const sessionUser = req.user!;
      const now = new Date();
      const activeCompanyId = sessionUser.companyId;
      const activeTier = sessionUser.membershipTier;
      const allDeals = await storage.getAllDeals();
      const availableDeals = allDeals.filter((deal) => {
        if (!deal.isActive) return false;
        if (deal.validFrom && new Date(deal.validFrom) > now) return false;
        if (deal.validTo && new Date(deal.validTo) <= now) return false;
        if (deal.ownerCompanyId && deal.ownerCompanyId !== activeCompanyId) return false;
        if (deal.targetUserIds?.length && !deal.targetUserIds.includes(sessionUser.id)) return false;
        if (deal.targetTierKeys?.length && !deal.targetTierKeys.includes(activeTier)) return false;
        return true;
      });

      res.json(availableDeals);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  // Case Studies - public routes
  app.get("/api/case-studies", async (req, res) => {
    try {
      const all = await storage.getCaseStudies();
      res.json(all.filter(cs => cs.isActive));
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  app.get("/api/case-studies/:slug", async (req, res) => {
    try {
      const cs = await storage.getCaseStudyBySlug(req.params.slug);
      if (!cs) return res.status(404).json({ error: "Case study not found" });
      res.json(cs);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  // Case Studies - admin routes
  app.get("/api/admin/case-studies", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const all = await storage.getCaseStudies();
      res.json(all);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  app.post("/api/admin/case-studies", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const validatedData = insertCaseStudySchema.parse(req.body);
      const cs = await storage.createCaseStudy(validatedData);
      res.status(201).json(cs);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  app.patch("/api/admin/case-studies/:id", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const { id } = req.params;
      await storage.updateCaseStudy(id, req.body);
      res.json({ success: true });
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  app.delete("/api/admin/case-studies/:id", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const { id } = req.params;
      await storage.deleteCaseStudy(id);
      res.json({ success: true });
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  // Get orders for the authenticated user
  app.get("/api/member/orders", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const sessionUser = req.user!;
      const orders = await storage.getOrdersByEmail(sessionUser.email);
      res.json(orders);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  // Get company by ID - requires authentication
  app.get("/api/companies/:id", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const sessionUser = req.user!;
      const { id } = req.params;
      
      // Only allow admin or users belonging to the company to view it
      if (!isAdminUser(sessionUser.email) && sessionUser.companyId !== id) {
        return res.status(403).json({ error: "Access denied" });
      }
      
      const company = await storage.getCompany(id);
      if (!company) {
        return res.status(404).json({ error: "Company not found" });
      }
      
      res.json(company);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  // Company management endpoints
  app.get("/api/admin/companies", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const [companies, allUsers, allActivity, allStudies, allClientReports] = await Promise.all([
        storage.getAllCompanies(),
        storage.getAllUsers(),
        storage.getActivityEventsSince(new Date(0)),
        storage.getAllStudies(),
        storage.getAllClientReports(),
      ]);

      // Build a name→id map for matching studies (which store companyName, not companyId)
      const companyNameToId = new Map(companies.map(c => [c.name?.toLowerCase().trim(), c.id]));

      const companiesWithStats = companies.map((company) => {
          // Members in this company
          const companyUsers = allUsers.filter(u => u.companyId === company.id);
          const memberCount = companyUsers.length;
          const companyUserIds = new Set(companyUsers.map(u => u.id));

          // Activity events for this company (by companyId OR by user membership)
          const companyEvents = allActivity.filter(e =>
            e.companyId === company.id || companyUserIds.has(e.userId || "")
          );

          // Last active: most recent activity event timestamp, falling back to lastLoginAt
          const eventTimestamps = companyEvents.map(e => new Date(e.createdAt).getTime()).filter(t => t > 0);
          const loginTimestamps = companyUsers
            .map(u => u.lastLoginAt ? new Date(u.lastLoginAt).getTime() : 0)
            .filter(t => t > 0);
          const allTimestamps = [...eventTimestamps, ...loginTimestamps];
          const lastActivityAt = allTimestamps.length > 0
            ? new Date(Math.max(...allTimestamps)).toISOString()
            : null;

          // Login count
          const totalLogins = companyEvents.filter(e => e.actionType === "login").length;

          // Client reports delivered to this company
          const companyClientReports = allClientReports.filter(cr => cr.companyId === company.id);
          const reportsAccessed = companyClientReports.length;

          // Studies for this company (matched by companyName since studies don't store companyId)
          const companyStudies = allStudies.filter(s =>
            s.companyName && companyNameToId.get(s.companyName.toLowerCase().trim()) === company.id
          );
          const studyCount = companyStudies.length;

          return {
            ...company,
            studyCount,
            memberCount,
            lastActivityAt,
            totalLogins,
            reportsAccessed,
          };
        });

      res.json(companiesWithStats);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  // Add the current admin user as a member of every company they're not yet in
  app.post("/api/admin/me/join-all-companies", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.user!.id;
      const companies = await storage.getAllCompanies();
      let added = 0;
      for (const company of companies) {
        const existing = await storage.getCompanyMembership(userId, company.id);
        if (!existing) {
          await storage.createCompanyMembership({
            userId,
            companyId: company.id,
            role: "MEMBER",
          });
          added++;
        }
      }
      res.json({ success: true, added, total: companies.length });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/admin/companies/:id", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const { id } = req.params;
      const company = await storage.getCompany(id);
      if (!company) {
        return res.status(404).json({ error: "Company not found" });
      }
      res.json(company);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  app.post("/api/admin/companies", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const company = await storage.createCompany(req.body);
      res.status(201).json(company);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  // Create company with initial user and send password setup email
  app.post("/api/admin/companies/with-user", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const { company: companyData, user: userData } = req.body;
      
      if (!companyData?.name) {
        return res.status(400).json({ error: "Company name is required" });
      }
      if (!userData?.email) {
        return res.status(400).json({ error: "User email is required" });
      }
      if (!userData?.name) {
        return res.status(400).json({ error: "User name is required" });
      }
      
      // Check if user email already exists
      const existingUser = await storage.getUserByEmail(userData.email);
      if (existingUser) {
        return res.status(409).json({ error: "A user with this email already exists" });
      }
      
      // Check if company name already exists
      const existingCompany = await storage.getCompanyByName(companyData.name);
      if (existingCompany) {
        return res.status(409).json({ error: "A company with this name already exists" });
      }
      
      // Create the company - convert date strings to Date objects
      const company = await storage.createCompany({
        name: companyData.name,
        domain: companyData.domain || null,
        tier: companyData.tier || "STARTER",
        contractStart: companyData.contractStart ? new Date(companyData.contractStart) : null,
        contractEnd: companyData.contractEnd ? new Date(companyData.contractEnd) : null,
        monthlyFee: companyData.monthlyFee || null,
        basicCreditsTotal: companyData.basicCreditsTotal || 0,
        proCreditsTotal: companyData.proCreditsTotal || 0,
        notes: companyData.notes || null,
      });
      
      // Create the user with a temporary placeholder password 
      // Following the same pattern as signup: create with temp password, then update with hash
      const placeholderPassword = `PENDING_SETUP_${Date.now()}_${crypto.randomBytes(16).toString('hex')}`;
      const placeholderPasswordHash = await hashPassword(placeholderPassword);
      
      const user = await storage.createUser({
        email: userData.email,
        name: userData.name,
        username: userData.email.split('@')[0] + '_' + Date.now(),
        password: "", // Empty password during creation
        membershipTier: companyData.tier || "STARTER",
        memberType: userData.memberType || "companyUser",
        status: "ACTIVE",
        role: "MEMBER",
      } as any);
      
      // Update the user with the hashed password and company link (matches signup flow)
      await storage.updateUser(user.id, {
        passwordHash: placeholderPasswordHash,
        password: "", // Clear plaintext password field
        companyId: company.id,
        phone: userData.phone || null,
      });
      
      // Generate password reset token for initial setup
      const { token, tokenHash } = generateResetToken();
      const expiresAt = getResetTokenExpiry();
      
      // Store hashed token in database
      await storage.createPasswordReset({
        userId: user.id,
        tokenHash,
        expiresAt,
      });
      
      // Send welcome email with password setup link
      const origin = req.get('origin') || `${req.protocol}://${req.get('host')}`;
      const setupUrl = `${origin}/reset-password?token=${token}&email=${encodeURIComponent(userData.email)}`;
      
      try {
        await emailService.sendWelcomeWithPasswordSetup(
          userData.email,
          userData.name,
          company.name,
          setupUrl
        );
      } catch (emailError) {
        console.error("Failed to send welcome email:", emailError);
        // Continue - the user can still request a password reset manually
      }
      
      res.status(201).json({ 
        company, 
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          companyId: user.companyId,
        },
        message: "Company and user created. Password setup email sent."
      });
    } catch (error: any) {
      console.error("Create company with user error:", error);
      res.status(400).json({ error: error.message });
    }
  });

  app.patch("/api/admin/companies/:id", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const { id } = req.params;
      const company = await storage.getCompany(id);
      if (!company) {
        return res.status(404).json({ error: "Company not found" });
      }
      await storage.updateCompany(id, req.body);
      const updated = await storage.getCompany(id);
      res.json(updated);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  app.post("/api/admin/companies/:id/detect-industry", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const company = await storage.getCompany(req.params.id);
      if (!company) return res.status(404).json({ error: "Company not found" });

      const { default: OpenAI } = await import("openai");
      const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

      const INDUSTRY_OPTIONS = ["Food", "Beverage", "Alcohol", "Financial", "Services", "Beauty", "FMCG", "Agency"];
      const chat = await openai.chat.completions.create({
        model: "gpt-4o-mini",
        messages: [{
          role: "user",
          content: `Based only on the company name "${company.name}", classify it into exactly one of these industry categories: ${INDUSTRY_OPTIONS.join(", ")}. Reply with only the exact category name from the list, nothing else. If none clearly apply, choose the closest match.`,
        }],
        max_completion_tokens: 10,
        temperature: 0,
      });

      const raw = (chat.choices[0]?.message?.content ?? "").trim();
      const matched = INDUSTRY_OPTIONS.find(i => i.toLowerCase() === raw.toLowerCase()) ?? null;
      res.json({ industry: matched, raw });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  const PULSE_INDUSTRIES = ["food", "bev", "financial", "beauty", "health", "other", null];

  app.patch("/api/admin/companies/:id/pulse-industry", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const { id } = req.params;
      const { industry } = req.body;
      if (industry !== null && !PULSE_INDUSTRIES.includes(industry)) {
        return res.status(400).json({ error: "Invalid industry value" });
      }
      const company = await storage.getCompany(id);
      if (!company) return res.status(404).json({ error: "Company not found" });
      await storage.updateCompany(id, { pulseIndustry: industry ?? null });
      res.json({ success: true });
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  app.patch("/api/admin/users/:id/pulse-industry", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const { id } = req.params;
      const { industry } = req.body;
      if (industry !== null && !PULSE_INDUSTRIES.includes(industry)) {
        return res.status(400).json({ error: "Invalid industry value" });
      }
      const user = await storage.getUser(id);
      if (!user) return res.status(404).json({ error: "User not found" });
      await storage.updateUser(id, { pulseIndustry: industry ?? null });
      res.json({ success: true });
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  app.get("/api/admin/companies/:id/users", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const { id } = req.params;
      const users = await storage.getUsersByCompanyId(id);
      res.json(redactUsers(users));
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  // Get users available to assign to a company (unassigned or from other companies)
  app.get("/api/admin/users/available-for-company/:companyId", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const { companyId } = req.params;
      const allUsers = await storage.getAllUsers();
      // Filter to users not already in this company
      const availableUsers = allUsers.filter(u => u.companyId !== companyId);
      res.json(redactUsers(availableUsers));
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  // Assign existing user to a company
  app.post("/api/admin/companies/:id/assign-user", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const { id } = req.params;
      const { userId } = req.body;
      
      if (!userId) {
        return res.status(400).json({ error: "User ID is required" });
      }
      
      const company = await storage.getCompany(id);
      if (!company) {
        return res.status(404).json({ error: "Company not found" });
      }
      
      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(404).json({ error: "User not found" });
      }
      
      // Update user's company assignment
      await storage.updateUser(userId, { 
        companyId: id,
        memberType: "companyUser"
      });
      
      const updated = await storage.getUser(userId);
      res.json(redactUser(updated!));
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  app.delete("/api/admin/companies/:id", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const { id } = req.params;
      const company = await storage.getCompany(id);
      if (!company) {
        return res.status(404).json({ error: "Company not found" });
      }
      await storage.deleteCompany(id);
      res.json({ success: true });
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  // Company logo upload
  app.post("/api/admin/companies/:id/logo", requireAdmin, fileUpload.single("logo"), async (req: AuthenticatedRequest, res) => {
    try {
      const { id } = req.params;
      const company = await storage.getCompany(id);
      if (!company) {
        return res.status(404).json({ error: "Company not found" });
      }
      if (!req.file) {
        return res.status(400).json({ error: "No file uploaded" });
      }
      
      const filename = `${id}_${Date.now()}_${req.file.originalname.replace(/[^a-zA-Z0-9.-]/g, '_')}`;
      const filePath = `company_logos/${filename}`;
      
      await uploadFile(req.file.buffer, filePath);
      await storage.updateCompany(id, { logoUrl: `/api/files/${filePath}` });
      
      const updated = await storage.getCompany(id);
      res.json(updated);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  // Create user (admin)
  app.post("/api/admin/users", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const { name, email, phone, companyId, membershipTier, memberType, sendWelcomeEmail } = req.body;
      
      if (!email) {
        return res.status(400).json({ error: "Email is required" });
      }
      if (!name) {
        return res.status(400).json({ error: "Name is required" });
      }
      
      // Check if user already exists
      const existingUser = await storage.getUserByEmail(email);
      if (existingUser) {
        return res.status(409).json({ error: "A user with this email already exists" });
      }
      
      // Get company name if companyId provided
      let companyName = "Innovatr";
      if (companyId) {
        const company = await storage.getCompany(companyId);
        if (company) {
          companyName = company.name;
        }
      }
      
      // Create the user with a temporary placeholder password 
      const placeholderPassword = `PENDING_SETUP_${Date.now()}_${crypto.randomBytes(16).toString('hex')}`;
      const placeholderPasswordHash = await hashPassword(placeholderPassword);
      
      const user = await storage.createUser({
        email,
        name,
        username: email.split('@')[0] + '_' + Date.now(),
        password: "", // Empty password during creation
        membershipTier: membershipTier || "FREE",
        memberType: memberType || (companyId ? "companyUser" : "independent"),
        status: "ACTIVE",
        role: "MEMBER",
      } as any);
      
      // Update the user with the hashed password and company link
      await storage.updateUser(user.id, {
        passwordHash: placeholderPasswordHash,
        password: "", // Clear plaintext password field
        companyId: companyId || null,
        phone: phone || null,
      });
      
      // Send welcome email with password setup link if requested
      if (sendWelcomeEmail !== false) {
        // Generate password reset token for initial setup
        const { token, tokenHash } = generateResetToken();
        const expiresAt = getResetTokenExpiry();
        
        // Store hashed token in database
        await storage.createPasswordReset({
          userId: user.id,
          tokenHash,
          expiresAt,
        });
        
        // Send welcome email with password setup link
        const origin = req.get('origin') || `${req.protocol}://${req.get('host')}`;
        const setupUrl = `${origin}/reset-password?token=${token}&email=${encodeURIComponent(email)}`;
        
        try {
          await emailService.sendWelcomeWithPasswordSetup(
            email,
            name,
            companyName,
            setupUrl
          );
        } catch (emailError) {
          console.error("Failed to send welcome email:", emailError);
          // Continue - the user can still request a password reset manually
        }
      }
      
      // Fetch the updated user
      const createdUser = await storage.getUser(user.id);
      
      res.status(201).json({ 
        user: {
          id: createdUser?.id,
          email: createdUser?.email,
          name: createdUser?.name,
          companyId: createdUser?.companyId,
          membershipTier: createdUser?.membershipTier,
          memberType: createdUser?.memberType,
        },
        message: sendWelcomeEmail !== false ? "Member created. Password setup email sent." : "Member created."
      });
    } catch (error: any) {
      console.error("Create user error:", error);
      res.status(400).json({ error: error.message });
    }
  });

  // Delete user
  app.delete("/api/admin/users/:id", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const { id } = req.params;
      const user = await storage.getUser(id);
      if (!user) {
        return res.status(404).json({ error: "User not found" });
      }
      await storage.deleteUser(id);
      res.json({ success: true });
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  // Client Reports CRUD endpoints
  app.get("/api/admin/client-reports", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const reports = await storage.getAllClientReports();
      res.json(reports);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  // Must be before /:id to avoid the param capturing "page-counts"
  app.get("/api/admin/client-reports/page-counts", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const reports = await storage.getAllClientReports();
      const reportsWithFile = reports.filter(r => r.pdfUrl);
      const now = Date.now();

      const results = await Promise.allSettled(
        reportsWithFile.map(async (report) => {
          // Return cached value if still fresh
          const cached = pageCountCache.get(report.id);
          if (cached && (now - cached.cachedAt) < PAGE_COUNT_CACHE_TTL_MS) {
            return { reportId: report.id, title: report.title, pageCount: cached.pageCount };
          }

          const fileUrl = report.pdfUrl!;
          let storagePath = fileUrl; while (storagePath.startsWith("/api/files/")) storagePath = storagePath.slice("/api/files/".length);
          const buffer = await downloadFile(storagePath);
          if (!buffer) {
            pageCountCache.set(report.id, { pageCount: null, cachedAt: now });
            return { reportId: report.id, title: report.title, pageCount: null };
          }

          const filename = storagePath.split("/").pop() ?? "";
          const ext = filename.toLowerCase().match(/\.[^.]+$/)?.[0] ?? "";
          let pageCount: number | null = null;

          if (ext === ".pdf") {
            pageCount = await getPdfPageCount(buffer);
          } else if (ext === ".pptx" || ext === ".ppt") {
            pageCount = await getPptxSlideCount(buffer);
          }

          pageCountCache.set(report.id, { pageCount, cachedAt: now });
          return { reportId: report.id, title: report.title, pageCount };
        })
      );

      const output = results.map((r, i) =>
        r.status === "fulfilled"
          ? r.value
          : { reportId: reportsWithFile[i].id, title: reportsWithFile[i].title, pageCount: null }
      );

      res.json(output);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  app.get("/api/admin/client-reports/:id", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const { id } = req.params;
      const report = await storage.getClientReport(id);
      if (!report) {
        return res.status(404).json({ error: "Client report not found" });
      }
      res.json(report);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  app.post("/api/admin/client-reports", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const report = await storage.createClientReport(req.body);
      res.status(201).json(report);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  app.patch("/api/admin/client-reports/:id", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const { id } = req.params;
      const report = await storage.getClientReport(id);
      if (!report) {
        return res.status(404).json({ error: "Client report not found" });
      }
      await storage.updateClientReport(id, req.body);
      const updated = await storage.getClientReport(id);
      res.json(updated);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  app.post("/api/admin/client-reports/detect-industry", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const { title, description } = req.body as { title: string; description?: string };
      if (!title) return res.status(400).json({ error: "title is required" });

      const { default: OpenAI } = await import("openai");
      const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

      const context = [title, description].filter(Boolean).join(" — ");
      const chat = await openai.chat.completions.create({
        model: "gpt-4o-mini",
        messages: [{
          role: "user",
          content: `Based on this research report title and description: "${context}", classify it into exactly one of these industry categories: ${INDUSTRY_TAGS.join(", ")}. Reply with only the exact category name from the list, nothing else. If none clearly apply, choose the closest match.`,
        }],
        max_completion_tokens: 10,
        temperature: 0,
      });

      const raw = (chat.choices[0]?.message?.content ?? "").trim();
      const matched = INDUSTRY_TAGS.find(i => i.toLowerCase() === raw.toLowerCase()) ?? null;
      res.json({ industry: matched, raw });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.delete("/api/admin/client-reports/:id", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const { id } = req.params;
      const report = await storage.getClientReport(id);
      if (!report) {
        return res.status(404).json({ error: "Client report not found" });
      }
      await storage.deleteClientReport(id);
      res.json({ success: true });
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  // Client report PDF upload
  app.post("/api/admin/client-reports/:id/pdf", requireAdmin, fileUpload.single("pdf"), async (req: AuthenticatedRequest, res) => {
    try {
      const { id } = req.params;
      const report = await storage.getClientReport(id);
      if (!report) {
        return res.status(404).json({ error: "Client report not found" });
      }
      if (!req.file) {
        return res.status(400).json({ error: "No file uploaded" });
      }
      
      const filename = `${id}_${Date.now()}_${req.file.originalname.replace(/[^a-zA-Z0-9.-]/g, '_')}`;
      const filePath = `client_reports/${report.companyId}/${filename}`;
      
      const uploadResult = await uploadFile(req.file.buffer, filePath);
      if (!uploadResult.ok) {
        return res.status(500).json({ error: `File upload failed: ${uploadResult.error || "storage error"}` });
      }
      await storage.updateClientReport(id, { pdfUrl: `/api/files/${filePath}` });
      pageCountCache.delete(id); // invalidate cached page count for this report
      // Trigger background text extraction
      extractAndStore("client_report", id, filePath, req.file.originalname).catch(console.error);
      
      const updated = await storage.getClientReport(id);
      res.json(updated);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  // Trigger re-extraction for a client report PDF
  app.post("/api/admin/client-reports/:id/extract", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const { id } = req.params;
      const report = await storage.getClientReport(id);
      if (!report) return res.status(404).json({ error: "Client report not found" });
      if (!report.pdfUrl) return res.status(400).json({ error: "Client report has no PDF attached" });
      let sp = report.pdfUrl; while (sp.startsWith("/api/files/")) sp = sp.slice("/api/files/".length);
      const fn = sp.split("/").pop() ?? "report.pdf";
      extractAndStore("client_report", id, sp, fn).catch(console.error);
      res.json({ success: true, message: "Extraction started" });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Extraction status for any document (report or client_report) — used by UI polling
  app.get("/api/documents/:id/status", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const { id } = req.params;
      const user = req.user!;

      // Try to find an extract record — check both source types
      let extract = await storage.getReportExtract("client_report", id);
      let sourceType: "report" | "client_report" = "client_report";

      if (!extract) {
        extract = await storage.getReportExtract("report", id);
        sourceType = "report";
      }

      if (!extract) {
        return res.status(404).json({ error: "No extraction record found for this document" });
      }

      // Ownership/access check — admins bypass all gates
      if (user.role !== "ADMIN") {
        const memberships = await storage.getActiveCompanyMembershipsByUserId(user.id);
        const companyIds = memberships.map(m => m.companyId);

        if (sourceType === "client_report") {
          // Client reports are scoped to a specific company
          const cr = await storage.getClientReport(id);
          if (!cr) return res.status(404).json({ error: "Document not found" });
          if (!companyIds.includes(cr.companyId)) {
            return res.status(403).json({ error: "Access denied" });
          }
        } else {
          // Shared reports: enforce access level and company gating
          const report = await storage.getReport(id);
          if (!report) return res.status(404).json({ error: "Document not found" });
          const level = report.accessLevel ?? "public";
          if (level === "companyOnly") {
            const allowed: string[] = Array.isArray(report.clientCompanyIds)
              ? report.clientCompanyIds
              : [];
            const hasAccess = companyIds.some(cid => allowed.includes(cid));
            if (!hasAccess) return res.status(403).json({ error: "Access denied" });
          } else if (level === "tier") {
            const userTier = (user as any).membershipTier ?? "STARTER";
            const allowedTiers: string[] = Array.isArray(report.allowedTiers)
              ? report.allowedTiers
              : [];
            if (allowedTiers.length > 0 && !allowedTiers.includes(userTier)) {
              return res.status(403).json({ error: "Access denied" });
            }
          }
          // "public" and "member" levels: any authenticated user is fine
        }
      }

      res.json({
        id: extract.id,
        sourceType: extract.sourceType,
        sourceId: extract.sourceId,
        processingStatus: extract.status,
        extractionMethod: extract.extractionMethod ?? null,
        wordCount: extract.wordCount ?? null,
        pageCount: extract.pageCount ?? null,
        errorMessage: extract.errorMessage ?? null,
        extractedAt: extract.extractedAt ?? null,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Client report CSV upload
  app.post("/api/admin/client-reports/:id/csv", requireAdmin, fileUpload.single("csv"), async (req: AuthenticatedRequest, res) => {
    try {
      const { id } = req.params;
      const report = await storage.getClientReport(id);
      if (!report) return res.status(404).json({ error: "Client report not found" });
      if (!req.file) return res.status(400).json({ error: "No file uploaded" });

      const safeName = req.file.originalname.replace(/[^a-zA-Z0-9._-]/g, "_");
      const filePath = `client_reports/${report.companyId}/csv/${id}_${Date.now()}_${safeName}`;
      await uploadFile(req.file.buffer, filePath);

      const fileUrl = `/api/files/${filePath}`;
      const newEntry = { id: `${Date.now()}`, fileName: req.file.originalname, url: fileUrl, uploadedAt: new Date().toISOString() };
      const existing: Array<{ id: string; fileName: string; url: string; uploadedAt: string }> = Array.isArray(report.csvFiles) ? report.csvFiles : [];
      await storage.updateClientReport(id, { csvFiles: [...existing, newEntry] } as any);

      const updated = await storage.getClientReport(id);
      res.json(updated);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  // Delete a CSV file from a client report
  app.delete("/api/admin/client-reports/:id/csv/:csvId", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const { id, csvId } = req.params;
      const report = await storage.getClientReport(id);
      if (!report) return res.status(404).json({ error: "Client report not found" });

      const existing: Array<{ id: string; fileName: string; url: string; uploadedAt: string }> = Array.isArray(report.csvFiles) ? report.csvFiles : [];
      await storage.updateClientReport(id, { csvFiles: existing.filter(f => f.id !== csvId) } as any);

      res.json({ ok: true });
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  // Generate placeholder PDF for a client report
  app.post("/api/admin/client-reports/:id/generate-pdf", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const { id } = req.params;
      const report = await storage.getClientReport(id);
      if (!report) {
        return res.status(404).json({ error: "Client report not found" });
      }

      const company = await storage.getCompany(report.companyId);
      const companyName = company?.name || "Unknown Company";

      const storagePath = `client_reports/${report.companyId}/${id}_${Date.now()}.pdf`;
      const result = await createAndUploadPlaceholderPDF(
        {
          title: report.title,
          companyName,
          description: report.description || undefined,
          reportType: report.tags?.includes("Test24 Pro") ? "Test24 Pro Report" : "Test24 Basic Report",
          date: report.uploadedAt ? new Date(report.uploadedAt).toLocaleDateString("en-ZA") : undefined,
        },
        storagePath
      );

      if (result.success && result.url) {
        await storage.updateClientReport(id, { pdfUrl: result.url });
        pageCountCache.delete(id); // invalidate cached page count for this report
        const updated = await storage.getClientReport(id);
        res.json({ success: true, report: updated });
      } else {
        res.status(500).json({ error: result.error || "Failed to generate PDF" });
      }
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  // Regenerate placeholder PDFs for all client reports that have invalid paths
  app.post("/api/admin/client-reports/regenerate-all-pdfs", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const reports = await storage.getAllClientReports();
      const companies = await storage.getAllCompanies();
      const companyMap = new Map(companies.map(c => [c.id, c.name]));

      const results: { id: string; title: string; success: boolean; error?: string }[] = [];

      for (const report of reports) {
        // Skip reports without pdfUrl or with valid /api/files paths that exist
        if (!report.pdfUrl || report.pdfUrl.startsWith("/api/files/")) {
          // Check if file exists for /api/files paths
          if (report.pdfUrl?.startsWith("/api/files/")) {
            const filePath = report.pdfUrl.replace("/api/files/", "");
            const exists = await fileExists(filePath);
            if (exists) {
              results.push({ id: report.id, title: report.title, success: true });
              continue;
            }
          }
        }

        // Generate new PDF for reports with invalid paths
        if (report.pdfUrl && !report.pdfUrl.startsWith("/api/files/")) {
          const companyName = companyMap.get(report.companyId) || "Unknown Company";
          const storagePath = `client_reports/${report.companyId}/${report.id}_${Date.now()}.pdf`;
          
          const result = await createAndUploadPlaceholderPDF(
            {
              title: report.title,
              companyName,
              description: report.description || undefined,
              reportType: report.tags?.includes("Test24 Pro") ? "Test24 Pro Report" : "Test24 Basic Report",
              date: report.uploadedAt ? new Date(report.uploadedAt).toLocaleDateString("en-ZA") : undefined,
            },
            storagePath
          );

          if (result.success && result.url) {
            await storage.updateClientReport(report.id, { pdfUrl: result.url });
            pageCountCache.delete(report.id); // invalidate cached page count
            results.push({ id: report.id, title: report.title, success: true });
          } else {
            results.push({ id: report.id, title: report.title, success: false, error: result.error });
          }
        }
      }

      res.json({ 
        success: true, 
        message: `Processed ${results.length} reports`,
        results 
      });
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  // Get client reports for the authenticated user's company
  app.get("/api/member/client-reports", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const sessionUser = req.user!;
      // companyId is always resolved by the auth middleware (single source of truth).
      // The middleware correctly handles view-as mode for admin users.
      const effectiveCompanyId = sessionUser.companyId ?? null;

      if (!effectiveCompanyId) {
        return res.json([]);
      }
      const company = await storage.getCompany(effectiveCompanyId);
      const reports = await storage.getClientReportsByCompanyId(effectiveCompanyId);
      const enrichedReports = reports.map((report) => ({
        ...report,
        companyName: company?.name || "Unknown Company",
      }));
      res.json(enrichedReports);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  app.get("/api/member/portal-feed", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const sessionUser = req.user!;
      const portalFeed = await getPortalFeedData(storage, {
        email: sessionUser.email,
        companyId: sessionUser.companyId ?? null,
        isAdmin: false,
      });

      res.json(portalFeed);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  // ── Act phase: AI-generated gaps + next steps ──────────────────────────────
  // Returns { gaps[], nextSteps[], generatedAt } built by OpenAI from the
  // company's studies, client reports, and profile. Cached 30 min; bust with ?bust=1.
  app.get("/api/member/act/ai-insights", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const sessionUser = req.user!;
      const companyId = sessionUser.companyId ?? null;
      const cacheKey = `act-insights:${companyId ?? "anon"}`;
      const bust = req.query.bust === "1";
      const cached = actInsightsCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now() && !bust) {
        return res.json(cached.data);
      }

      const fallback = {
        gaps: [
          { id: "g1", title: "No consumer data on file", desc: "Upload a completed study or brief to unlock personalised gap analysis.", priority: "HIGH", severity: "high", category: "Evidence Base" },
          { id: "g2", title: "Market coverage is unmapped", desc: "Without research evidence, competitive white-space and unmet needs cannot be identified.", priority: "MEDIUM", severity: "medium", category: "Market Position" },
        ],
        nextSteps: [
          { id: "s1", num: 1, title: "Upload your first research report", desc: "Add any existing study, report, or brief PDF via the Data Manager to unlock AI-powered analysis.", rationale: "Evidence required to generate tailored recommendations." },
          { id: "s2", num: 2, title: "Launch a Test24 Brief", desc: "Commission fresh consumer feedback in under 24 hours to start building a proprietary insight base.", rationale: "Fastest path to actionable data." },
        ],
        generatedAt: new Date().toISOString(),
      };

      if (!process.env.OPENAI_API_KEY) {
        actInsightsCache.set(cacheKey, { data: fallback, expiresAt: Date.now() + ACT_INSIGHTS_TTL_MS });
        return res.json(fallback);
      }

      const company = companyId ? await storage.getCompany(companyId) : null;
      const [clientReportsRaw, studiesRaw] = await Promise.all([
        companyId ? storage.getClientReportsByCompanyId(companyId) : Promise.resolve([]),
        companyId ? storage.getStudiesByCompanyId(companyId) : Promise.resolve([]),
      ]);

      const studySummary = studiesRaw.length === 0
        ? "No studies in portfolio yet."
        : studiesRaw.slice(0, 8).map(s =>
            `• ${s.title} | Status: ${s.status} | Type: ${s.studyType ?? "unknown"}${s.description ? ` | ${String(s.description).slice(0, 120)}` : ""}`
          ).join("\n");

      const reportSummary = clientReportsRaw.length === 0
        ? "No client reports uploaded yet."
        : clientReportsRaw.slice(0, 5).map(cr => {
            const parts = [`• "${cr.title}"`];
            if ((cr as any).aiSummary) parts.push(`  Summary: ${String((cr as any).aiSummary).slice(0, 200)}`);
            if (cr.topIdeaLabel) parts.push(`  Top concept: "${cr.topIdeaLabel}" (score: ${cr.topIdeaIdeaScore ?? "N/A"})`);
            return parts.join("\n");
          }).join("\n\n");

      const systemPrompt = `You are a senior market research strategist at Innovatr. Analyse the company context below and generate a JSON object with two keys:
1. "gaps" — an array of 3–5 strategic gaps identified from the evidence. Each gap: { "id": "g1", "title": string (max 8 words), "desc": string (max 40 words, actionable), "priority": "HIGH"|"MEDIUM"|"LOW", "severity": "high"|"medium"|"opportunity", "category": string (e.g. "Consumer Understanding", "Market Position", "Product Portfolio", "Competitive Landscape") }
2. "nextSteps" — an array of 3–5 prioritised next steps. Each: { "id": "s1", "num": number, "title": string (max 8 words), "desc": string (max 40 words, specific), "rationale": string (max 20 words, why this order) }

Rules:
- Base everything on the actual data provided — do not invent study names or scores
- If data is thin, focus on what to do FIRST to build evidence
- Be specific and commercial — avoid generic advice
- Output valid JSON only, no markdown or explanation`;

      const userContent = `Company: ${company?.name ?? "Unknown"}
Industry: ${company?.industry ?? "Not specified"}
Membership tier: ${sessionUser.membershipTier ?? "FREE"}

STUDIES IN PORTFOLIO:
${studySummary}

UPLOADED CLIENT REPORTS:
${reportSummary}`;

      const { default: OpenAI } = await import("openai");
      const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
      const completion = await openai.chat.completions.create({
        model: "gpt-4o",
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userContent },
        ],
        response_format: { type: "json_object" },
        max_completion_tokens: 1200,
        temperature: 0.4,
      });

      const raw = completion.choices[0]?.message?.content ?? "{}";
      let parsed: any = {};
      try { parsed = JSON.parse(raw); } catch { parsed = {}; }

      const result = {
        gaps: Array.isArray(parsed.gaps) ? parsed.gaps : fallback.gaps,
        nextSteps: Array.isArray(parsed.nextSteps) ? parsed.nextSteps : fallback.nextSteps,
        generatedAt: new Date().toISOString(),
      };
      actInsightsCache.set(cacheKey, { data: result, expiresAt: Date.now() + ACT_INSIGHTS_TTL_MS });
      return res.json(result);
    } catch (err: any) {
      console.error("act/ai-insights error:", err);
      res.status(500).json({ error: err.message });
    }
  });

  // ── Phase insights briefing ────────────────────────────────────────────────
  // Returns a personalised { headline, insights[], nextActions[] } for the
  // top-of-page panel. Results are cached 30 min per company+phase.
  app.get("/api/member/phase-insights/:phase", requireAuth, async (req: AuthenticatedRequest, res) => {
    const VALID_PHASES = ["explore", "test", "act"] as const;
    type Phase = typeof VALID_PHASES[number];
    const phase = req.params.phase as string;
    if (!(VALID_PHASES as readonly string[]).includes(phase)) {
      return res.status(400).json({ error: "Invalid phase" });
    }

    const sessionUser = req.user!;
    const companyId = sessionUser.companyId;
    const cacheKey = `${companyId ?? "anon"}:${phase}`;

    const bust = req.query.bust === "1";
    const cached = phaseInsightsCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now() && !bust) {
      return res.json(cached.data);
    }

    function fallbackInsights(p: string): object {
      const map: Record<string, object> = {
        explore: {
          headline: "Browse the Trends Library to find signals worth testing.",
          insights: [
            "No proprietary research data is connected yet.",
            "The Trends Library has reports across consumer behaviour, retail, and innovation.",
            "Uploading a client report unlocks personalised signal analysis.",
          ],
          nextActions: [
            { action: "Browse available trend reports in the Intelligence Library", cta: "View reports", ctaType: "view_report" },
            { action: "Launch a Test24 Brief to commission your first study", cta: "Launch brief", ctaType: "launch_brief" },
            { action: "Upload an existing client research report to the portal", cta: "Contact Innovatr", ctaType: "contact" },
          ],
        },
        test: {
          headline: "Launch a brief to get your first consumer data into the system.",
          insights: [
            "No study results are connected to your account yet.",
            "Test24 delivers concept scores in under 24 hours.",
            "Uploaded client reports unlock benchmarking and gap analysis.",
          ],
          nextActions: [
            { action: "Launch a Test24 Brief to commission concept research", cta: "Launch brief", ctaType: "launch_brief" },
            { action: "Browse the Trends Library for category benchmarks", cta: "View reports", ctaType: "view_report" },
            { action: "Contact Innovatr to upload an existing study", cta: "Contact Innovatr", ctaType: "contact" },
          ],
        },
        act: {
          headline: "Upload your research evidence to unlock strategic recommendations.",
          insights: [
            "No research evidence is connected yet — recommendations require data.",
            "Gaps analysis and next-step sequencing are powered by your portfolio.",
            "Even one uploaded study unlocks the Act phase insights engine.",
          ],
          nextActions: [
            { action: "Upload a completed research report to unlock gap analysis", cta: "Contact Innovatr", ctaType: "contact" },
            { action: "Launch a Test24 Brief to start building your evidence base", cta: "Launch brief", ctaType: "launch_brief" },
            { action: "Browse the Trends Library for category context", cta: "View reports", ctaType: "view_report" },
          ],
        },
      };
      return map[p] ?? map.explore;
    }

    try {
      if (!process.env.OPENAI_API_KEY) {
        const fb = fallbackInsights(phase);
        phaseInsightsCache.set(cacheKey, { data: fb, expiresAt: Date.now() + PHASE_INSIGHTS_TTL_MS });
        return res.json(fb);
      }

      const company = companyId ? await storage.getCompany(companyId) : null;
      const [clientReportsRaw, studiesRaw, allReports] = await Promise.all([
        companyId ? storage.getClientReportsByCompanyId(companyId) : Promise.resolve([]),
        companyId ? storage.getStudiesByCompanyId(companyId) : Promise.resolve([]),
        storage.getAllReports(),
      ]);

      const trendSample = allReports
        .filter(r => r.status === "published" && !r.isArchived && !(r.clientCompanyIds?.length))
        .slice(0, 6)
        .map(r => r.title)
        .join(", ");

      const studySummary = studiesRaw.slice(0, 5).map(s =>
        `• ${s.title} (${s.status}${s.description ? ` — ${String(s.description).slice(0, 100)}` : ""})`
      ).join("\n");

      const reportSummary = clientReportsRaw.slice(0, 3).map(cr => {
        const lines = [`• "${cr.title}"`];
        if (cr.topIdeaLabel) lines.push(`  Top concept: "${cr.topIdeaLabel}" (IDEA: ${cr.topIdeaIdeaScore ?? "N/A"})`);
        if (cr.verbatim1) lines.push(`  Verbatim: "${String(cr.verbatim1).slice(0, 150)}"`);
        return lines.join("\n");
      }).join("\n\n");

      const hasData = studiesRaw.length > 0 || clientReportsRaw.length > 0;
      const companyName = company?.name ?? "this company";
      const industry = company?.industry ? ` in the ${company.industry} sector` : "";

      const phaseContext: Record<Phase, string> = {
        explore: "The user is in the EXPLORE phase — scanning for signals and opportunities. Help them decide what's worth testing next.",
        test: "The user is in the TEST phase — reviewing study findings or planning new tests. Focus on what the data shows and what gaps remain.",
        act: "The user is in the ACT phase — deciding what to do next based on research evidence. Bridge findings and strategic action.",
      };
      const phaseQuestion: Record<Phase, string> = {
        explore: `What are the most important market signals and untested opportunities for ${companyName}${industry} right now?`,
        test: `What do ${companyName}'s findings show, and what critical gaps still need to be tested?`,
        act: `Based on ${companyName}'s research evidence, what are the top 2–3 actions to take in the next 30–90 days?`,
      };

      const contextSection = hasData
        ? `COMPANY: ${companyName}${industry}
STUDIES (${studiesRaw.length} total):
${studySummary || "None"}
CLIENT REPORTS (${clientReportsRaw.length} total):
${reportSummary || "None"}
TREND LIBRARY SAMPLE: ${trendSample || "None"}`
        : `COMPANY: ${companyName} — NO RESEARCH DATA YET. Provide onboarding guidance only.`;

      const systemPrompt = `You are a senior market research analyst providing a personalised daily briefing for a brand team. ${phaseContext[phase as Phase]}

Be specific and evidence-backed. If company data is present, reference specific studies, scores, or verbatims. If no data exists, give exactly 3 concrete portal actions.

OUTPUT: Return ONLY a valid JSON object — no markdown, no code fences, no extra text:
{
  "headline": "One sentence — the single most important thing for this phase right now (max 20 words, direct, specific)",
  "insights": ["concrete finding or signal 1", "concrete finding or signal 2", "concrete finding or signal 3"],
  "nextActions": [
    {"action": "specific action tied to evidence", "cta": "max 4 words sentence case", "ctaType": "launch_brief|book_consult|view_report|contact"}
  ]
}

Rules: insights = 2–3 items. nextActions = 2–3 items. If no data, nextActions must use: view_report, launch_brief, contact. CTA text must be sentence case (e.g. "Launch brief", "View reports", "Book consult") — never title case.`;

      const OpenAI = (await import("openai")).default;
      const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

      const completion = await openai.chat.completions.create({
        model: "gpt-4o-mini",
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: `${contextSection}\n\nQUESTION: ${phaseQuestion[phase as Phase]}` },
        ],
        max_completion_tokens: 700,
        temperature: 0.55,
      });

      const rawText = (completion.choices[0]?.message?.content ?? "").trim();
      let result: object;
      try {
        result = JSON.parse(rawText);
      } catch {
        const jsonMatch = rawText.match(/\{[\s\S]*\}/);
        result = jsonMatch ? JSON.parse(jsonMatch[0]) : fallbackInsights(phase);
      }

      phaseInsightsCache.set(cacheKey, { data: result, expiresAt: Date.now() + PHASE_INSIGHTS_TTL_MS });
      return res.json(result);
    } catch (error: any) {
      console.error("Phase insights error:", error);
      const fb = fallbackInsights(phase);
      return res.json(fb);
    }
  });

  app.get("/api/admin/companies/:companyId/client-reports", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const { companyId } = req.params;
      const reports = await storage.getClientReportsByCompanyId(companyId);
      res.json(reports);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  // ── CSV Data File Routes (admin-only) ────────────────────────────────────

  /**
   * Validate a CSV buffer before storing it.
   * Returns a human-readable error string, or null if the file is valid.
   */
  function validateCsvBuffer(buffer: Buffer, filename: string): string | null {
    // 1. Encoding check — must be valid UTF-8
    let text: string;
    try {
      // Node's TextDecoder will throw on invalid byte sequences when fatal:true
      text = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
    } catch {
      return `"${filename}" appears to use a non-UTF-8 encoding. Please save the file as UTF-8 CSV and try again.`;
    }

    // 2. Strip BOM if present
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);

    // 3. Split into non-empty lines
    const lines = text.split(/\r?\n/).filter(l => l.trim().length > 0);

    // 4. Must have at least a header row + one data row
    if (lines.length < 2) {
      return `"${filename}" has fewer than 2 rows (found ${lines.length}). The file must have a header row followed by at least one row of data.`;
    }

    // 5. Parse the header row — must have at least one non-empty column name
    const parseCSVLine = (line: string): string[] => {
      const result: string[] = [];
      let current = "";
      let inQuotes = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
          if (inQuotes && line[i + 1] === '"') { current += '"'; i++; }
          else inQuotes = !inQuotes;
        } else if (ch === ',' && !inQuotes) {
          result.push(current);
          current = "";
        } else {
          current += ch;
        }
      }
      result.push(current);
      return result;
    };

    const headers = parseCSVLine(lines[0]).map(h => h.trim());
    const nonEmptyHeaders = headers.filter(h => h.length > 0);
    if (nonEmptyHeaders.length === 0) {
      return `"${filename}" has no column headers in the first row. The first row must contain column names.`;
    }

    // 6. Warn if the first data row has far fewer columns than the header
    // (likely a badly-structured/non-tabular layout)
    const firstDataCols = parseCSVLine(lines[1]).length;
    if (headers.length > 1 && firstDataCols < Math.ceil(headers.length / 2)) {
      return `"${filename}" looks non-tabular — the header row has ${headers.length} columns but the first data row only has ${firstDataCols}. Please check the file layout and try again.`;
    }

    return null; // ✓ valid
  }

  const CSV_EXTENSIONS = new Set([".csv"]);

  // Upload one or more report asset files to a client report
  app.post(
    "/api/admin/client-reports/:reportId/data-files",
    requireAdmin,
    reportAssetUpload.array("files", 20),
    async (req: AuthenticatedRequest, res) => {
      try {
        const { reportId } = req.params;
        const report = await storage.getClientReport(reportId);
        if (!report) return res.status(404).json({ error: "Client report not found" });

        const files = req.files as Express.Multer.File[];
        if (!files || files.length === 0) return res.status(400).json({ error: "No files uploaded" });

        // Validate any CSV files before storing anything
        for (const file of files) {
          const ext = file.originalname.toLowerCase().match(/\.[^.]+$/)?.[0] ?? "";
          if (CSV_EXTENSIONS.has(ext)) {
            const validationError = validateCsvBuffer(file.buffer, file.originalname);
            if (validationError) {
              return res.status(422).json({ error: validationError });
            }
          }
        }

        const created = [];
        for (const file of files) {
          const timestamp = Date.now();
          const safeName = file.originalname.replace(/[^a-zA-Z0-9._-]/g, "_");
          const storagePath = `client_report_data_files/${report.companyId}/${reportId}/${timestamp}-${safeName}`;

          // Text extraction runs on the in-memory buffer — independent of object storage
          let pageCount: number | null = null;
          let extractedText: string | null = null;
          const ext = file.originalname.toLowerCase().match(/\.[^.]+$/)?.[0] ?? "";
          if (ext === ".pdf") {
            const { getPdfPageCount: _gpc, extractPdfText: _ept } = await import("./ai-query-handler");
            [pageCount, extractedText] = await Promise.all([
              _gpc(file.buffer).catch(() => null),
              _ept(file.buffer).catch(() => null),
            ]);
          } else if (ext === ".pptx" || ext === ".ppt") {
            const { getPptxSlideCount: _gsc, extractPptxText: _ext } = await import("./ai-query-handler");
            [pageCount, extractedText] = await Promise.all([
              _gsc(file.buffer).catch(() => null),
              _ext(file.buffer).catch(() => null),
            ]);
          } else if (ext === ".csv") {
            extractedText = file.buffer.toString("utf8").slice(0, 50000) || null;
          }

          // Upload to object storage (needed for downloads). If storage fails, the extracted
          // text is still saved to DB so the LLM ASK feature works — fileUrl is empty string.
          const uploadResult = await uploadFile(file.buffer, storagePath);
          const fileUrl = (uploadResult.ok && uploadResult.path)
            ? `/api/files/${uploadResult.path}`
            : "";
          if (!uploadResult.ok) {
            console.warn(`Storage unavailable for "${file.originalname}": ${uploadResult.error}. Extracted text will still be stored for LLM use.`);
          }

          const record = await storage.createClientReportDataFile({
            clientReportId: reportId,
            companyId: report.companyId,
            filename: file.originalname,
            fileUrl,
            mimeType: file.mimetype || "application/octet-stream",
            extractedText: extractedText ?? undefined,
            pageCount: pageCount ?? undefined,
          });
          created.push({ ...record, pageCount, storageOk: uploadResult.ok });
        }

        const totalPages = created.reduce((sum: number, f: any) => sum + (f.pageCount ?? 0), 0);
        const storageFailures = created.filter((f: any) => !f.storageOk).length;
        res.json({
          success: true,
          files: created,
          totalPages: totalPages > 0 ? totalPages : null,
          storageWarning: storageFailures > 0
            ? `${storageFailures} file(s) saved for LLM use but unavailable for download (storage error).`
            : undefined,
        });
      } catch (error: any) {
        console.error("Asset upload error:", error);
        res.status(500).json({ error: error.message });
      }
    }
  );

  // List report asset files for a client report
  app.get("/api/admin/client-reports/:reportId/data-files", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const { reportId } = req.params;
      const files = await storage.getDataFilesByReportId(reportId);
      res.json(files);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  // Delete a CSV data file
  app.delete("/api/admin/client-reports/data-files/:fileId", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const { fileId } = req.params;
      const file = await storage.getClientReportDataFile(fileId);
      if (!file) return res.status(404).json({ error: "File not found" });

      // Delete from storage
      if (file.fileUrl.startsWith("/api/files/")) {
        const storagePath = file.fileUrl.slice("/api/files/".length);
        await deleteFile(storagePath).catch(() => {});
      }

      await storage.deleteClientReportDataFile(fileId);
      res.json({ success: true });
    } catch (error: any) {
      console.error("CSV delete error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  // Get company for the authenticated user (for member portal)
  app.get("/api/member/company", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const sessionUser = req.user!;

      if (!sessionUser.companyId) {
        return res.status(404).json({ error: "User not associated with a company" });
      }
      
      const company = await storage.getCompany(sessionUser.companyId);
      if (!company) {
        return res.status(404).json({ error: "Company not found" });
      }
      
      res.json(company);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  // Get briefs for the authenticated user
  app.get("/api/member/briefs", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const sessionUser = req.user!;

      if (!sessionUser.companyId) {
        return res.json([]);
      }

      const briefs = await storage.getBriefSubmissionsByCompanyId(sessionUser.companyId);
      briefs.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      res.json(briefs);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Get credit ledger history for the authenticated user's company
  app.get("/api/member/credit-ledger", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const sessionUser = req.user!;

      if (!sessionUser.companyId) {
        return res.json([]); // No company, no credit history
      }
      
      const ledgerEntries = await storage.getCreditLedgerByCompanyId(sessionUser.companyId);
      res.json(ledgerEntries);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Subscription management endpoints
  app.get("/api/admin/subscriptions", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const subscriptions = await storage.getAllSubscriptions();
      res.json(subscriptions);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  app.get("/api/admin/subscriptions/:id", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const { id } = req.params;
      const subscription = await storage.getSubscription(id);
      if (!subscription) {
        return res.status(404).json({ error: "Subscription not found" });
      }
      res.json(subscription);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  app.patch("/api/admin/subscriptions/:id", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const { id } = req.params;
      const subscription = await storage.getSubscription(id);
      if (!subscription) {
        return res.status(404).json({ error: "Subscription not found" });
      }
      await storage.updateSubscription(id, req.body);
      res.json({ success: true });
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  // User subscription endpoints - require authentication
  app.get("/api/subscriptions/email/:email", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const sessionUser = req.user!;
      const { email } = req.params;
      
      // Only allow admin or the user themselves to view subscriptions
      if (!isAdminUser(sessionUser.email) && sessionUser.email !== email) {
        return res.status(403).json({ error: "Access denied" });
      }
      
      const subscriptions = await storage.getSubscriptionsByEmail(email);
      res.json(subscriptions);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  app.get("/api/subscriptions/user/:userId", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const sessionUser = req.user!;
      const { userId } = req.params;
      
      // Only allow admin or the user themselves to view subscriptions
      if (!isAdminUser(sessionUser.email) && sessionUser.id !== userId) {
        return res.status(403).json({ error: "Access denied" });
      }
      
      const subscriptions = await storage.getSubscriptionsByUserId(userId);
      res.json(subscriptions);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  // Cancel subscription endpoint - require authentication and ownership verification
  app.post("/api/subscriptions/:id/cancel", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const sessionUser = req.user!;
      const { id } = req.params;
      const subscription = await storage.getSubscription(id);
      if (!subscription) {
        return res.status(404).json({ error: "Subscription not found" });
      }
      
      // Verify ownership: user must own the subscription or be an admin
      if (!isAdminUser(sessionUser.email) && 
          subscription.customerEmail !== sessionUser.email && 
          subscription.userId !== sessionUser.id) {
        return res.status(403).json({ error: "Access denied" });
      }
      
      // Update subscription status to cancelled
      await storage.updateSubscription(id, {
        status: "cancelled",
        cancelledAt: new Date(),
      });
      
      // Note: In production, you would also need to cancel with PayFast API
      // using the subscription token to stop future billing
      console.log(`Subscription ${id} marked as cancelled. PayFast token: ${subscription.payfastToken}`);
      
      res.json({ success: true, message: "Subscription cancelled successfully" });
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  // File upload endpoints for App Storage - require admin access
  app.post("/api/upload/thumbnail", requireAdmin, fileUpload.single("file"), async (req: AuthenticatedRequest, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ error: "No file uploaded" });
      }

      const allowedImageTypes = ["image/jpeg", "image/png", "image/webp", "image/gif"];
      if (!allowedImageTypes.includes(req.file.mimetype)) {
        return res.status(400).json({ error: "Invalid file type. Only JPEG, PNG, WebP, and GIF images are allowed." });
      }

      const ext = req.file.originalname.split(".").pop() || "jpg";
      const timestamp = Date.now();
      const fileName = `thumbnails/${timestamp}-${Math.random().toString(36).substring(7)}.${ext}`;

      const result = await uploadFile(req.file.buffer, fileName);

      if (result.ok && result.path) {
        res.json({ 
          success: true, 
          path: result.path,
          url: `/api/files/${result.path}`
        });
      } else {
        res.status(500).json({ error: result.error || "Upload failed" });
      }
    } catch (error: any) {
      console.error("Thumbnail upload error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/upload/pdf", requireAdmin, fileUpload.single("file"), async (req: AuthenticatedRequest, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ error: "No file uploaded" });
      }

      if (req.file.mimetype !== "application/pdf") {
        return res.status(400).json({ error: "Invalid file type. Only PDF files are allowed." });
      }

      const timestamp = Date.now();
      const originalName = req.file.originalname.replace(/[^a-zA-Z0-9.-]/g, "_");
      const fileName = `pdfs/${timestamp}-${originalName}`;

      const result = await uploadFile(req.file.buffer, fileName);

      if (result.ok && result.path) {
        res.json({ 
          success: true, 
          path: result.path,
          url: `/api/files/${result.path}`
        });
      } else {
        res.status(500).json({ error: result.error || "Upload failed" });
      }
    } catch (error: any) {
      console.error("PDF upload error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  // Client report PDF upload endpoint - require admin access
  app.post("/api/upload/client-report", requireAdmin, fileUpload.single("file"), async (req: AuthenticatedRequest, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ error: "No file uploaded" });
      }

      if (req.file.mimetype !== "application/pdf") {
        return res.status(400).json({ error: "Invalid file type. Only PDF files are allowed." });
      }

      const companyId = req.body.companyId || "unknown";
      const timestamp = Date.now();
      const originalName = req.file.originalname.replace(/[^a-zA-Z0-9.-]/g, "_");
      const fileName = `client_reports/${companyId}/${timestamp}-${originalName}`;

      const result = await uploadFile(req.file.buffer, fileName);

      if (result.ok && result.path) {
        res.json({ 
          success: true, 
          path: result.path,
          url: `/api/files/${result.path}`
        });
      } else {
        res.status(500).json({ error: result.error || "Upload failed" });
      }
    } catch (error: any) {
      console.error("Client report upload error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  // Serve video assets from attached_assets folder (public access for demo videos)
  app.get("/api/assets/videos/:filename", async (req, res) => {
    try {
      const { filename } = req.params;
      const fs = await import("fs/promises");
      const path = await import("path");
      
      // Validate filename to prevent path traversal
      if (filename.includes("..") || filename.includes("/") || filename.includes("\\")) {
        return res.status(400).json({ error: "Invalid filename" });
      }
      
      const filePath = path.resolve(process.cwd(), "attached_assets", filename);
      
      // Check if file exists
      try {
        await fs.access(filePath);
      } catch {
        return res.status(404).json({ error: "Video not found" });
      }
      
      const stat = await fs.stat(filePath);
      const fileSize = stat.size;
      const range = req.headers.range;
      
      // Handle range requests for video streaming
      if (range) {
        const parts = range.replace(/bytes=/, "").split("-");
        const start = parseInt(parts[0], 10);
        const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
        const chunkSize = end - start + 1;
        
        const { createReadStream } = await import("fs");
        const file = createReadStream(filePath, { start, end });
        
        res.writeHead(206, {
          "Content-Range": `bytes ${start}-${end}/${fileSize}`,
          "Accept-Ranges": "bytes",
          "Content-Length": chunkSize,
          "Content-Type": "video/mp4",
        });
        
        file.pipe(res);
      } else {
        res.writeHead(200, {
          "Content-Length": fileSize,
          "Content-Type": "video/mp4",
        });
        
        const { createReadStream } = await import("fs");
        createReadStream(filePath).pipe(res);
      }
    } catch (error: any) {
      console.error("Video serve error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  // Brief files endpoint - requires authentication and company ownership check
  // Brief files are stored as: briefs/{companyName}/{filename}
  app.get("/api/public/brief-files/*", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const sessionUser = req.user!;
      const filePath = (req.params as Record<string, string>)[0];
      
      if (!filePath) {
        return res.status(400).json({ error: "File path required" });
      }

      // Validate this is a brief file path (security: only allow access to brief files)
      if (!filePath.startsWith("briefs/")) {
        return res.status(403).json({ error: "Access denied - invalid file path" });
      }

      const briefFile = await storage.getBriefFileByStoragePath(filePath);
      if (!briefFile) {
        return res.status(404).json({ error: "File not found" });
      }

      if (briefFile.companyId !== sessionUser.companyId) {
        return res.status(403).json({ error: "Access denied" });
      }

      const exists = await fileExists(filePath);
      if (!exists) {
        console.log(`Brief file not found: ${filePath}`);
        return res.status(404).json({ error: "File not found" });
      }

      const fileBuffer = await downloadFile(filePath);
      if (!fileBuffer) {
        return res.status(500).json({ error: "Failed to download file" });
      }

      // Set content type based on file extension
      const ext = filePath.split(".").pop()?.toLowerCase();
      const contentTypes: Record<string, string> = {
        jpg: "image/jpeg",
        jpeg: "image/jpeg",
        png: "image/png",
        gif: "image/gif",
        webp: "image/webp",
        pdf: "application/pdf",
        docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        mp4: "video/mp4",
        mp3: "audio/mpeg",
        txt: "text/plain",
      };

      // Extract original filename from path for Content-Disposition
      const originalFileName = filePath.split("/").pop() || "download";
      
      res.setHeader("Content-Type", contentTypes[ext || ""] || "application/octet-stream");
      res.setHeader("Content-Disposition", `attachment; filename="${originalFileName}"`);
      res.setHeader("Cache-Control", "private, max-age=3600"); // 1 hour cache
      res.send(fileBuffer);
    } catch (error: any) {
      console.error("Brief file serve error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  // Public endpoint for report cover images (no auth required for library display)
  app.get("/api/files/reports/images/*", async (req, res) => {
    try {
      const imageName = (req.params as Record<string, string>)[0];
      if (!imageName) {
        return res.status(400).json({ error: "Image path required" });
      }
      
      const filePath = `reports/images/${imageName}`;
      
      if (filePath.includes("..") || !imageName.match(/\.(png|jpg|jpeg|gif|webp)$/i)) {
        return res.status(400).json({ error: "Invalid image path" });
      }

      const exists = await fileExists(filePath);
      if (!exists) {
        return res.status(404).json({ error: "Image not found" });
      }

      const fileBuffer = await downloadFile(filePath);
      if (!fileBuffer) {
        return res.status(500).json({ error: "Failed to download image" });
      }

      const ext = filePath.split(".").pop()?.toLowerCase();
      const contentTypes: Record<string, string> = {
        jpg: "image/jpeg",
        jpeg: "image/jpeg",
        png: "image/png",
        gif: "image/gif",
        webp: "image/webp",
      };

      res.setHeader("Content-Type", contentTypes[ext || ""] || "image/png");
      res.setHeader("Cache-Control", "public, max-age=31536000");
      res.send(fileBuffer);
    } catch (error: any) {
      console.error("Public report image serve error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  // Serve files from App Storage - require authentication with access control
  app.get("/api/files/*", async (req: AuthenticatedRequest, res) => {
    try {
      // Internal service bypass: allow server-side extraction to fetch files without a user session.
      // The secret is ephemeral (regenerated on restart) and only accepted from loopback.
      const { INTERNAL_FILE_SECRET } = await import("./internal-auth");
      const internalToken = req.headers["x-internal-service"] as string | undefined;
      const isInternal = internalToken === INTERNAL_FILE_SECRET &&
        (req.socket.remoteAddress === "127.0.0.1" || req.socket.remoteAddress === "::1" || req.socket.remoteAddress === "::ffff:127.0.0.1");

      if (!isInternal) {
        await new Promise<void>((resolve, reject) => {
          requireAuth(req, res, (err?: any) => err ? reject(err) : resolve());
        });
        if (res.headersSent) return;
      }

      const sessionUser = req.user;
      const filePath = (req.params as Record<string, string>)[0];
      
      if (!filePath) {
        return res.status(400).json({ error: "File path required" });
      }

      // Internal requests (from pdf-extractor) bypass all access checks.
      // Admins bypass all per-company and per-status access checks below.
      const requesterIsAdmin = isInternal || (sessionUser && (isAdminUser(sessionUser.email) || sessionUser.role === "ADMIN"));

      // Access control: authorize DB-backed tenant files before touching storage.
      if (!requesterIsAdmin && filePath.startsWith("client_reports/")) {
        const report = await storage.getClientReportByPdfUrl(`/api/files/${filePath}`);
        if (!report) {
          return res.status(404).json({ error: "File not found" });
        }
        if (report.companyId !== sessionUser?.companyId) {
          return res.status(403).json({ error: "Access denied" });
        }
      }

      // CSV data files: admin-only — members are never allowed access
      if (!requesterIsAdmin && filePath.startsWith("client_report_data_files/")) {
        return res.status(403).json({ error: "Access denied" });
      }

      if (!requesterIsAdmin && filePath.startsWith("briefs/")) {
        const briefFile = await storage.getBriefFileByStoragePath(filePath);
        if (!briefFile) {
          return res.status(404).json({ error: "File not found" });
        }
        if (briefFile.companyId !== sessionUser?.companyId) {
          return res.status(403).json({ error: "Access denied" });
        }
      }

      if (!requesterIsAdmin && filePath.startsWith("reports/")) {
        const report = await storage.getReportByPdfUrl(`/api/files/${filePath}`);
        if (!report || report.status !== "published" || report.isArchived) {
          return res.status(404).json({ error: "File not found" });
        }
        if (report.clientCompanyIds?.length && !report.clientCompanyIds.includes(sessionUser?.companyId ?? "")) {
          return res.status(403).json({ error: "Access denied" });
        }
      }

      const allowedFilePrefixes = ["client_reports/", "client_report_data_files/", "briefs/", "reports/", "company_logos/"];
      if (!allowedFilePrefixes.some((prefix) => filePath.startsWith(prefix))) {
        return res.status(403).json({ error: "Access denied" });
      }

      // Internal requests skip the exists check (Object Storage may not be
      // reachable from within the process; download is attempted directly).
      if (!isInternal) {
        const exists = await fileExists(filePath);
        if (!exists) {
          return res.status(404).json({ error: "File not found" });
        }
      }

      const fileBuffer = await downloadFile(filePath);
      if (!fileBuffer) {
        return res.status(500).json({ error: "Failed to download file" });
      }

      // Set content type based on file extension
      const ext = filePath.split(".").pop()?.toLowerCase();
      const contentTypes: Record<string, string> = {
        jpg: "image/jpeg",
        jpeg: "image/jpeg",
        png: "image/png",
        gif: "image/gif",
        webp: "image/webp",
        pdf: "application/pdf",
      };

      res.setHeader("Content-Type", contentTypes[ext || ""] || "application/octet-stream");
      res.setHeader("Cache-Control", "public, max-age=31536000");
      
      // Support custom download filename via query parameter
      // Usage: /api/files/path/to/file.pdf?download=My%20Report%20Name.pdf
      const downloadName = req.query.download as string | undefined;
      if (downloadName) {
        // Sanitize filename for Content-Disposition header
        const sanitizedName = downloadName.replace(/[^\w\s.-]/g, '').trim() || 'download';
        const finalName = sanitizedName.endsWith(`.${ext}`) ? sanitizedName : `${sanitizedName}.${ext}`;
        res.setHeader("Content-Disposition", `attachment; filename="${finalName}"`);
      }
      
      res.send(fileBuffer);
    } catch (error: any) {
      console.error("File serve error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  // Delete file from App Storage (admin only)
  app.delete("/api/files/*", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const filePath = (req.params as Record<string, string>)[0];
      
      if (!filePath) {
        return res.status(400).json({ error: "File path required" });
      }

      const success = await deleteFile(filePath);
      if (success) {
        res.json({ success: true });
      } else {
        res.status(500).json({ error: "Failed to delete file" });
      }
    } catch (error: any) {
      console.error("File delete error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/admin/files", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const prefix = req.query.prefix as string | undefined;
      const files = await listFiles(prefix);
      res.json({ files });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Generate sample invoice PDF for preview
  app.post("/api/invoice/sample", async (req, res) => {
    try {
      const { customerName, customerEmail, customerCompany, businessRegNumber, vatNumber, companyAddress, orderItems, totalAmount } = req.body;
      
      // Generate sample invoice number
      const now = new Date();
      const year = now.getFullYear();
      const month = String(now.getMonth() + 1).padStart(2, "0");
      const day = String(now.getDate()).padStart(2, "0");
      const sampleInvoiceNumber = `INV-${year}${month}${day}-SAMPLE`;

      const invoicePdf = await generateInvoicePdf({
        invoiceNumber: sampleInvoiceNumber,
        invoiceDate: now,
        customerName: customerName || "Sample Customer",
        customerEmail: customerEmail || "sample@example.com",
        customerCompany: customerCompany || "Sample Company (Pty) Ltd",
        businessRegNumber: businessRegNumber || "2024/123456/07",
        vatNumber: vatNumber || "4123456789",
        companyAddress: companyAddress || "123 Sample Street, City, 1234",
        orderItems: orderItems || [
          { type: "membership", description: "Entry Membership", quantity: 1, unitAmount: "5000" },
          { type: "addon", description: "Premium Support", quantity: 1, unitAmount: "2000" },
        ],
        currency: "ZAR",
      });

      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `inline; filename="Innovatr-Sample-Invoice-${sampleInvoiceNumber}.pdf"`);
      res.send(invoicePdf);
    } catch (error: any) {
      console.error("Sample invoice generation error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  // ======= Brief Submission Endpoints =======

  // Upload files for brief submission
  app.post("/api/briefs/upload", requireAuth, briefFileUpload.array("files", 5), async (req: AuthenticatedRequest, res) => {
    try {
      const files = req.files as Express.Multer.File[];
      const companyName = req.body.companyName || "unknown";
      
      if (!files || files.length === 0) {
        return res.status(400).json({ error: "No files uploaded" });
      }

      const uploadResults = [];
      
      // Sanitize company name for folder path (replace spaces and special chars with hyphens)
      const sanitizedCompanyName = companyName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 50) || "unknown";

      for (const file of files) {
        // Generate timestamp for unique filename
        const timestamp = Date.now();
        const fileId = randomUUID();
        
        // Get original filename parts
        const originalName = file.originalname;
        const lastDotIndex = originalName.lastIndexOf(".");
        const baseName = lastDotIndex > 0 ? originalName.slice(0, lastDotIndex) : originalName;
        const extension = lastDotIndex > 0 ? originalName.slice(lastDotIndex) : "";
        
        // Sanitize base name (keep readable but safe for storage)
        const sanitizedBaseName = baseName
          .replace(/[^a-zA-Z0-9._-]/g, "_")
          .slice(0, 80);
        
        // Build new filename: {original-name}_{timestamp}{extension}
        const newFileName = `${sanitizedBaseName}_${timestamp}${extension}`;
        
        // Storage path: briefs/{company-name}/{filename}
        const storagePath = `briefs/${sanitizedCompanyName}/${newFileName}`;

        // Upload to Replit Object Storage
        const uploadResult = await uploadFile(Buffer.from(file.buffer), storagePath);

        if (!uploadResult.ok) {
          console.error(`Failed to upload file ${file.originalname}:`, uploadResult.error);
          // Continue with other files, but log the failure
          continue;
        }

        // Build file metadata
        const fileMetadata = {
          id: fileId,
          fileName: file.originalname,
          fileSize: file.size,
          mimeType: file.mimetype,
          url: `/api/files/${storagePath}`,
          uploadedAt: new Date().toISOString(),
        };

        uploadResults.push(fileMetadata);
      }

      if (uploadResults.length === 0) {
        return res.status(500).json({ error: "Failed to upload any files" });
      }

      res.json({ success: true, files: uploadResults });
    } catch (error: any) {
      console.error("Brief file upload error:", error);
      res.status(500).json({ error: error.message || "File upload failed" });
    }
  });

  // Helper function to generate unique ID for file upload
  function randomUUID(): string {
    return crypto.randomUUID ? crypto.randomUUID() : 
      'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
        const r = Math.random() * 16 | 0;
        const v = c === 'x' ? r : (r & 0x3 | 0x8);
        return v.toString(16);
      });
  }

  // Create a new brief submission
  app.post("/api/briefs", async (req, res) => {
    try {
      const { z } = await import("zod");
      
      const briefFileSchema = z.object({
        id: z.string(),
        fileName: z.string(),
        fileSize: z.number(),
        mimeType: z.string(),
        url: z.string(),
        uploadedAt: z.string(),
      });

      const briefSchema = z.object({
        submittedByName: z.string().min(1, "Name is required"),
        submittedByEmail: z.string().email("Valid email is required"),
        submittedByContact: z.string().optional(),
        companyName: z.string().min(1, "Company name is required"),
        companyBrand: z.string().optional(),
        studyType: z.string().min(1, "Study type is required"),
        numIdeas: z.number().min(1).default(1),
        numConsumers: z.number().min(100).default(100),
        researchObjective: z.string().min(1, "Research objective is required"),
        regions: z.array(z.string()).default([]),
        ages: z.array(z.string()).default([]),
        genders: z.array(z.string()).default([]),
        incomes: z.array(z.string()).default([]),
        industry: z.string().optional(),
        competitors: z.array(z.string()).default([]),
        projectFileUrls: z.array(z.string()).default([]),
        files: z.array(briefFileSchema).default([]),
        // Payment and credits fields
        billingPreference: z.enum(["online", "invoice", "credits"]).optional(),
        paymentMethod: z.enum(["online", "invoice", "credits"]).optional(),
        basicCreditsUsed: z.number().default(0),
        proCreditsUsed: z.number().default(0),
        // companyId intentionally excluded: company scope is always derived from the
        // authenticated session to prevent cross-company credit deduction (IDOR).
        userId: z.string().nullable().optional(),
        concepts: z.array(z.object({
          name: z.string(),
          description: z.string().optional(),
          fileCount: z.number().optional(),
        })).optional(),
      });

      const validated = briefSchema.parse(req.body);

      // Normalize studyType to canonical form for Test24 types
      const lowerStudyType = validated.studyType.toLowerCase();
      if (lowerStudyType.includes("basic") || lowerStudyType.includes("pro")) {
        validated.studyType = lowerStudyType.includes("basic") ? "Test24 Basic" : "Test24 Pro";
      }

      // Server-side credit calculation - derive from brief data, don't trust client
      const creditsRequired = validated.numIdeas; // 1 credit per concept
      const isBasicStudy = validated.studyType.toLowerCase().includes("basic");
      let finalBasicCreditsUsed = 0;
      let finalProCreditsUsed = 0;

      // ── Resolve session context early (IDOR fix) ───────────────────────────────
      // The session is checked BEFORE companyId is assigned so that authenticated
      // users' company is always locked to the session value. A client-supplied
      // companyId in the body cannot be used to bill a different company's credits.
      let isMember = false;
      let sessionCompanyId: string | null = null;
      const sessionToken = req.cookies?.session;
      if (sessionToken) {
        try {
          const tokenHash = hashSessionToken(sessionToken);
          const session = await storage.getSessionByTokenHash(tokenHash);
          if (session && !isExpired(session.expiresAt)) {
            isMember = true;
            sessionCompanyId = session.companyId ?? null;
          }
        } catch (e) {
          // Session check failed — treat as unauthenticated
        }
      }

      // Determine credit deduction requirement
      // - "credits" payment: deduction required, reject if insufficient
      // - "invoice" payment with a companyId: attempt deduction, proceed if insufficient
      // - "online" payment: no credit deduction
      const isOnlinePayment = validated.paymentMethod === "online";

      // Credit payments require an authenticated session with a known company.
      // Unauthenticated callers cannot supply a companyId (it was removed from the schema),
      // so reject early rather than letting the request reach the credit deduction step.
      if (validated.paymentMethod === "credits" && !sessionCompanyId) {
        return res.status(401).json({
          success: false,
          error: "You must be signed in to a company account to pay with credits",
        });
      }

      // Company scope is always derived from the authenticated session; there is no
      // client-controlled fallback (companyId was stripped from the accepted schema).
      const companyIdStr: string | null = sessionCompanyId;

      // Verify company exists when a company ID is provided
      if (companyIdStr && validated.paymentMethod === "credits") {
        const company = await storage.getCompany(companyIdStr);
        if (!company) {
          return res.status(400).json({ success: false, error: "Company not found" });
        }
      }

      // Determine credit deduction payload for the transaction
      const creditType: "basic" | "pro" = isBasicStudy ? "basic" : "pro";
      const isCreditsPayment = validated.paymentMethod === "credits";
      const isInvoicePayment = validated.paymentMethod === "invoice";

      // For invoice path we still try to deduct, but insufficient credits won't block submission.
      // The transaction method throws with code INSUFFICIENT_CREDITS if deduction fails;
      // we only surface that error for the "credits" payment method.
      const creditDeductionPayload = (isCreditsPayment || isInvoicePayment) && companyIdStr ? {
        companyId: companyIdStr,
        creditType,
        amount: creditsRequired,
        description: `Brief launch${isInvoicePayment ? " (invoice billing)" : ""}: ${validated.studyType} study (${creditsRequired} concept${creditsRequired > 1 ? 's' : ''})`,
        userId: validated.userId || null,
      } : null;
      
      // Calculate price for online payments - member vs standard pricing
      const BASIC_PRICE_STANDARD = 5500;  // R5,500 for non-members
      const BASIC_PRICE_MEMBER = 5000;    // R5,000 for members
      const PRO_PRICE_STANDARD = 50000;   // R50,000 for non-members
      const PRO_PRICE_MEMBER = 45000;     // R45,000 for members
      
      const basicPrice = isMember ? BASIC_PRICE_MEMBER : BASIC_PRICE_STANDARD;
      const proPrice = isMember ? PRO_PRICE_MEMBER : PRO_PRICE_STANDARD;
      const pricePerConcept = isBasicStudy ? basicPrice : proPrice;
      const totalAmount = pricePerConcept * creditsRequired;

      // Execute the entire brief submission inside a single DB transaction:
      // credit deduction + ledger entry + brief creation + study creation are atomic.
      // If any step fails the entire transaction is rolled back.
      let brief: BriefSubmission;
      let submissionCreditsDeducted = false;

      try {
        const result = await storage.submitBriefWithCredits({
          briefData: {
            ...validated,
            concepts: validated.concepts || [],
            companyId: companyIdStr || null,
            paymentMethod: validated.paymentMethod || "online",
            paymentStatus: isOnlinePayment ? "pending" : null,
            basicCreditsUsed: isBasicStudy && creditDeductionPayload ? creditsRequired : 0,
            proCreditsUsed: !isBasicStudy && creditDeductionPayload ? creditsRequired : 0,
            status: "new",
          },
          studyData: {
            briefId: undefined, // assigned inside transaction from the created brief
            companyId: companyIdStr || undefined,
            companyName: validated.companyName,
            title: `${validated.companyBrand || validated.companyName} - ${isBasicStudy ? "Test24 Basic" : "Test24 Pro"}`,
            description: validated.researchObjective?.slice(0, 200) || "",
            studyType: isBasicStudy ? "basic" : "pro",
            status: "NEW",
            isTest24: true,
            tags: [validated.companyName, isBasicStudy ? "basic" : "pro", validated.industry || ""].filter(Boolean),
            submittedByEmail: validated.submittedByEmail,
            submittedByName: validated.submittedByName || undefined,
          },
          creditDeduction: creditDeductionPayload,
        });
        brief = result.brief;
        submissionCreditsDeducted = result.creditsDeducted;
        if (submissionCreditsDeducted) {
          if (isBasicStudy) finalBasicCreditsUsed = creditsRequired;
          else finalProCreditsUsed = creditsRequired;
          console.log(`Credits deducted in transaction for company ${companyIdStr}: Basic ${finalBasicCreditsUsed}, Pro ${finalProCreditsUsed}`);
        }
      } catch (txError: any) {
        // If insufficient credits and payment method requires them, return a user-friendly error
        if (txError.code === 'INSUFFICIENT_CREDITS' && isCreditsPayment) {
          return res.status(400).json({
            success: false,
            error: `Insufficient ${isBasicStudy ? "Basic" : "Pro"} credits. Required: ${creditsRequired}`,
          });
        }
        // For invoice path, insufficient credits just means we proceed without deducting —
        // re-run the transaction without credit deduction
        if (txError.code === 'INSUFFICIENT_CREDITS' && isInvoicePayment) {
          const result2 = await storage.submitBriefWithCredits({
            briefData: {
              ...validated,
              concepts: validated.concepts || [],
              companyId: companyIdStr || null,
              paymentMethod: validated.paymentMethod || "online",
              paymentStatus: isOnlinePayment ? "pending" : null,
              basicCreditsUsed: 0,
              proCreditsUsed: 0,
              status: "new",
            },
            studyData: {
              briefId: undefined,
              companyId: companyIdStr || undefined,
              companyName: validated.companyName,
              title: `${validated.companyBrand || validated.companyName} - ${isBasicStudy ? "Test24 Basic" : "Test24 Pro"}`,
              description: validated.researchObjective?.slice(0, 200) || "",
              studyType: isBasicStudy ? "basic" : "pro",
              status: "NEW",
              isTest24: true,
              tags: [validated.companyName, isBasicStudy ? "basic" : "pro", validated.industry || ""].filter(Boolean),
              submittedByEmail: validated.submittedByEmail,
              submittedByName: validated.submittedByName || undefined,
            },
            creditDeduction: null,
          });
          brief = result2.brief;
        } else {
          throw txError;
        }
      }

      // Get files array for emails (cast to expected type)
      const briefFiles = (brief.files || []) as Array<{
        id: string;
        fileName: string;
        fileSize: number;
        mimeType: string;
        url: string;
        uploadedAt: string;
      }>;

      // For online payments, don't send confirmation emails yet - wait for payment success
      if (!isOnlinePayment) {
        // Send client confirmation email
        try {
          await sendBriefConfirmationEmail({
            submittedByName: brief.submittedByName,
            submittedByEmail: brief.submittedByEmail,
            companyName: brief.companyName,
            studyType: brief.studyType,
            numIdeas: brief.numIdeas,
            researchObjective: brief.researchObjective,
            files: briefFiles,
          });
        } catch (emailError) {
          console.error("Failed to send brief confirmation email:", emailError);
        }

        // Send admin notification email
        try {
          await sendBriefAdminNotification({
            id: brief.id,
            submittedByName: brief.submittedByName,
            submittedByEmail: brief.submittedByEmail,
            submittedByContact: brief.submittedByContact,
            companyName: brief.companyName,
            companyBrand: brief.companyBrand,
            studyType: brief.studyType,
            numIdeas: brief.numIdeas,
            researchObjective: brief.researchObjective,
            regions: brief.regions ?? [],
            ages: brief.ages ?? [],
            genders: brief.genders ?? [],
            incomes: brief.incomes ?? [],
            industry: brief.industry,
            competitors: brief.competitors ?? [],
            projectFileUrls: brief.projectFileUrls ?? [],
            files: briefFiles,
            createdAt: brief.createdAt,
          });
        } catch (emailError) {
          console.error("Failed to send brief admin notification:", emailError);
        }
      }

      // For online payments, return payment details for checkout redirect
      if (isOnlinePayment) {
        res.status(201).json({ 
          success: true, 
          brief,
          requiresPayment: true,
          payment: {
            briefId: brief.id,
            amount: totalAmount.toFixed(2),
            currency: "ZAR",
            description: `${brief.studyType} - ${creditsRequired} concept${creditsRequired > 1 ? 's' : ''}`,
            customerName: brief.submittedByName,
            customerEmail: brief.submittedByEmail,
            customerCompany: brief.companyName,
          }
        });
      } else {
        res.status(201).json({ success: true, brief });
      }
    } catch (error: any) {
      console.error("Brief submission error:", error);
      if (error.name === "ZodError") {
        const firstError = error.errors?.[0]?.message || "Invalid input";
        return res.status(400).json({ success: false, error: firstError });
      }
      res.status(500).json({ success: false, error: "Failed to submit brief. Please try again." });
    }
  });

  // Get all brief submissions (admin only)
  app.get("/api/admin/briefs", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const briefs = await storage.getAllBriefSubmissions();
      res.json(briefs);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Get single brief submission
  app.get("/api/admin/briefs/:id", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const brief = await storage.getBriefSubmission(req.params.id);
      if (!brief) {
        return res.status(404).json({ error: "Brief not found" });
      }
      res.json(brief);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Update brief submission (admin only - for status updates, notes)
  app.patch("/api/admin/briefs/:id", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const { status, notes } = req.body;
      
      const brief = await storage.getBriefSubmission(req.params.id);
      if (!brief) {
        return res.status(404).json({ error: "Brief not found" });
      }

      const updates: Record<string, any> = {};
      if (status) updates.status = status;
      if (notes !== undefined) updates.notes = notes;

      await storage.updateBriefSubmission(req.params.id, updates);
      
      const updated = await storage.getBriefSubmission(req.params.id);
      res.json(updated);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Delete brief submission (admin only)
  app.delete("/api/admin/briefs/:id", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const brief = await storage.getBriefSubmission(req.params.id);
      if (!brief) {
        return res.status(404).json({ error: "Brief not found" });
      }

      // Delete any associated files from object storage
      if (brief.projectFileUrls && brief.projectFileUrls.length > 0) {
        for (const url of brief.projectFileUrls) {
          // Extract the file path from the URL (e.g., /api/files/briefs/... -> briefs/...)
          const match = url.match(/\/api\/files\/(.+)$/);
          if (match) {
            try {
              await deleteFile(match[1]);
            } catch (e) {
              console.warn(`Failed to delete file: ${match[1]}`, e);
            }
          }
        }
      }

      await storage.deleteBriefSubmission(req.params.id);
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // ==================== Studies Routes ====================
  // Studies represent the unified view of research projects linking briefs to completed reports
  
  // Get studies for the authenticated user
  // AI Brief Assistant submission — generates a questionnaire and emails hannah@innovatr.co.za
  app.post("/api/ai-brief/submit", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const {
        submittedByName, submittedByEmail, companyName,
        concept, objective, ages, genders, incomes, regions,
        studyType, numConcepts, context, files,
      } = req.body;

      if (!concept || !objective) {
        return res.status(400).json({ error: "Concept and objective are required" });
      }

      const briefId = `AI-${Date.now()}`;
      const studyLabel = (studyType || "basic").toLowerCase().includes("pro") ? "Test24 Pro" : "Test24 Basic";

      const questionnaire = `
SUGGESTED UPSIIDE SURVEY QUESTIONNAIRE
Generated by AI Brief Assistant · ${new Date().toLocaleDateString("en-GB")}

SECTION 1 — SCREENING
Q1. Are you the primary grocery/household shopper in your home?
Q2. How often do you purchase products in this category? (Daily / Weekly / Monthly / Rarely)

SECTION 2 — CONCEPT EXPOSURE
[Show concept stimulus: ${concept}]

SECTION 3 — INTEREST (Swipe right = interested, left = not interested)
Q3. How interested are you in this product/concept?
→ UPSIIDE SPLIT TEST: ${numConcepts || 1} concept${(numConcepts || 1) > 1 ? "s" : ""} · Purchase Intent Potential benchmark >81%

SECTION 4 — COMMITMENT
Q4. How likely would you be to buy this if it were available in-store at a competitive price?
→ Purchase Likelihood benchmark >53%

SECTION 5 — DIAGNOSTICS
Q5. What did you like most about this concept?
Q6. What, if anything, would make you hesitant to buy?
Q7. How does this compare to other products you currently buy in this category?

SECTION 6 — DEMOGRAPHICS (confirmation)
Age: ${(ages || []).join(", ") || "All"} · Gender: ${(genders || []).join(", ") || "All"}
Income: ${(incomes || []).join(", ") || "All"} · Region: ${(regions || []).join(", ") || "All"}
`;

      const fullObjective = `${objective}\n\n${questionnaire}${context ? `\n\nAdditional context: ${context}` : ""}`;
      const fileObjects = (files || []).map((name: string) => ({
        id: name,
        fileName: name,
        fileSize: 0,
        mimeType: "application/octet-stream",
        url: "",
        uploadedAt: new Date().toISOString(),
      }));

      // 1) Persist a backup of the brief to the database BEFORE we attempt to email,
      //    so a transient email failure can never lose the brief.
      let savedBriefId: string | null = null;
      try {
        const saved = await storage.createBriefSubmission({
          submittedByName: submittedByName || "Portal User",
          submittedByEmail: submittedByEmail || req.user?.email || "unknown@portal.local",
          submittedByContact: null,
          companyId: req.user?.companyId || null,
          companyName: companyName || "Unknown Company",
          companyBrand: concept,
          studyType: studyLabel,
          numIdeas: numConcepts || 1,
          numConsumers: 100,
          researchObjective: fullObjective,
          regions: regions || [],
          ages: ages || [],
          genders: genders || [],
          incomes: incomes || [],
          industry: null,
          competitors: [],
          projectFileUrls: [],
          files: fileObjects,
          concepts: [],
          paymentMethod: "invoice",
          paymentStatus: null,
          paymentIntentId: null,
          basicCreditsUsed: 0,
          proCreditsUsed: 0,
          status: "new",
          notes: "AI Brief Assistant submission (auto-generated questionnaire). Awaiting Hannah's approval.",
        } as any);
        savedBriefId = saved.id;
        console.log(`[ai-brief] saved DB backup id=${saved.id} for ${submittedByEmail}`);
      } catch (dbErr: any) {
        // DB persistence is REQUIRED — if we cannot save, we must not silently
        // try email-only and let the user think the brief is safe. Surface
        // the error immediately so the user can retry.
        console.error("[ai-brief] DB backup save FAILED:", dbErr?.message || dbErr);
        return res.status(500).json({
          error: "We could not save your brief. Please try again, or email it directly to hannah@innovatr.co.za.",
        });
      }

      // 2) Send admin email notification
      let emailSent = false;
      try {
        await sendBriefAdminNotification({
          id: savedBriefId || briefId,
          submittedByName: submittedByName || "Portal User",
          submittedByEmail: submittedByEmail || "",
          submittedByContact: null,
          companyName: companyName || "Unknown Company",
          companyBrand: concept,
          studyType: studyLabel,
          numIdeas: numConcepts || 1,
          researchObjective: fullObjective,
          regions: regions || [],
          ages: ages || [],
          genders: genders || [],
          incomes: incomes || [],
          industry: null,
          competitors: [],
          projectFileUrls: [],
          files: fileObjects,
          createdAt: new Date(),
        });
        emailSent = true;
      } catch (emailErr: any) {
        console.error("[ai-brief] Email send FAILED:", emailErr?.message || emailErr);
      }

      // If both DB save AND email failed, surface an error so the user knows
      if (!savedBriefId && !emailSent) {
        return res.status(500).json({
          error: "Failed to save and email brief. Please try again or contact hannah@innovatr.co.za directly.",
        });
      }

      res.json({
        success: true,
        briefId: savedBriefId || briefId,
        savedToDatabase: !!savedBriefId,
        emailSent,
      });
    } catch (error: any) {
      console.error("AI brief submit error:", error);
      res.status(500).json({ error: error.message || "Failed to submit brief" });
    }
  });

  app.get("/api/member/studies", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const sessionUser = req.user!;
      // companyId always comes from the auth middleware (handles view-as correctly).
      const effectiveCompanyId = sessionUser.companyId ?? null;

      if (!effectiveCompanyId) {
        return res.json([]);
      }

      const studies = await storage.getStudiesByCompanyId(effectiveCompanyId);
      studies.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      res.json(studies);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Get user activity stats (personal stats for the logged-in user)
  app.get("/api/member/activity", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const sessionUser = req.user!;
      
      const userStudies = await storage.getStudiesByEmail(sessionUser.email);
      const completedStudies = userStudies.filter(s => s.status === "COMPLETED");
      const liveStudies = userStudies.filter(s => s.status === "IN_PROGRESS" || s.status === "SUBMITTED" || s.status === "NEW");
      
      const reportsDownloaded = await storage.getUserReportDownloadCount(sessionUser.id);
      
      let discountSaved = 0;
      for (const study of completedStudies) {
        if (study.studyType === "basic") {
          discountSaved += 5000;
        } else if (study.studyType === "pro") {
          discountSaved += 5000;
        }
      }

      let basicCreditsRemaining = 0;
      let proCreditsRemaining = 0;
      if (sessionUser.companyId) {
        const company = await storage.getCompany(sessionUser.companyId);
        if (company) {
          basicCreditsRemaining = (company.basicCreditsTotal || 0) - (company.basicCreditsUsed || 0);
          proCreditsRemaining = (company.proCreditsTotal || 0) - (company.proCreditsUsed || 0);
        }
      }
      
      res.json({
        studiesCompleted: completedStudies.length,
        liveStudies: liveStudies.length,
        reportsDownloaded,
        discountSaved,
        basicCreditsRemaining,
        proCreditsRemaining,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Sandbox Runs
  app.get("/api/member/sandbox-runs", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const sessionUser = req.user!;
      if (!sessionUser.companyId) return res.json([]);
      const runs = await storage.getSandboxRunsByCompanyId(sessionUser.companyId);
      res.json(runs);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/member/sandbox-runs", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const sessionUser = req.user!;
      if (!sessionUser.companyId) return res.status(400).json({ error: "No company associated with account" });
      const parsed = insertSandboxRunSchema.parse({
        ...req.body,
        companyId: sessionUser.companyId,
        userId: sessionUser.id,
      });
      const run = await storage.createSandboxRun(parsed);
      res.status(201).json(run);
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  // ── Member Document Upload (self-service document library) ──────────────────

  // Helper: run full extraction + AI analysis on a member document buffer
  async function processMemberDocument(docId: string, buffer: Buffer, fileType: string, originalName: string): Promise<void> {
    try {
      await storage.updateMemberDocument(docId, { status: "extracting", errorMessage: null });

      const { extractDocumentText, mimeToFileType } = await import("./data-manager-extractor");
      const ext = mimeToFileType("", originalName);
      const result = await extractDocumentText(buffer, fileType || ext, originalName, docId);

      if (result.error && (!result.text || result.text.length < 10)) {
        await storage.updateMemberDocument(docId, {
          status: "failed",
          errorMessage: result.error,
          extractionMethod: result.extractionMethod,
          pageCount: result.pageCount ?? undefined,
        });
        return;
      }

      await storage.updateMemberDocument(docId, {
        status: "analysing",
        extractedText: result.text,
        extractionMethod: result.extractionMethod,
        pageCount: result.pageCount ?? undefined,
      });

      // AI analysis: summary + tags
      let aiSummary: string | null = null;
      let aiTags: string[] = [];
      try {
        const OpenAI = (await import("openai")).default;
        const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
        const textSnippet = result.text.slice(0, 8000);
        const analysisRes = await openai.chat.completions.create({
          model: "gpt-4o-mini",
          max_completion_tokens: 400,
          messages: [
            {
              role: "system",
              content: "You are a research analyst. Respond with JSON only: {\"summary\": \"<2-3 sentence summary>\", \"tags\": [\"<tag1>\", \"<tag2>\", \"<tag3>\"]}",
            },
            {
              role: "user",
              content: `Analyse this document and provide a short summary and 3-5 keyword tags:\n\n${textSnippet}`,
            },
          ],
          response_format: { type: "json_object" },
        });
        const parsed = JSON.parse(analysisRes.choices[0].message.content ?? "{}");
        aiSummary = parsed.summary ?? null;
        aiTags = Array.isArray(parsed.tags) ? parsed.tags.slice(0, 5) : [];
      } catch (aiErr: any) {
        console.warn(`[member-docs] AI analysis failed for ${docId}: ${aiErr?.message}`);
      }

      await storage.updateMemberDocument(docId, {
        status: "ai_ready",
        isAiReady: true,
        aiSummary,
        aiTags,
      });
    } catch (err: any) {
      console.error(`[member-docs] Processing failed for ${docId}:`, err);
      await storage.updateMemberDocument(docId, {
        status: "failed",
        errorMessage: err?.message ?? "Processing failed",
      }).catch(() => {});
    }
  }

  // POST /api/member/documents — upload a new document
  app.post("/api/member/documents", requireAuth, memberDocUpload.single("file"), async (req: AuthenticatedRequest, res) => {
    try {
      const user = req.user!;
      if (!user.companyId) return res.status(400).json({ error: "No company associated with this account" });
      if (!req.file) return res.status(400).json({ error: "No file uploaded" });

      const { originalname, buffer, mimetype, size } = req.file;
      const ext = (originalname.toLowerCase().match(/\.[^.]+$/)?.[0] ?? "");
      const safeName = originalname.replace(/[^a-zA-Z0-9._-]/g, "_");
      const storagePath = `member/${user.companyId}/${Date.now()}_${safeName}`;

      // Save to disk
      const fs = await import("fs");
      const path = await import("path");
      const uploadDir = path.join(process.cwd(), "server", "uploads", "member", user.companyId);
      await fs.promises.mkdir(uploadDir, { recursive: true });
      await fs.promises.writeFile(path.join(process.cwd(), "server", "uploads", storagePath), buffer);

      const title = req.body?.title || originalname.replace(/\.[^.]+$/, "").replace(/[-_]/g, " ");

      const { mimeToFileType } = await import("./data-manager-extractor");
      const fileType = mimeToFileType(mimetype, originalname);

      const doc = await storage.createMemberDocument({
        companyId: user.companyId,
        userId: user.id,
        title,
        filename: originalname,
        fileSize: size,
        mimeType: mimetype,
        storagePath,
        status: "pending",
        isAiReady: false,
      });

      // Process asynchronously — don't block the response
      setImmediate(() => processMemberDocument(doc.id, buffer, fileType, originalname));

      res.status(201).json(doc);
    } catch (err: any) {
      res.status(500).json({ error: err?.message ?? "Upload failed" });
    }
  });

  // GET /api/member/documents — list documents for the authenticated user's company
  app.get("/api/member/documents", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const user = req.user!;
      if (!user.companyId) return res.json([]);
      const docs = await storage.getMemberDocumentsByCompanyId(user.companyId);
      // Strip extractedText (too large for list view)
      const safe = docs.map(({ extractedText, ...d }) => d);
      res.json(safe);
    } catch (err: any) {
      res.status(500).json({ error: err?.message });
    }
  });

  // DELETE /api/member/documents/:id
  app.delete("/api/member/documents/:id", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const user = req.user!;
      const doc = await storage.getMemberDocument(req.params.id);
      if (!doc) return res.status(404).json({ error: "Document not found" });
      if (doc.companyId !== user.companyId) return res.status(403).json({ error: "Access denied" });

      // Delete from disk (best-effort)
      try {
        const fs = await import("fs");
        const path = await import("path");
        const fullPath = path.join(process.cwd(), "server", "uploads", doc.storagePath);
        await fs.promises.unlink(fullPath);
      } catch { /* ok if already gone */ }

      await storage.deleteMemberDocument(doc.id);
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ error: err?.message });
    }
  });

  // POST /api/member/documents/:id/reanalyse — retry failed or re-process a document
  app.post("/api/member/documents/:id/reanalyse", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const user = req.user!;
      const doc = await storage.getMemberDocument(req.params.id);
      if (!doc) return res.status(404).json({ error: "Document not found" });
      if (doc.companyId !== user.companyId) return res.status(403).json({ error: "Access denied" });

      // Read file from disk
      const fs = await import("fs");
      const path = await import("path");
      const fullPath = path.join(process.cwd(), "server", "uploads", doc.storagePath);
      const buffer = await fs.promises.readFile(fullPath).catch(() => null);
      if (!buffer) return res.status(400).json({ error: "Original file not found. Please re-upload." });

      const { mimeToFileType } = await import("./data-manager-extractor");
      const fileType = mimeToFileType(doc.mimeType, doc.filename);

      await storage.updateMemberDocument(doc.id, { status: "pending", errorMessage: null, isAiReady: false });
      setImmediate(() => processMemberDocument(doc.id, buffer, fileType, doc.filename));

      res.json({ ok: true, status: "pending" });
    } catch (err: any) {
      res.status(500).json({ error: err?.message });
    }
  });

  // GET /api/admin/companies/:companyId/member-documents — admin read-only view
  app.get("/api/admin/companies/:companyId/member-documents", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const docs = await storage.getMemberDocumentsByCompanyId(req.params.companyId);
      const safe = docs.map(({ extractedText, ...d }) => d);
      res.json(safe);
    } catch (err: any) {
      res.status(500).json({ error: err?.message });
    }
  });

  // GET /api/admin/documents/all — unified view of all documents (data_manager + member_documents)
  app.get("/api/admin/documents/all", requireAdmin, async (_req: AuthenticatedRequest, res) => {
    try {
      const [dmDocs, memberDocs, allCompanies] = await Promise.all([
        storage.listDataManagerDocuments(),
        storage.getAllMemberDocuments(),
        storage.getAllCompanies(),
      ]);

      const companyMap = new Map(allCompanies.map(c => [c.id, c.name]));

      const unified: any[] = [
        ...dmDocs.map(d => ({
          id: d.id,
          name: d.friendlyName || d.originalName,
          sourceType: "data_manager" as const,
          docType: d.docType,
          companyId: d.companyId,
          companyName: d.companyId ? (companyMap.get(d.companyId) ?? "Unknown") : "All Companies",
          storageLocation: d.storageLocation === "object-storage"
            ? "object-storage"
            : d.storageKey
              ? `disk: ${d.storageKey}`
              : "disk",
          aiStatus: d.extractionStatus,
          isAiReady: d.extractionStatus === "ai_ready",
          uploadedAt: d.uploadedAt,
        })),
        ...memberDocs.map(d => ({
          id: d.id,
          name: d.title || d.filename,
          sourceType: "member_upload" as const,
          docType: "member" as const,
          companyId: d.companyId,
          companyName: companyMap.get(d.companyId) ?? "Unknown",
          storageLocation: d.storagePath,
          aiStatus: d.isAiReady ? "ai_ready" : d.status,
          isAiReady: d.isAiReady,
          uploadedAt: d.createdAt,
          filename: d.filename,
          memberStatus: d.status,
        })),
      ];

      unified.sort((a, b) => new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime());
      res.json(unified);
    } catch (err: any) {
      res.status(500).json({ error: err?.message });
    }
  });

  // Get all studies (admin only)
  app.get("/api/admin/studies", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const studies = await storage.getAllStudies();
      res.json(studies);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Create a new study from a brief (admin only)
  app.post("/api/admin/studies", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const studySchema = z.object({
        briefId: z.string().optional(),
        companyId: z.string().optional(),
        companyName: z.string().min(1, "Company name required"),
        title: z.string().min(1, "Title required"),
        description: z.string().optional(),
        studyType: z.enum(["basic", "pro"]),
        status: z.enum(["NEW", "AUDIENCE_LIVE", "ANALYSING_DATA", "COMPLETED"]).default("NEW"),
        isTest24: z.boolean().default(true),
        tags: z.array(z.string()).default([]),
        submittedByEmail: z.string().email("Valid email required"),
        submittedByName: z.string().optional(),
      });

      const validated = studySchema.parse(req.body);
      const study = await storage.createStudy(validated);
      
      res.status(201).json(study);
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      res.status(500).json({ error: error.message });
    }
  });

  // Create a study from an existing brief (admin only)
  app.post("/api/admin/studies/from-brief/:briefId", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const brief = await storage.getBriefSubmission(req.params.briefId);
      if (!brief) {
        return res.status(404).json({ error: "Brief not found" });
      }

      // Check if a study already exists for this brief
      const existingStudy = await storage.getStudyByBriefId(brief.id);
      if (existingStudy) {
        return res.status(400).json({ error: "A study already exists for this brief", study: existingStudy });
      }

      // Create study from brief data
      const study = await storage.createStudy({
        briefId: brief.id,
        companyName: brief.companyName,
        title: `${brief.companyBrand || brief.companyName} - ${brief.studyType === "basic" ? "Test24 Basic" : "Test24 Pro"}`,
        description: brief.researchObjective.slice(0, 200),
        studyType: brief.studyType as "basic" | "pro",
        status: "NEW",
        isTest24: true,
        tags: [brief.companyName, brief.studyType, brief.industry || ""].filter(Boolean),
        submittedByEmail: brief.submittedByEmail,
        submittedByName: brief.submittedByName,
      });

      res.status(201).json(study);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Get a single study (admin only)
  app.get("/api/admin/studies/:id", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const study = await storage.getStudy(req.params.id);
      if (!study) {
        return res.status(404).json({ error: "Study not found" });
      }
      res.json(study);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Update study (admin only - for general updates)
  app.patch("/api/admin/studies/:id", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const study = await storage.getStudy(req.params.id);
      if (!study) {
        return res.status(404).json({ error: "Study not found" });
      }

      const updateSchema = z.object({
        title: z.string().optional(),
        description: z.string().optional(),
        tags: z.array(z.string()).optional(),
        reportUrl: z.string().optional(),
        clientReportId: z.string().optional(),
      });

      const validated = updateSchema.parse(req.body);
      await storage.updateStudy(req.params.id, validated);

      const updated = await storage.getStudy(req.params.id);
      res.json(updated);
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      res.status(500).json({ error: error.message });
    }
  });

  // Update study status (admin only - optionally triggers email notifications)
  app.patch("/api/admin/studies/:id/status", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const study = await storage.getStudy(req.params.id);
      if (!study) {
        return res.status(404).json({ error: "Study not found" });
      }

      const statusSchema = z.object({
        status: z.enum(["NEW", "AUDIENCE_LIVE", "ANALYSING_DATA", "COMPLETED"]),
        reportUrl: z.string().optional(), // For COMPLETED status
        sendNotification: z.boolean().optional().default(true), // Whether to send email notification
      });

      const { status, reportUrl, sendNotification } = statusSchema.parse(req.body);
      const previousStatus = study.status;

      // Update the status
      const updatedStudy = await storage.updateStudyStatus(req.params.id, status);

      // If report URL provided with COMPLETED status, update it
      if (status === "COMPLETED" && reportUrl) {
        await storage.updateStudy(req.params.id, { 
          reportUrl, 
          deliveryDate: new Date() 
        });
      }

      // Send email notifications for status changes (if enabled)
      if (updatedStudy && previousStatus !== status && sendNotification) {
        try {
          if (status === "AUDIENCE_LIVE") {
            // Send "Your Test24 study is live" email
            await emailService.sendStudyLiveNotification({
              clientEmail: study.submittedByEmail,
              clientName: study.submittedByName || "Valued Client",
              studyTitle: study.title,
              studyType: study.studyType === "basic" ? "Test24 Basic" : "Test24 Pro",
              companyName: study.companyName,
            });
          } else if (status === "COMPLETED") {
            // Send "Your Test24 results are ready" email
            await emailService.sendStudyCompletedNotification({
              clientEmail: study.submittedByEmail,
              clientName: study.submittedByName || "Valued Client",
              studyTitle: study.title,
              studyType: study.studyType === "basic" ? "Test24 Basic" : "Test24 Pro",
              companyName: study.companyName,
              reportUrl: reportUrl || undefined,
            });
          }
        } catch (emailError) {
          // Log email error but don't fail the status update
          console.error("Failed to send study status notification email:", emailError);
        }
      }

      const finalStudy = await storage.getStudy(req.params.id);
      res.json(finalStudy);
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      res.status(500).json({ error: error.message });
    }
  });

  // ========================================
  // Admin Reports Audit Endpoint (Read-Only)
  // ========================================
  app.get("/api/admin/reports-audit", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      // Load reports.json for videoPaths data
      const fs = await import("fs").then(m => m.promises);
      const path = await import("path");
      let reportsJsonData: any[] = [];
      try {
        const jsonPath = path.join(process.cwd(), "client/src/data/reports.json");
        const jsonContent = await fs.readFile(jsonPath, "utf-8");
        reportsJsonData = JSON.parse(jsonContent);
      } catch (e) {
        console.log("Could not load reports.json, will rely on database only");
      }

      // Create a slug-to-videoPaths map from reports.json
      const videoPathsMap = new Map<string, string[]>();
      for (const r of reportsJsonData) {
        if (r.slug && r.videoPaths) {
          videoPathsMap.set(r.slug, r.videoPaths);
        }
      }

      // Get all reports from database (library reports only - exclude companyOnly)
      const allReports = await storage.getAllReports();
      const libraryReports = allReports.filter((r: any) => 
        r.accessLevel !== "companyOnly"
      );

      // Expected titles from user's audit request
      const expectedInsideTitles = [
        "Fairness Is the New Flex",
        "The Age of Effortless",
        "Believability Is the New Branding",
        "Indulgence Without Guilt",
        "Simplicity Has Status",
        "The New Non-Negotiable Treat",
        "From Vegan to Vital",
        "Banking Monogamy Is Dead",
        "The Oat Based Breakfast Revolution",
        "Cadbury Pocket Sized Joy",
        "The Return of the Third Place",
      ];

      const expectedOtherTitles = [
        "Wine Without Bottles",
        "Craft Cues",
        "Greenway Carrots Brand Health Study",
        "Rugani 100% Carrot Juice Concept Test",
      ];

      const allExpectedTitles = [...expectedInsideTitles, ...expectedOtherTitles];

      // Audit each library report
      interface AuditIssue {
        id: string;
        title: string;
        slug: string | null;
        category: string;
        problems: string[];
      }

      interface MissingExpected {
        title: string;
        expectedCategory: string;
        problem: string;
      }

      const issues: AuditIssue[] = [];
      const insideReports: any[] = [];
      const otherLibraryReports: any[] = [];

      for (const report of libraryReports) {
        const problems: string[] = [];
        const isInside = report.category === "Inside";
        
        if (isInside) {
          insideReports.push(report);
        } else {
          otherLibraryReports.push(report);
        }

        // Check for full content
        const hasBody = report.body && report.body.trim().length > 0;
        const hasContent = report.content && typeof report.content === "object";
        const hasFullContent = hasBody || hasContent;

        if (!hasFullContent) {
          problems.push("Missing full content (no body or content object)");
        }

        if (isInside) {
          // Inside reports need video
          const videoPaths = videoPathsMap.get(report.slug || "") || [];
          const hasVideo = videoPaths.length > 0;
          if (!hasVideo) {
            problems.push("Missing video (no videoPaths in reports.json)");
          }
        } else {
          // Non-Inside reports need PDF
          const hasPdf = report.pdfUrl && report.pdfUrl.trim().length > 0;
          if (!hasPdf) {
            problems.push("Missing attached PDF/report file");
          }
        }

        if (problems.length > 0) {
          issues.push({
            id: report.id,
            title: report.title,
            slug: report.slug,
            category: report.category,
            problems,
          });
        }
      }

      // Check for missing expected titles
      const missingExpected: MissingExpected[] = [];
      
      for (const title of allExpectedTitles) {
        // Normalize comparison - handle variations like "Oat Based" vs "Oat-Based"
        const normalizedTitle = title.toLowerCase().replace(/-/g, " ");
        const found = libraryReports.some((r: any) => {
          const reportTitle = r.title.toLowerCase().replace(/-/g, " ");
          return reportTitle.includes(normalizedTitle.substring(0, 20)) || 
                 normalizedTitle.includes(reportTitle.substring(0, 20));
        });
        
        if (!found) {
          const expectedCategory = expectedInsideTitles.includes(title) ? "Inside" : "Other (Insights/Launch/IRL)";
          missingExpected.push({
            title,
            expectedCategory,
            problem: "Not found in library reports (may be missing or mis-categorised as client report)",
          });
        }
      }

      // Build audit summary
      const okCount = libraryReports.length - issues.length;
      const auditResult = {
        summary: {
          totalLibraryReports: libraryReports.length,
          insideReports: insideReports.length,
          otherLibraryReports: otherLibraryReports.length,
          ok: okCount,
          issues: issues.length,
        },
        issues,
        missingExpected,
        // Additional detail for debugging
        categoryBreakdown: {
          Inside: insideReports.length,
          Insights: libraryReports.filter((r: any) => r.category === "Insights").length,
          Launch: libraryReports.filter((r: any) => r.category === "Launch").length,
          IRL: libraryReports.filter((r: any) => r.category === "IRL").length,
        },
        videoPathsFromJson: {
          totalMapped: videoPathsMap.size,
          withVideos: Array.from(videoPathsMap.entries()).filter(([_, v]) => v.length > 0).length,
        },
      };

      // Log full audit to console
      console.log("\n========================================");
      console.log("LIBRARY REPORTS AUDIT RESULTS");
      console.log("========================================\n");
      console.log("SUMMARY:");
      console.log(`  Total library reports: ${auditResult.summary.totalLibraryReports}`);
      console.log(`  Inside reports: ${auditResult.summary.insideReports}`);
      console.log(`  Other library reports: ${auditResult.summary.otherLibraryReports}`);
      console.log(`  OK (no issues): ${auditResult.summary.ok}`);
      console.log(`  With issues: ${auditResult.summary.issues}`);
      console.log("\nCATEGORY BREAKDOWN:");
      console.log(`  Inside: ${auditResult.categoryBreakdown.Inside}`);
      console.log(`  Insights: ${auditResult.categoryBreakdown.Insights}`);
      console.log(`  Launch: ${auditResult.categoryBreakdown.Launch}`);
      console.log(`  IRL: ${auditResult.categoryBreakdown.IRL}`);
      console.log(`\nVIDEO PATHS FROM reports.json:`);
      console.log(`  Total slugs mapped: ${auditResult.videoPathsFromJson.totalMapped}`);
      console.log(`  With videos: ${auditResult.videoPathsFromJson.withVideos}`);
      
      if (issues.length > 0) {
        console.log("\n========================================");
        console.log("ISSUES FOUND:");
        console.log("========================================");
        for (const issue of issues) {
          console.log(`\n[${issue.category}] ${issue.title}`);
          console.log(`  Slug: ${issue.slug || "(no slug)"}`);
          console.log(`  Problems:`);
          for (const p of issue.problems) {
            console.log(`    - ${p}`);
          }
        }
      }

      if (missingExpected.length > 0) {
        console.log("\n========================================");
        console.log("MISSING EXPECTED TITLES:");
        console.log("========================================");
        for (const missing of missingExpected) {
          console.log(`\n  "${missing.title}"`);
          console.log(`    Expected category: ${missing.expectedCategory}`);
          console.log(`    Problem: ${missing.problem}`);
        }
      }

      console.log("\n========================================");
      console.log("END OF AUDIT");
      console.log("========================================\n");

      res.json(auditResult);
    } catch (error: any) {
      console.error("Reports audit error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  // Activity Events - log user actions
  const activityBodySchema = z.object({
    actionType: z.string().min(1).max(50),
    entityType: z.string().max(50).optional().nullable(),
    entityId: z.string().optional().nullable(),
    entityName: z.string().optional().nullable(),
    metadata: z.record(z.unknown()).optional().nullable(),
  });

  app.post("/api/activity", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const user = req.user!;
      const parsed = activityBodySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Invalid activity data", details: parsed.error.flatten() });
      }
      const { actionType, entityType, entityId, entityName, metadata } = parsed.data;
      const event = await storage.createActivityEvent({
        userId: user.id,
        companyId: user.companyId ?? null,
        actionType,
        entityType: entityType ?? null,
        entityId: entityId ?? null,
        entityName: entityName ?? null,
        metadata: metadata ?? null,
      });
      res.json(event);
    } catch (error: any) {
      console.error("Activity event error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  // Admin: Get company activity events
  app.get("/api/admin/companies/:id/activity", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const { id } = req.params;
      const from = req.query.from ? new Date(req.query.from as string) : new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
      const to = req.query.to ? new Date(req.query.to as string) : new Date();
      const events = await storage.getActivityEventsByCompany(id, from, to);
      const users = await storage.getUsersByCompanyId(id);
      const userMap = new Map(users.map(u => [u.id, { name: u.name, email: u.email, surname: u.surname }]));
      
      const missingUserIds = new Set(
        events.filter(e => e.userId && !userMap.has(e.userId)).map(e => e.userId)
      );
      if (missingUserIds.size > 0) {
        const allUsers = await storage.getAllUsers();
        for (const u of allUsers) {
          if (missingUserIds.has(u.id)) {
            userMap.set(u.id, { name: u.name, email: u.email, surname: u.surname });
          }
        }
      }
      
      const enriched = events.map(e => ({
        ...e,
        userName: userMap.get(e.userId)?.name ?? "Unknown",
        userSurname: userMap.get(e.userId)?.surname ?? "",
        userEmail: userMap.get(e.userId)?.email ?? "",
      }));
      res.json(enriched);
    } catch (error: any) {
      console.error("Company activity error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  // Admin: Get company activity summary
  app.get("/api/admin/companies/:id/activity-summary", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const { id } = req.params;
      const from = req.query.from ? new Date(req.query.from as string) : new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
      const to = req.query.to ? new Date(req.query.to as string) : new Date();
      const events = await storage.getActivityEventsByCompany(id, from, to);
      const users = await storage.getUsersByCompanyId(id);
      const userMap = new Map(users.map(u => [u.id, { name: u.name, email: u.email, surname: u.surname }]));
      
      const missingUserIds = new Set(
        events.filter(e => e.userId && !userMap.has(e.userId)).map(e => e.userId)
      );
      if (missingUserIds.size > 0) {
        const allUsers = await storage.getAllUsers();
        for (const u of allUsers) {
          if (missingUserIds.has(u.id)) {
            userMap.set(u.id, { name: u.name, email: u.email, surname: u.surname });
          }
        }
      }

      const reportViewTypes = ["view_report", "view_client_report"];
      const reportDownloadTypes = ["download_report", "download_client_report"];
      const summary = {
        totalEvents: events.length,
        uniqueUsers: new Set(events.map(e => e.userId)).size,
        logins: events.filter(e => e.actionType === "login").length,
        reportViews: events.filter(e => reportViewTypes.includes(e.actionType)).length,
        reportDownloads: events.filter(e => reportDownloadTypes.includes(e.actionType)).length,
        trendsViews: events.filter(e => e.actionType === "view_trends").length,
        pastResearchViews: events.filter(e => e.actionType === "view_past_research").length,
        briefLaunches: events.filter(e => e.actionType === "launch_brief").length,
        dealsViews: events.filter(e => e.actionType === "view_deals").length,
        byUser: Array.from(new Set(events.map(e => e.userId))).map(userId => {
          const userEvents = events.filter(e => e.userId === userId);
          const u = userMap.get(userId);
          return {
            userId,
            userName: u?.name ?? "Unknown",
            userSurname: u?.surname ?? "",
            userEmail: u?.email ?? "",
            totalActions: userEvents.length,
            logins: userEvents.filter(e => e.actionType === "login").length,
            reportViews: userEvents.filter(e => reportViewTypes.includes(e.actionType)).length,
            reportDownloads: userEvents.filter(e => reportDownloadTypes.includes(e.actionType)).length,
            lastActive: userEvents[0]?.createdAt ?? null,
          };
        }),
        from: from.toISOString(),
        to: to.toISOString(),
      };
      res.json(summary);
    } catch (error: any) {
      console.error("Activity summary error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  // Admin: Get global activity summary (for daily email / dashboard)
  app.get("/api/admin/activity-summary", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const since = req.query.since ? new Date(req.query.since as string) : new Date(Date.now() - 24 * 60 * 60 * 1000);
      const events = await storage.getActivityEventsSince(since);
      const allUsers = await storage.getAllUsers();
      const allCompanies = await storage.getAllCompanies();
      const userMap = new Map(allUsers.map(u => [u.id, u]));
      const companyMap = new Map(allCompanies.map(c => [c.id, c.name]));

      const newUsers = allUsers.filter(u => u.createdAt && new Date(u.createdAt) >= since);

      const summary = {
        totalEvents: events.length,
        uniqueUsers: new Set(events.map(e => e.userId)).size,
        logins: events.filter(e => e.actionType === "login").length,
        reportViews: events.filter(e => ["view_report", "view_client_report"].includes(e.actionType)).length,
        reportDownloads: events.filter(e => ["download_report", "download_client_report"].includes(e.actionType)).length,
        briefLaunches: events.filter(e => e.actionType === "launch_brief").length,
        newUsers: newUsers.map(u => ({
          name: u.name,
          surname: u.surname ?? "",
          email: u.email,
          company: u.companyId ? companyMap.get(u.companyId) ?? "Unknown" : "No company",
        })),
        byCompany: Array.from(new Set(events.filter(e => e.companyId).map(e => e.companyId!))).map(cId => ({
          companyId: cId,
          companyName: companyMap.get(cId) ?? "Unknown",
          totalActions: events.filter(e => e.companyId === cId).length,
          uniqueUsers: new Set(events.filter(e => e.companyId === cId).map(e => e.userId)).size,
        })),
        recentEvents: events.slice(0, 50).map(e => ({
          ...e,
          userName: userMap.get(e.userId)?.name ?? "Unknown",
          userEmail: userMap.get(e.userId)?.email ?? "",
          companyName: e.companyId ? companyMap.get(e.companyId) ?? "" : "",
        })),
        since: since.toISOString(),
      };
      res.json(summary);
    } catch (error: any) {
      console.error("Global activity summary error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/admin/preferences", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const prefs = await storage.getAdminPreferences(req.user!.id);
      res.json(prefs || {
        dailyDigest: true,
        newOrderAlerts: true,
        newUserAlerts: true,
        lowCreditAlerts: true,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  const adminPreferencesSchema = z.object({
    dailyDigest: z.boolean().default(true),
    newOrderAlerts: z.boolean().default(true),
    newUserAlerts: z.boolean().default(true),
    lowCreditAlerts: z.boolean().default(true),
  });

  app.put("/api/admin/preferences", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const parsed = adminPreferencesSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Invalid preferences data", details: parsed.error.flatten() });
      }
      const prefs = await storage.upsertAdminPreferences(req.user!.id, parsed.data);
      res.json(prefs);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // ─── Trend insights endpoint — LLM-generated, per-company, cached 30 min ──
  const _trendInsightsCache = new Map<string, { generatedAt: Date; insights: unknown[] }>();
  const TREND_INSIGHTS_TTL = 30 * 60 * 1000;

  app.get("/api/member/trend-insights", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const sessionUser = req.user!;
      const companyId = sessionUser.companyId;
      if (!companyId) return res.json({ insights: [] });

      const cached = _trendInsightsCache.get(companyId);
      if (cached && Date.now() - cached.generatedAt.getTime() < TREND_INSIGHTS_TTL) {
        return res.json({ insights: cached.insights, generatedAt: cached.generatedAt.toISOString(), cached: true });
      }

      const [company, clientReports] = await Promise.all([
        storage.getCompany(companyId),
        storage.getClientReportsByCompanyId(companyId),
      ]);

      const industry = company?.industry || "General";
      const { searchPDFs } = await import("./pdf-library");
      type SR = Awaited<ReturnType<typeof searchPDFs>>[number];

      const relevantReports: SR[] = await searchPDFs(
        `${industry} consumer trends market insights innovation`,
        "trends",
        6,
        null
      ).catch(() => [] as SR[]);

      if (relevantReports.length === 0) {
        return res.json({ insights: [], generatedAt: new Date().toISOString() });
      }

      const reportContext = relevantReports.map((r: SR) =>
        `Report ID: ${r.entry.id}\nTitle: "${r.entry.title}" (${r.entry.series})\nExcerpt: ${r.excerpt?.slice(0, 600) || "(no excerpt available)"}`
      ).join("\n\n---\n\n");

      const clientContext = clientReports.slice(0, 3).map((cr: ClientReport) =>
        `Your study: "${cr.title}"${cr.industry ? ` (${cr.industry})` : ""}${cr.description ? ` — ${cr.description.slice(0, 120)}` : ""}`
      ).join("\n");

      const systemPrompt = `You are a strategic market insight analyst. Generate exactly 2-3 concise, actionable trend insights for a ${industry} company, each referencing one of the provided trend reports. Be specific and commercially useful. Return ONLY a valid JSON array.`;

      const userPrompt = `Company: ${company?.name || "Unknown"} | Industry: ${industry}
${clientContext ? `\nYour existing research context:\n${clientContext}\n` : ""}
Available trend reports:
${reportContext}

Generate 2-3 trend insights. Each insight must reference a specific report above. Return as a JSON array:
[
  {
    "headline": "Punchy insight headline (max 10 words)",
    "summary": "2-3 sentences: what the trend is, why it matters to this company right now",
    "keyPoints": ["specific action or implication 1", "specific action or implication 2", "specific action or implication 3"],
    "reportId": "exact report ID from above",
    "reportTitle": "exact report title from above",
    "reportSeries": "series name from above"
  }
]
Return ONLY the JSON array, no markdown, no explanation.`;

      const { default: OpenAI } = await import("openai");
      const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

      const completion = await openai.chat.completions.create({
        model: "gpt-4o-mini",
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        max_tokens: 1400,
        temperature: 0.65,
      });

      const raw = (completion.choices[0]?.message?.content || "[]").trim()
        .replace(/^```json?\s*/i, "").replace(/\s*```$/i, "");

      let insights: unknown[] = [];
      try { insights = JSON.parse(raw); if (!Array.isArray(insights)) insights = []; } catch { insights = []; }

      // Enrich with slug from PDF catalog so UI can link to the report
      const enriched = (insights as any[]).slice(0, 3).map((insight: any) => {
        const matched = relevantReports.find((r: SR) => r.entry.id === insight.reportId || r.entry.title === insight.reportTitle);
        return {
          ...insight,
          reportSlug: matched?.entry.id || insight.reportId || "",
          pdfAvailable: !!(matched?.entry as any)?.pdfPath,
        };
      });

      _trendInsightsCache.set(companyId, { generatedAt: new Date(), insights: enriched });
      res.json({ insights: enriched, generatedAt: new Date().toISOString() });
    } catch (error: any) {
      console.error("Trend insights error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  // ─── AI Query endpoint ───────────────────────────────────────────────────
  const aiQuerySchema = z.object({
    query:        z.string().min(1).max(3000),
    sources:      z.enum(["trends", "research", "studies", "client_reports", "combined"]).default("combined"),
    reportFilter: z.array(z.string()).optional(),
    skipTrends:   z.boolean().optional(),
    // dataManagerDocIds: optional explicit list of Data Manager document IDs to include as context.
    // Used by the Admin Data Manager test chat. Only honoured for authenticated admins.
    dataManagerDocIds: z.array(z.string()).optional(),
    // libraryReportIds / libraryStudyIds: explicit report/study IDs from the Insights Library and
    // studies table. Admin-only — used by the Data Manager test chat "Reports" and "Studies" tabs.
    libraryReportIds: z.array(z.string()).optional(),
    libraryStudyIds:  z.array(z.string()).optional(),
    // clientReportIds: explicit client-report IDs selected by the user — bypass count cap.
    clientReportIds:  z.array(z.string()).optional(),
    history: z.array(z.object({
      role:    z.enum(["user", "ai"]),
      content: z.string().max(12000),
    })).max(10).optional(),
    phase: z.enum(["explore", "test", "act", "dashboard"]).optional(),
    deepResearch: z.boolean().optional(),
    skipKnowledgeBase: z.boolean().optional(),
    // memberDocIds: optional list of member-uploaded document IDs to include as AI context.
    // Only honoured for the authenticated member who owns the company's documents.
    memberDocIds: z.array(z.string()).optional(),
  });

  app.post("/api/ai/query", optionalAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const parsed = aiQuerySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Invalid request", details: parsed.error.flatten() });
      }

      const { query, sources, reportFilter, skipTrends, dataManagerDocIds, libraryReportIds, libraryStudyIds, history, phase, deepResearch, skipKnowledgeBase, memberDocIds } = parsed.data;
      const companyId = req.user?.companyId;

      // Switch to Server-Sent Events immediately so the client can start rendering
      res.setHeader("Content-Type", "text/event-stream");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("Connection", "keep-alive");
      res.setHeader("X-Accel-Buffering", "no");
      res.flushHeaders();

      // Typed flush helper for compression-middleware compatibility
      type FlushableResponse = Response & { flush?: () => void };
      const sendEvent = (data: object) => {
        res.write(`data: ${JSON.stringify(data)}\n\n`);
        (res as FlushableResponse).flush?.();
      };

      const {
        buildSummary,
        extractKeyPointsFromProse,
        buildRecommendations,
        buildCitations,
        fetchAndSummarizeAsset,
        capAggregateExtractedText,
        DEFAULT_CONTEXT_LIMITS: DQL,
      } = await import("./ai-query-handler");

      // ── Phase 1 (parallel): gather studies + company/industry info + RA settings ──
      // RA settings are fetched early so ctxLimits is available to per-doc slice
      // callbacks defined in Phase 2 — avoiding hardcoded character caps.
      const [studiesRaw, company, companyRaSet, globalRaSet] = await Promise.all([
        (companyId && (sources === "research" || sources === "studies" || sources === "combined"))
          ? storage.getStudiesByCompanyId(companyId).catch((): Study[] => [])
          : Promise.resolve([] as Study[]),
        companyId
          ? storage.getCompany(companyId).catch(() => null)
          : Promise.resolve(null),
        companyId
          ? storage.getExactRaSettings(companyId).catch(() => null)
          : Promise.resolve(null),
        storage.getExactRaSettings(null).catch(() => null),
      ]);
      const raSet = companyRaSet ?? globalRaSet;

      // Compute context limits once — used in Phase 2 promise callbacks and LLM call.
      const ctxLimits = {
        maxAggregateChars:         raSet?.maxAggregateChars         ?? DQL.maxAggregateChars,
        maxClientReportsInContext: raSet?.maxClientReportsInContext  ?? DQL.maxClientReportsInContext,
        maxStudiesInContext:       raSet?.maxStudiesInContext        ?? DQL.maxStudiesInContext,
        maxTrendResultsInContext:  raSet?.maxTrendResultsInContext   ?? DQL.maxTrendResultsInContext,
        maxExtractedTextPerDoc:    raSet?.maxExtractedTextPerDoc     ?? DQL.maxExtractedTextPerDoc,
        maxCitationsPerSource:     raSet?.maxCitationsPerSource      ?? DQL.maxCitationsPerSource,
        maxTotalCitations:         raSet?.maxTotalCitations          ?? DQL.maxTotalCitations,
        maxChatHistoryExchanges:   raSet?.maxChatHistoryExchanges    ?? DQL.maxChatHistoryExchanges,
      };

      const studies: ResearchStudy[] = studiesRaw.map((s: Study) => ({
        title: s.title,
        status: s.status,
        type: s.studyType ?? undefined,
        description: s.description ?? undefined,
        // scores is a JSON column not yet reflected in the TS type; safe cast
        scores: (s as Study & { scores?: Record<string, number> }).scores,
      }));

      let allowedIndustries: string[] | null = null;
      try {
        const { resolveIndustryGroups } = await import("./pdf-library");
        allowedIndustries = resolveIndustryGroups(company?.industry ?? null);
      } catch { /* no restriction */ }

      // ── Phase 2 (parallel): PDF search AND client-data gathering ───────────
      // These two pipelines run concurrently. PDF search is the primary source
      // for "trends"/"combined" modes; client reports + CSV parsing is the slow
      // I/O path for "research"/"combined" modes. By running them in parallel
      // we can start emitting summary tokens as soon as PDFs are ready, while
      // client data finishes loading in the background.

      const { searchPDFs, PDF_CATALOG } = await import("./pdf-library");

      // When the caller has made explicit report selections, retrieve the entire
      // catalog so the subsequent title-filter can guarantee every selected entry
      // is included regardless of its semantic ranking position.
      // For non-explicit queries, honour the admin-configurable limit.
      const pdfSearchLimit = (reportFilter && reportFilter.length > 0)
        ? PDF_CATALOG.length
        : ctxLimits.maxTrendResultsInContext;

      const pdfSearchPromise: Promise<SearchResult[]> =
        (!skipTrends && (sources === "trends" || sources === "combined"))
          ? searchPDFs(query, "trends", pdfSearchLimit, allowedIndustries).catch((): SearchResult[] => [])
          : Promise.resolve([] as SearchResult[]);

      // Inject full extracted text of admin-uploaded library reports via the extract cache.
      // Only inject reports the current requester is permitted to access:
      //   - Authenticated members (companyId set): published + non-archived + any access level except companyOnly
      //   - Unauthenticated / public: published + non-archived + access level "public" only
      const libraryExtractPromise: Promise<CsvDataSummary[]> =
        (!skipTrends && (sources === "trends" || sources === "combined"))
          ? (async (): Promise<CsvDataSummary[]> => {
              try {
                const [allReports, allExtracts] = await Promise.all([
                  storage.getAllReports(),
                  storage.listReportExtracts(),
                ]);
                // Build set of IDs for reports this requester may see
                const authorizedIds = new Set(
                  allReports
                    .filter(r => {
                      if (r.status !== "published" || (r as any).isArchived) return false;
                      if (r.accessLevel === "companyOnly") {
                        const allowed: string[] = Array.isArray(r.clientCompanyIds) ? r.clientCompanyIds : [];
                        return !!(companyId && allowed.includes(companyId));
                      }
                      if (companyId) return true;
                      return r.accessLevel === "public";
                    })
                    .map(r => r.id)
                );
                return allExtracts
                  .filter(e => e.sourceType === "report" && e.status === "extracted" && e.extractedText && authorizedIds.has(e.sourceId))
                  .map(e => ({
                    filename: e.fileName,
                    reportTitle: e.fileName.replace(/\.[^.]+$/, "").replace(/[-_]/g, " "),
                    rowCount: 0,
                    columns: [] as string[],
                    numericStats: {},
                    categoricalStats: {},
                    extractedText: e.extractedText!,
                  } as CsvDataSummary));
              } catch {
                return [];
              }
            })()
          : Promise.resolve([] as CsvDataSummary[]);

      // Fetch AI-ready Data Manager documents as additional context.
      // Security: only inject for authenticated users (req.user set).
      // - If the caller provides explicit dataManagerDocIds:
      //   - Admin: fetch by ID with no company scoping (can test any doc)
      //   - Member: fetch by ID within company scope (same as Test Chat for members)
      // - No explicit IDs: load all company-scoped AI-ready docs (auto-context)
      const isAuthenticated = !!req.user;
      const isAdmin = isAdminUser(req.user?.email);
      const dataManagerDocsPromise: Promise<CsvDataSummary[]> =
        (isAuthenticated && !skipKnowledgeBase)
          ? (async (): Promise<CsvDataSummary[]> => {
              try {
                let docs: any[];
                if (dataManagerDocIds && dataManagerDocIds.length > 0) {
                  // Expand each selected doc with its linked companion docs
                  const linksMap = await storage.getDocumentLinksMap(dataManagerDocIds);
                  const expandedIds = Array.from(new Set([
                    ...dataManagerDocIds,
                    ...Object.values(linksMap).flat(),
                  ]));
                  if (isAdmin) {
                    // Admin: fetch by ID, no company scoping — can test any doc
                    docs = await storage.getDataManagerDocumentsByIds(expandedIds);
                  } else {
                    // Member: fetch by ID but restrict to company-scoped docs for security
                    const allDocs = await storage.listAiReadyDataManagerDocuments(companyId ?? undefined);
                    docs = allDocs.filter(d => expandedIds.includes(d.id));
                  }
                } else {
                  // No explicit selection: auto-inject all company-scoped AI-ready docs
                  docs = await storage.listAiReadyDataManagerDocuments(companyId ?? undefined);
                }
                const eligible = docs.filter((d: any) => d.extractedText && d.extractedText.length > 0);
                // Bulk-fetch pushed report slugs so pushed DM docs can link to the Insights Library
                const pushedIds = eligible.map((d: any) => d.pushedReportId).filter(Boolean) as string[];
                const slugMap = new Map<string, string>();
                if (pushedIds.length > 0) {
                  try {
                    const allReports = await storage.getAllReports();
                    for (const r of allReports) {
                      if (r.slug && pushedIds.includes(r.id)) slugMap.set(r.id, r.slug);
                    }
                  } catch { /* best-effort */ }
                }
                return eligible.map((d: any) => {
                  const displayName = d.friendlyName || d.originalName;
                  const slug = d.pushedReportId ? slugMap.get(d.pushedReportId) : undefined;
                  return {
                    filename: displayName,
                    reportTitle: displayName.replace(/\.[^.]+$/, ""),
                    rowCount: 0,
                    columns: [],
                    numericStats: {},
                    categoricalStats: {},
                    extractedText: d.extractedText!,
                    aiSummary: d.aiSummary ?? null,
                    sourceUrl: slug ? `/portal/insights/${slug}` : undefined,
                    dmDocId: d.id,
                    dmDocStatus: d.extractionStatus ?? undefined,
                  } as CsvDataSummary;
                });
              } catch {
                return [];
              }
            })()
          : Promise.resolve([] as CsvDataSummary[]);

      // Fetch explicit report/study records by ID for Data Manager test chat (admin only).
      // These are NOT data_manager_documents — they come from the reports and studies tables.
      const explicitLibraryContextPromise: Promise<CsvDataSummary[]> =
        (isAdmin && ((libraryReportIds && libraryReportIds.length > 0) || (libraryStudyIds && libraryStudyIds.length > 0)))
          ? (async (): Promise<CsvDataSummary[]> => {
              const results: CsvDataSummary[] = [];
              try {
                if (libraryReportIds && libraryReportIds.length > 0) {
                  const allReports = await storage.getAllReports();
                  const requested = allReports.filter(r => libraryReportIds!.includes(r.id));
                  // Safety gate: only include reports explicitly marked available
                  const selected = requested.filter(r => (r as any).dmAvailable === true);
                  const excluded = requested.filter(r => (r as any).dmAvailable !== true);
                  if (excluded.length > 0) {
                    sendEvent({ type: "warning", message: `${excluded.length} report(s) excluded from AI context (marked unavailable): ${excluded.map(r => r.title).join(", ")}` });
                  }
                  for (const r of selected) {
                    const text = [r.teaser, r.body].filter(Boolean).join("\n\n");
                    if (text) results.push({
                      filename: r.title,
                      reportTitle: r.title,
                      rowCount: 0, columns: [], numericStats: {}, categoricalStats: {},
                      extractedText: text,
                      aiSummary: (r as any).dmAiSummary ?? null,
                    } as CsvDataSummary);
                  }
                }
                if (libraryStudyIds && libraryStudyIds.length > 0) {
                  const allStudies = await storage.getAllStudies();
                  const requested = allStudies.filter(s => libraryStudyIds!.includes(s.id));
                  // Safety gate: only include studies explicitly marked available
                  const selected = requested.filter(s => (s as any).dmAvailable === true);
                  const excluded = requested.filter(s => (s as any).dmAvailable !== true);
                  if (excluded.length > 0) {
                    sendEvent({ type: "warning", message: `${excluded.length} study/studies excluded from AI context (marked unavailable): ${excluded.map(s => s.title).join(", ")}` });
                  }
                  for (const s of selected) {
                    const text = [`Study: ${s.title}`, s.description].filter(Boolean).join("\n\n");
                    if (text) results.push({
                      filename: s.title,
                      reportTitle: `${s.title} (${s.companyName})`,
                      rowCount: 0, columns: [], numericStats: {}, categoricalStats: {},
                      extractedText: text,
                      aiSummary: (s as any).dmAiSummary ?? null,
                    } as CsvDataSummary);
                  }
                }
              } catch { /* best-effort */ }
              return results;
            })()
          : Promise.resolve([] as CsvDataSummary[]);

      // Auto-inject industry-matched reports for members when company has an industry set.
      // Feature flag: off by default. Enable via env var DM_INDUSTRY_INJECT_ENABLED=true.
      const DM_INDUSTRY_INJECT_ENABLED = process.env.DM_INDUSTRY_INJECT_ENABLED === "true";
      const industryReportContextPromise: Promise<CsvDataSummary[]> =
        (DM_INDUSTRY_INJECT_ENABLED && isAuthenticated && !isAdmin && sources === "combined" && company?.industry)
          ? (async (): Promise<CsvDataSummary[]> => {
              try {
                const allReports = await storage.getAllReports();
                const companyIndustry = company!.industry!.toLowerCase();
                const matched = allReports
                  .filter(r =>
                    !r.isArchived &&
                    r.status === "published" &&
                    (r as any).dmAvailable === true &&
                    (r as any).dmAiIndustry &&
                    (r as any).dmAiIndustry.toLowerCase() === companyIndustry &&
                    ((r.teaser && r.teaser.length > 0) || (r.body && r.body.length > 0))
                  )
                  .sort((a, b) => {
                    const aDate = (a as any).dmAnalysedAt ? new Date((a as any).dmAnalysedAt).getTime() : 0;
                    const bDate = (b as any).dmAnalysedAt ? new Date((b as any).dmAnalysedAt).getTime() : 0;
                    return bDate - aDate;
                  })
                  .slice(0, 3);
                return matched.map(r => {
                  const text = [r.teaser, r.body].filter(Boolean).join("\n\n");
                  return {
                    filename: r.title,
                    reportTitle: r.title,
                    rowCount: 0,
                    columns: [],
                    numericStats: {},
                    categoricalStats: {},
                    extractedText: text.slice(0, ctxLimits.maxExtractedTextPerDoc),
                    aiSummary: (r as any).dmAiSummary ?? null,
                  } as CsvDataSummary;
                });
              } catch {
                return [];
              }
            })()
          : Promise.resolve([] as CsvDataSummary[]);

      // Fetch member-uploaded documents by explicit IDs, scoped to the authenticated user's company.
      // Only honoured when the requester is an authenticated member and the IDs belong to their company.
      const memberDocContextPromise: Promise<CsvDataSummary[]> =
        (isAuthenticated && !isAdmin && companyId && memberDocIds && memberDocIds.length > 0)
          ? (async (): Promise<CsvDataSummary[]> => {
              try {
                const companyDocs = await storage.getMemberDocumentsByCompanyId(companyId!);
                const aiReadyIds  = new Set(companyDocs.filter(d => d.isAiReady).map(d => d.id));
                const requested   = memberDocIds!.filter(id => aiReadyIds.has(id));
                const docs        = companyDocs.filter(d => requested.includes(d.id));
                return docs.map(d => ({
                  filename:         d.title || d.filename,
                  reportTitle:      d.title || d.filename,
                  rowCount:         0,
                  columns:          [],
                  numericStats:     {},
                  categoricalStats: {},
                  extractedText:    d.extractedText ?? d.aiSummary ?? "",
                  aiSummary:        d.aiSummary ?? null,
                } as CsvDataSummary));
              } catch {
                return [];
              }
            })()
          : Promise.resolve([] as CsvDataSummary[]);

      // Fetch company client reports so the ASK endpoint has the same structural
      // context as the RA thread handler.  When the caller provides explicit
      // clientReportIds, only those reports are included (bypass count cap);
      // otherwise all company reports are fetched and capped by ctxLimits.
      const clientReportContextPromise: Promise<ClientReportContext[]> =
        (companyId && (sources === "research" || sources === "client_reports" || sources === "combined"))
          ? (async (): Promise<ClientReportContext[]> => {
              try {
                const allReports = await storage.getClientReportsByCompanyId(companyId!);
                const clientReportIds = parsed.data.clientReportIds;
                const selected = (clientReportIds && clientReportIds.length > 0)
                  ? allReports.filter((r: ClientReport) => clientReportIds.includes(r.id))
                  : allReports;
                return selected.map((cr: ClientReport) => ({
                  title: cr.title,
                  description: cr.description ?? undefined,
                  studyType: cr.studyType ?? undefined,
                  industry: cr.industry ?? undefined,
                  verbatim1: cr.verbatim1 ?? undefined,
                  verbatim2: cr.verbatim2 ?? undefined,
                  topIdeaLabel: cr.topIdeaLabel ?? undefined,
                  topIdeaIdeaScore: cr.topIdeaIdeaScore ?? undefined,
                  topIdeaInterest: cr.topIdeaInterest ?? undefined,
                  pdfUrl: cr.pdfUrl ?? undefined,
                }));
              } catch {
                return [];
              }
            })()
          : Promise.resolve([] as ClientReportContext[]);

      // ── Phase 3: gather all data, then decide whether to use LLM ──────────
      // Authenticated company users get a real LLM response that reads their
      // actual report PDFs. Public/unauthenticated users get the fast template path.
      const [trendResults, libraryExtractContext, dataManagerContext, explicitLibraryContext, industryReportContext, memberDocContext, clientReportContextFromASK] = await Promise.all([
        pdfSearchPromise,
        libraryExtractPromise,
        dataManagerDocsPromise,
        explicitLibraryContextPromise,
        industryReportContextPromise,
        memberDocContextPromise,
        clientReportContextPromise,
      ]);
      const csvDataContext = capAggregateExtractedText([...libraryExtractContext, ...dataManagerContext, ...explicitLibraryContext, ...industryReportContext, ...memberDocContext], ctxLimits.maxAggregateChars);

      // Apply optional report title filter — only used when the user has selected
      // specific trend reports from the library selector in the UI.
      const filteredTrendResults = (reportFilter && reportFilter.length > 0)
        ? trendResults.filter(r => reportFilter.some(f =>
            (r.entry.title ?? "").toLowerCase().includes(f.toLowerCase()) ||
            f.toLowerCase().includes((r.entry.title ?? "").toLowerCase())
          ))
        : trendResults;

      const hasClientData = csvDataContext.length > 0;

      let finalSummary: string;
      let llmRecommendations: Array<string | { action: string; cta?: string; ctaType?: string }> = [];

      // ── Resolve provider config: company settings → global defaults ──────────
      const { checkProviderAccess } = await import("./ra-llm");
      // raSet and ctxLimits were computed in Phase 1 (above) so they are already available.
      // Compute providerConfig from the phase-1 values (companyRaSet / globalRaSet are the
      // same variables captured in Phase 1 — no second DB round-trip needed).
      const providerConfig = companyId ? {
        provider: (companyRaSet?.aiProvider || globalRaSet?.aiProvider || null) as any,
        model:    companyRaSet?.aiModel    || globalRaSet?.aiModel    || null,
        apiKey:   companyRaSet?.aiApiKey   || globalRaSet?.aiApiKey   || null,
        baseUrl:  companyRaSet?.aiBaseUrl  || globalRaSet?.aiBaseUrl  || null,
      } : undefined;

      const providerCheck = checkProviderAccess(providerConfig);
      if (!providerCheck.ok) {
        sendEvent({ type: "error", message: "Contact Innovatr for further access to this AI model." });
        sendEvent({ type: "done" });
        res.end();
        return;
      }

      if (companyId) {
        // ── LLM path: authenticated company users always use the provider ──
        // Even with no client data, the LLM gives onboarding/portal-action guidance
        const { streamRaResponse } = await import("./ra-llm");
        const { textStream } = await streamRaResponse({
          query,
          sources,
          companyId,
          companyName: company?.name,
          companyIndustry: company?.industry,
          studies,
          clientReportContext: clientReportContextFromASK,
          csvDataContext,
          trendResults: filteredTrendResults,
          conversationHistory: (history ?? []).map(m => ({ role: m.role === "ai" ? "assistant" : "user" as const, content: m.content })),
          phase: (phase === "dashboard" ? undefined : phase) as import("./ra-llm").PortalPhase | undefined,
          deepResearch,
          providerConfig,
          maxTokens: raSet?.maxTokens ?? null,
          contextLimits: ctxLimits,
          // When the user explicitly selected specific sources, bypass count caps so
          // all user-chosen items are always fully included in the LLM prompt.
          explicitTrendSelection:        !!(reportFilter && reportFilter.length > 0),
          explicitClientReportSelection: !!(parsed.data.clientReportIds && parsed.data.clientReportIds.length > 0),
          explicitStudySelection:        !!(parsed.data.libraryStudyIds && parsed.data.libraryStudyIds.length > 0),
        });

        // Flexible delimiter regex — handles LLM whitespace/newline variations
        const RA_DELIM_RE = /---\s*RECOMMENDATIONS\s*---/;
        const RA_DELIM_HOLD = 30; // hold back chars in case delimiter spans chunks
        let fullText = "";
        let streamedUpTo = 0;
        let delimiterFound = false;

        for await (const chunk of textStream) {
          fullText += chunk;
          if (!delimiterFound) {
            const match = RA_DELIM_RE.exec(fullText);
            if (match) {
              delimiterFound = true;
              const toEmit = fullText.slice(streamedUpTo, match.index);
              if (toEmit) sendEvent({ type: "token", text: toEmit });
              streamedUpTo = match.index;
            } else {
              const safeEnd = Math.max(streamedUpTo, fullText.length - RA_DELIM_HOLD);
              if (safeEnd > streamedUpTo) {
                sendEvent({ type: "token", text: fullText.slice(streamedUpTo, safeEnd) });
                streamedUpTo = safeEnd;
              }
            }
          }
        }
        if (!delimiterFound && streamedUpTo < fullText.length) {
          sendEvent({ type: "token", text: fullText.slice(streamedUpTo) });
        }

        const match = RA_DELIM_RE.exec(fullText);
        if (match) {
          finalSummary = fullText.slice(0, match.index).trimEnd();
          const recsRaw = fullText.slice(match.index + match[0].length).trim();
          try {
            const parsed = JSON.parse(recsRaw);
            if (Array.isArray(parsed)) {
              llmRecommendations = parsed
                .filter((r: unknown) => {
                  if (typeof r === "string") return r.trim().length > 0;
                  if (typeof r === "object" && r !== null && "action" in r) return true;
                  return false;
                })
                .slice(0, 4);
            }
          } catch { /* fall back to template recs */ }
        } else {
          finalSummary = fullText;
        }
      } else {
        // ── Template path: unauthenticated or no company data ───────────────
        const earlySummary = buildSummary(query, filteredTrendResults, studies, sources, [], []);
        for (const chunk of earlySummary.split(/(\s+)/)) {
          if (!chunk) continue;
          sendEvent({ type: "token", text: chunk });
          await new Promise(r => setImmediate(r));
        }
        finalSummary = buildSummary(query, filteredTrendResults, studies, sources, [], csvDataContext);
      }

      // Detect guardrail declines and log them for admin visibility
      const RA_DECLINE_PHRASE = "I can only answer from the information made available to me";
      if (companyId && req.user?.id && finalSummary.includes(RA_DECLINE_PHRASE)) {
        storage.createActivityEvent({
          userId: req.user.id,
          companyId,
          actionType: "askbar_declined",
          entityType: "query",
          entityName: query.slice(0, 200),
          metadata: { query: query.slice(0, 500) },
        }).catch(() => { /* best-effort */ });
      }

      const findings = extractKeyPointsFromProse(finalSummary);
      const templateRecs = buildRecommendations(query, filteredTrendResults, studies, [], csvDataContext);
      const recommendations = llmRecommendations.length > 0 ? llmRecommendations : templateRecs;
      const rawCitations = buildCitations(csvDataContext, [], filteredTrendResults, studies, ctxLimits);
      const citations = rawCitations.map((c: any) => ({
        label: c.title ?? c.label ?? "Source",
        type: c.series ?? c.type ?? "",
        url: c.url || undefined,
        excerpt: c.excerpt || undefined,
      }));
      const reportsAnalysed = trendResults.length + studies.length + csvDataContext.length;
      const sectionsReviewed = Math.max(trendResults.length * 12, trendResults.length * 8);

      // Emit which Data Manager documents were injected as context for this answer
      // Include a lightweight excerpt: the sentence most relevant to the AI response.
      function findBestExcerpt(docText: string, response: string, maxLen = 180): string {
        const sentences = docText.match(/[^.!?\n]+[.!?]+/g) ?? [];
        if (sentences.length === 0) {
          const s = docText.trim().slice(0, maxLen);
          return s.length < docText.trim().length ? s + "…" : s;
        }
        const stop = new Set(["that","this","with","from","have","been","were","will","they","their","there","when","what","which","where","then","than","these","those","about","into","some","more"]);
        const respWords = new Set(
          response.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(w => w.length > 3 && !stop.has(w))
        );
        let best = sentences[0].trim();
        let bestScore = 0;
        for (const s of sentences) {
          const score = s.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(w => respWords.has(w)).length;
          if (score > bestScore) { bestScore = score; best = s.trim(); }
        }
        return best.length > maxLen ? best.slice(0, maxLen).trimEnd() + "…" : best;
      }

      const dmSourcesList = dataManagerContext
        .filter(d => d.dmDocId)
        .map(d => ({
          id: d.dmDocId!,
          name: d.filename,
          status: d.dmDocStatus ?? "ai_ready",
          excerpt: d.extractedText ? findBestExcerpt(d.extractedText, finalSummary) : undefined,
        }));
      if (dmSourcesList.length > 0) {
        sendEvent({ type: "dm_sources", sources: dmSourcesList });
      }

      sendEvent({
        type: "meta",
        query,
        sources,
        summaryFinal: finalSummary,
        findings,
        citations,
        recommendations,
        reportsAnalysed,
        sectionsReviewed,
        deepResearch: deepResearch ?? false,
      });

      sendEvent({ type: "done" });
      res.end();

      // Increment query counter for authenticated users when creditMode is "queries"
      if (req.user) {
        const askTrackingId = companyId ?? req.user.id;
        const askCreditMode = (raSet as any)?.creditMode ?? "queries";
        if (askCreditMode === "queries") {
          storage.incrementRaQueries(askTrackingId).catch(e => console.error("Ask query increment failed:", e));
        }
      }
    } catch (error: any) {
      console.error("AI query error:", error);
      const statusCode: number = error?.status ?? error?.statusCode ?? 0;
      const isOpenAiError = statusCode === 429 || statusCode === 401 || statusCode === 403 || statusCode >= 500 || error?.code === "insufficient_quota";
      const friendlyMessage = statusCode === 429 || error?.code === "insufficient_quota"
        ? "The AI service is temporarily over its usage limit. Our team has been alerted and will resolve this shortly. Please try again in a few minutes."
        : statusCode === 401 || statusCode === 403
        ? "The AI service credentials need attention. Our team has been notified. Please try again shortly."
        : statusCode >= 500
        ? "The AI service is experiencing issues right now. Our team has been notified. Please try again in a moment."
        : isOpenAiError
        ? "The AI service returned an unexpected error. Our team has been alerted. Please try again shortly."
        : (error?.message ?? "Query processing failed");
      try {
        res.write(`data: ${JSON.stringify({ type: "error", message: friendlyMessage })}\n\n`);
      } catch { /* headers already sent */ }
      res.end();
      // Log to in-memory error store
      pushRaError({
        source: "ask_innovatr",
        companyId: (req as any).user?.companyId ?? null,
        userId: (req as any).user?.id ?? null,
        query: "",
        statusCode,
        rawMessage: error?.message ?? "Unknown error",
        provider: null,
        model: null,
      });
      if (isOpenAiError) {
        import("./emails/email-service").then(({ sendOpenAiErrorAlert }) => {
          sendOpenAiErrorAlert({
            statusCode,
            errorMessage: error?.message ?? "Unknown error",
            source: "ask_innovatr",
            timestamp: new Date().toISOString(),
          }).catch((e: any) => console.error("OpenAI error alert email failed:", e));
        }).catch(() => {});
      }
    }
  });

  // ── Research Assistant Routes ──────────────────────────
  // Persisted multi-turn AI chat scoped to the Act phase.

  // List threads for current user
  // ── RA member routes — scoped to the SESSION company (view-as aware) ─────
  // All member RA routes use req.user!.companyId so that threads created while
  // an admin is viewing-as a client company are stamped with the CLIENT's
  // companyId and appear in that client's thread list. Admins see the client's
  // threads while in view-as mode, and their own threads when not in view-as.

  app.get("/api/ai/ra/threads", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.user!.id;
      // companyId always comes from the auth middleware (handles view-as correctly).
      const companyId = req.user!.companyId ?? null;
      const threads = await storage.getRaThreadsForMember(userId, companyId);
      res.json(threads);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Create a new thread
  app.post("/api/ai/ra/threads", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.user!.id;
      const companyId = req.user!.companyId ?? null;

      // Block thread creation when RA is disabled for this company
      const raSet = await storage.getRaSettings(companyId);
      if (raSet && raSet.isEnabled === false) {
        return res.status(403).json({ error: "Research Assistant is disabled for your account", code: "RA_DISABLED" });
      }

      const { sources, title } = req.body;
      const thread = await storage.createRaThread({
        userId,
        companyId,
        sources: sources ?? "combined",
        title: title ?? null,
      });
      res.json(thread);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Get messages for a thread
  app.get("/api/ai/ra/threads/:threadId/messages", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.user!.id;
      const companyId = req.user!.companyId ?? null;
      const { threadId } = req.params;
      const thread = await storage.getRaThread(threadId);
      const allowed = thread && (companyId !== null ? thread.companyId === companyId : thread.userId === userId && thread.companyId === null);
      if (!allowed) return res.status(404).json({ error: "Not found" });
      const messages = await storage.getRaMessagesByThread(threadId);
      res.json(messages);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Delete a thread
  app.delete("/api/ai/ra/threads/:threadId", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.user!.id;
      const companyId = req.user!.companyId ?? null;
      const { threadId } = req.params;
      const thread = await storage.getRaThread(threadId);
      const allowed = thread && (companyId !== null ? thread.companyId === companyId : thread.userId === userId && thread.companyId === null);
      if (!allowed) return res.status(404).json({ error: "Not found" });
      await storage.deleteRaThread(threadId);
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // ── Ask Innovatr Bar — DB-backed conversation history ──
  // List all company-scoped Ask threads (100 most recent, includes userName)
  app.get("/api/member/ask/threads/all", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const companyId = req.user!.companyId ?? null;
      let threads: any[];
      if (!companyId) {
        const userId = req.user!.id;
        const all = await storage.getRaThreadsForMember(userId, null);
        threads = all.filter(t => t.sources.startsWith("ask_")).slice(0, 100);
      } else {
        const all = await storage.getRaThreadsForCompany(companyId);
        threads = all.filter(t => t.sources.startsWith("ask_"));
      }

      // Compute hasDeepResearch: check if any assistant message in the thread has deepResearch in meta
      if (threads.length > 0) {
        try {
          const { sql } = await import("drizzle-orm");
          const threadIds = threads.map(t => t.id);
          const rows = await db.execute(
            sql`SELECT DISTINCT thread_id FROM ra_messages
                WHERE thread_id = ANY(${threadIds}::text[])
                  AND role = 'assistant'
                  AND meta::jsonb->>'deepResearch' = 'true'`
          );
          const deepSet = new Set<string>((rows.rows ?? rows as any[]).map((r: any) => r.thread_id));
          threads = threads.map(t => ({ ...t, hasDeepResearch: deepSet.has(t.id) }));
        } catch {
          // If the check fails (e.g. meta not JSONB), return threads without the flag
        }
      }

      res.json(threads);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // List threads for the current user/company filtered by phase
  app.get("/api/member/ask/threads", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.user!.id;
      const companyId = req.user!.companyId ?? null;
      const phase = typeof req.query.phase === "string" ? req.query.phase : null;
      const allThreads = await storage.getRaThreadsForMember(userId, companyId);
      const prefix = phase ? `ask_${phase}` : null;
      const filtered = allThreads.filter(t =>
        prefix ? t.sources === prefix : t.sources.startsWith("ask_")
      );
      res.json(filtered.slice(0, 30));
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Create a new Ask thread
  app.post("/api/member/ask/threads", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.user!.id;
      const companyId = req.user!.companyId ?? null;
      const { phase, title } = req.body;
      const sources = phase ? `ask_${phase}` : "ask_combined";
      const thread = await storage.createRaThread({ userId, companyId, sources, title: title ?? null });
      res.json(thread);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Fetch messages for an Ask thread
  app.get("/api/member/ask/threads/:threadId/messages", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.user!.id;
      const companyId = req.user!.companyId ?? null;
      const { threadId } = req.params;
      const thread = await storage.getRaThread(threadId);
      const allowed = thread && (companyId !== null
        ? thread.companyId === companyId
        : thread.userId === userId && thread.companyId === null);
      if (!allowed) return res.status(404).json({ error: "Not found" });
      const msgs = await storage.getRaMessagesByThread(threadId);
      res.json(msgs);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Archive an Ask thread (soft-delete — any company member can archive; stored for admin review)
  app.patch("/api/member/ask/threads/:threadId/archive", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const sessionUser = req.user!;
      const companyId = sessionUser.companyId ?? null;
      const { threadId } = req.params;
      const thread = await storage.getRaThread(threadId);
      if (!thread) return res.status(404).json({ error: "Not found" });
      const sameScope = companyId !== null
        ? thread.companyId === companyId
        : thread.userId === sessionUser.id && thread.companyId === null;
      if (!sameScope) return res.status(404).json({ error: "Not found" });
      await storage.archiveRaThread(threadId);
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Admin-only: list archived threads for a company
  // requireAdmin: only platform admins can view archived Ask threads.
  // To view a specific company's archived threads, switch the admin's active company
  // first via POST /api/admin/session-company, then call this endpoint.
  // The ?companyId query param was removed to prevent IDOR — company scope is always
  // derived from the session's effective company.
  app.get("/api/member/ask/threads/archived", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const companyId = req.user!.companyId ?? null;
      if (!companyId) return res.json([]);
      const threads = await storage.getArchivedRaThreadsForCompany(companyId);
      res.json(threads.filter(t => t.sources.startsWith("ask_")));
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Delete an Ask thread (admin can delete any company thread; member can only delete their own)
  app.delete("/api/member/ask/threads/:threadId", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const sessionUser = req.user!;
      const userId    = sessionUser.id;
      const companyId = sessionUser.companyId ?? null;
      const adminUser = isAdminUser(sessionUser.email) || sessionUser.role === "ADMIN";
      const { threadId } = req.params;
      const thread = await storage.getRaThread(threadId);
      if (!thread) return res.status(404).json({ error: "Not found" });
      // Must belong to same company (or same user if no company)
      const sameScope = companyId !== null
        ? thread.companyId === companyId
        : thread.userId === userId && thread.companyId === null;
      if (!sameScope) return res.status(404).json({ error: "Not found" });
      // Within scope: admin can delete any thread, member can only delete their own
      if (!adminUser && thread.userId !== userId) {
        return res.status(403).json({ error: "You can only delete your own conversations" });
      }
      await storage.deleteRaThread(threadId);
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Add messages to an Ask thread (batch — saves user+AI pair at once)
  app.post("/api/member/ask/threads/:threadId/messages", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.user!.id;
      const companyId = req.user!.companyId ?? null;
      const { threadId } = req.params;
      const thread = await storage.getRaThread(threadId);
      const allowed = thread && (companyId !== null
        ? thread.companyId === companyId
        : thread.userId === userId && thread.companyId === null);
      if (!allowed) return res.status(404).json({ error: "Not found" });
      const { messages } = req.body as { messages: { role: string; content: string; meta?: string | null }[] };
      if (!Array.isArray(messages)) return res.status(400).json({ error: "messages array required" });
      for (const msg of messages) {
        if (msg.role && msg.content) {
          await storage.createRaMessage({ threadId, role: msg.role, content: msg.content, meta: msg.meta ?? null, tokenCount: 0 });
        }
      }
      // Populate preview from first AI message if not already set
      if (!thread.preview) {
        const aiMsg = messages.find(m => m.role === "ai" && m.content);
        if (aiMsg) {
          const stripped = aiMsg.content.replace(/[#*_`>~\-]+/g, " ").replace(/\s+/g, " ").trim();
          await storage.updateRaThread(threadId, { preview: stripped.slice(0, 200) });
        }
      }
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // ── Research Assistant member status ──────────────────
  // ── Member: AI-ready trend Data Manager docs (for Ask Innovatr context selection) ──
  app.get("/api/member/data-manager/docs", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const companyId = req.user!.companyId ?? undefined;
      const docs = await storage.listAiReadyDataManagerDocuments(companyId);
      // Return safe fields only — no extracted text (too large)
      const safe = docs.map(d => ({
        id: d.id,
        originalName: d.originalName,
        friendlyName: (d as any).friendlyName ?? null,
        docType: d.docType,
        reportCategory: d.reportCategory ?? null,
        fileType: d.fileType,
        aiSummary: d.aiSummary,
        aiTags: d.aiTags,
        aiIndustry: d.aiIndustry,
        characterCount: d.characterCount,
      }));
      res.json(safe);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/member/data-manager/links", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const companyId = req.user!.companyId ?? undefined;
      const docs = await storage.listAiReadyDataManagerDocuments(companyId);
      const docIds = docs.map(d => d.id);
      const linksMap = await storage.getDocumentLinksMap(docIds);
      // Only expose links between docs the user can see
      const visibleIds = new Set(docIds);
      const safeMap: Record<string, string[]> = {};
      for (const [srcId, targets] of Object.entries(linksMap)) {
        const visibleTargets = targets.filter(t => visibleIds.has(t));
        if (visibleTargets.length > 0) safeMap[srcId] = visibleTargets;
      }
      res.json(safeMap);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/member/ra/status", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      // Use per-user tracking: company users tracked by companyId, non-company users by userId.
      const userId = req.user!.id;
      const companyId = req.user!.companyId ?? null;
      const trackingId = companyId ?? userId;
      const settings = await storage.getRaSettings(trackingId);
      // getRaSettings falls back to the global row when no specific row exists; detect that.
      const hasOwnSettings = settings?.companyId === trackingId;

      // Always fetch global to read editable tier limits (nonMemberQueryLimit, memberQueryLimit)
      const globalRow = hasOwnSettings ? await storage.getExactRaSettings(null) : settings;

      const tier = (req.user as any)?.membershipTier ?? "FREE";
      const isEnabled = settings?.isEnabled ?? true;
      const tokensUsed = hasOwnSettings ? (settings?.tokensUsed ?? 0) : 0;
      const monthlyTokenBudget = settings?.monthlyTokenBudget ?? 100000;
      const pctUsed = monthlyTokenBudget > 0 ? Math.round((tokensUsed / monthlyTokenBudget) * 100) : 0;
      // Estimate spend from the tokensUsed counter (covers both AskBar and multi-turn RA).
      // Uses a blended GPT-4o-mini rate: midpoint of $0.15/1M input + $0.60/1M output
      // ≈ $0.000000375 per token. Accurate enough for a budget indicator.
      const estimatedSpendUsd = tokensUsed * 0.000000375;
      const creditMode   = (settings as any)?.creditMode ?? "queries";
      // For users without their own settings row, queriesUsed is 0 (no queries yet)
      const queriesUsed  = hasOwnSettings ? ((settings as any)?.queriesUsed ?? 0) : 0;
      // Resolve query budget:
      // 1. If the company has its own row with a stored budget, use it directly (admin-set value wins).
      // 2. Otherwise fall back to tier-based limits from the global row.
      // This prevents the ASK bar from showing the tier default (e.g. 20) instead of the
      // admin-configured value (e.g. 100) when queryBudgetOverridden was not explicitly set to true.
      const storedBudget = hasOwnSettings ? ((settings as any)?.monthlyQueryBudget ?? null) : null;
      const monthlyQueryBudget = storedBudget !== null
        ? storedBudget
        : resolveTierQueryLimit(tier, globalRow, companyId !== null ? {} : null);
      const queriesRemaining   = Math.max(0, monthlyQueryBudget - queriesUsed);
      const queryPctUsed = monthlyQueryBudget > 0
        ? Math.min(100, Math.round((queriesUsed / monthlyQueryBudget) * 100))
        : 0;
      const raTier = (settings as any)?.raTier ?? null;
      const enableMyDocs   = (settings as any)?.enableMyDocs   ?? true;
      const showSpend      = (settings as any)?.showSpend      ?? true;
      const showTokensLeft = (settings as any)?.showTokensLeft ?? true;
      const showQueriesLeft= (settings as any)?.showQueriesLeft?? true;
      res.json({
        isEnabled,
        tokensUsed,
        monthlyTokenBudget,
        pctUsed,
        budgetResetAt: hasOwnSettings ? (settings?.budgetResetAt ?? null) : null,
        estimatedSpendUsd,
        creditMode,
        queriesUsed,
        monthlyQueryBudget,
        queriesRemaining,
        queryPctUsed,
        raTier,
        enableMyDocs,
        showSpend,
        showTokensLeft,
        showQueriesLeft,
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // ── Research Assistant public catalogue ─────────────────
  // Returns the full provider→model list so clients don't need to duplicate it
  app.get("/api/ra/models", async (_req, res) => {
    res.json(PROVIDER_MODELS);
  });

  // ── RA helper: resolve per-tier query limit ───────────────────────────────
  // Priority: explicit company override (queryBudgetOverridden) → tier-based from global row → hardcoded fallback
  function resolveTierQueryLimit(
    tier: string,
    globalRow: { nonMemberQueryLimit?: number | null; memberQueryLimit?: number | null } | null | undefined,
    companyRow: { queryBudgetOverridden?: boolean | null; monthlyQueryBudget?: number | null } | null | undefined,
  ): number {
    // Explicit override wins
    if (companyRow && (companyRow as any).queryBudgetOverridden === true) {
      return (companyRow as any).monthlyQueryBudget ?? 25;
    }
    // Tier-based limits
    const TIER_HARD: Record<string, number> = { STARTER: 100, GROWTH: 300, SCALE: 800, CUSTOM: 800, ADMIN: 99999 };
    if (TIER_HARD[tier] !== undefined) return TIER_HARD[tier];
    // FREE tier — read from editable global limits
    // Companies on FREE use memberQueryLimit; solo users (no company) use nonMemberQueryLimit.
    // We distinguish by whether companyRow is a non-null object (company user) or null (solo user).
    if (companyRow !== null && companyRow !== undefined) {
      return (globalRow as any)?.memberQueryLimit ?? 25;
    }
    return (globalRow as any)?.nonMemberQueryLimit ?? 25;
  }

  // ── Research Assistant admin routes ────────────────────
  // List all company settings
  app.get("/api/admin/ra/settings", requireAdmin, async (_req, res) => {
    try {
      const all = await storage.getAllRaSettings();
      // Never expose raw API keys to the client; return hasApiKey boolean instead
      const safe = all.map(({ aiApiKey, ...rest }) => ({ ...rest, hasApiKey: !!aiApiKey }));
      res.json(safe);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Get or upsert settings for a specific company
  app.get("/api/admin/ra/settings/:companyId", requireAdmin, async (req, res) => {
    try {
      const { companyId } = req.params;
      const settings = await storage.getRaSettings(companyId === "_global" ? null : companyId);
      if (!settings) {
        return res.json({ isEnabled: true, monthlyTokenBudget: 100000, tokensUsed: 0, pctUsed: 0, hasApiKey: false });
      }
      // Never expose the actual API key to the client — return a boolean presence flag only
      const { aiApiKey, ...safeSettings } = settings;
      return res.json({ ...safeSettings, hasApiKey: !!aiApiKey });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.put("/api/admin/ra/settings/:companyId", requireAdmin, async (req, res) => {
    try {
      const rawId = req.params.companyId;
      const companyId = rawId === "_global" ? null : rawId;
      const { isEnabled, monthlyTokenBudget, systemPromptOverride, raTier,
              aiProvider, aiModel, aiApiKey, aiBaseUrl, maxTokens, removeApiKey,
              creditMode, monthlyQueryBudget, queryBudgetOverridden,
              enableMyDocs, showSpend, showTokensLeft, showQueriesLeft,
              nonMemberQueryLimit, memberQueryLimit,
              maxAggregateChars, maxClientReportsInContext, maxStudiesInContext,
              maxTrendResultsInContext, maxExtractedTextPerDoc, maxCitationsPerSource,
              maxTotalCitations, maxChatHistoryExchanges } = req.body;

      // Auto-clear stored key when provider is changing and no new key is supplied —
      // a key for provider A will 401 if used against provider B's endpoint
      let resolvedApiKeyPatch: { aiApiKey?: string | null } = {};
      if (removeApiKey === true) {
        resolvedApiKeyPatch = { aiApiKey: null };
      } else if (aiApiKey) {
        resolvedApiKeyPatch = { aiApiKey };
      } else if (aiProvider !== undefined) {
        // Provider is being updated — check whether it's actually changing
        const current = await storage.getRaSettings(companyId);
        if (current?.aiApiKey && current.aiProvider !== (aiProvider || null)) {
          resolvedApiKeyPatch = { aiApiKey: null };
        }
      }

      const updated = await storage.upsertRaSettings(companyId, {
        ...(isEnabled !== undefined ? { isEnabled: Boolean(isEnabled) } : {}),
        ...(monthlyTokenBudget !== undefined ? { monthlyTokenBudget: Number(monthlyTokenBudget) } : {}),
        ...(systemPromptOverride !== undefined ? { systemPromptOverride: systemPromptOverride || null } : {}),
        ...(raTier !== undefined ? { raTier: raTier || null } : {}),
        ...(aiProvider !== undefined ? { aiProvider: aiProvider || null } : {}),
        ...(aiModel !== undefined ? { aiModel: aiModel || null } : {}),
        ...resolvedApiKeyPatch,
        ...(aiBaseUrl !== undefined ? { aiBaseUrl: aiBaseUrl || null } : {}),
        ...(maxTokens !== undefined ? { maxTokens: Number(maxTokens) } : {}),
        ...(creditMode !== undefined ? { creditMode: creditMode || "queries" } : {}),
        ...(monthlyQueryBudget !== undefined ? { monthlyQueryBudget: Number(monthlyQueryBudget) } : {}),
        ...(queryBudgetOverridden !== undefined ? { queryBudgetOverridden: Boolean(queryBudgetOverridden) } : {}),
        ...(enableMyDocs !== undefined ? { enableMyDocs: Boolean(enableMyDocs) } : {}),
        ...(showSpend !== undefined ? { showSpend: Boolean(showSpend) } : {}),
        ...(showTokensLeft !== undefined ? { showTokensLeft: Boolean(showTokensLeft) } : {}),
        ...(showQueriesLeft !== undefined ? { showQueriesLeft: Boolean(showQueriesLeft) } : {}),
        ...(nonMemberQueryLimit !== undefined ? { nonMemberQueryLimit: Number(nonMemberQueryLimit) } : {}),
        ...(memberQueryLimit !== undefined ? { memberQueryLimit: Number(memberQueryLimit) } : {}),
        ...(maxAggregateChars !== undefined ? { maxAggregateChars: Number(maxAggregateChars) } : {}),
        ...(maxClientReportsInContext !== undefined ? { maxClientReportsInContext: Number(maxClientReportsInContext) } : {}),
        ...(maxStudiesInContext !== undefined ? { maxStudiesInContext: Number(maxStudiesInContext) } : {}),
        ...(maxTrendResultsInContext !== undefined ? { maxTrendResultsInContext: Number(maxTrendResultsInContext) } : {}),
        ...(maxExtractedTextPerDoc !== undefined ? { maxExtractedTextPerDoc: Number(maxExtractedTextPerDoc) } : {}),
        ...(maxCitationsPerSource !== undefined ? { maxCitationsPerSource: Number(maxCitationsPerSource) } : {}),
        ...(maxTotalCitations !== undefined ? { maxTotalCitations: Number(maxTotalCitations) } : {}),
        ...(maxChatHistoryExchanges !== undefined ? { maxChatHistoryExchanges: Number(maxChatHistoryExchanges) } : {}),
      });

      // When saving global defaults, cascade platform-level fields to all existing company rows.
      // This ensures that changes to provider, model, UI toggles, etc. apply to everyone immediately.
      if (companyId === null) {
        const cascadeData: Record<string, unknown> = {};
        if (isEnabled !== undefined) cascadeData.isEnabled = Boolean(isEnabled);
        if (aiProvider !== undefined) cascadeData.aiProvider = aiProvider || null;
        if (aiModel !== undefined) cascadeData.aiModel = aiModel || null;
        if (resolvedApiKeyPatch.aiApiKey !== undefined) cascadeData.aiApiKey = resolvedApiKeyPatch.aiApiKey;
        if (aiBaseUrl !== undefined) cascadeData.aiBaseUrl = aiBaseUrl || null;
        if (maxTokens !== undefined) cascadeData.maxTokens = Number(maxTokens);
        if (creditMode !== undefined) cascadeData.creditMode = creditMode || "queries";
        if (enableMyDocs !== undefined) cascadeData.enableMyDocs = Boolean(enableMyDocs);
        if (showSpend !== undefined) cascadeData.showSpend = Boolean(showSpend);
        if (showTokensLeft !== undefined) cascadeData.showTokensLeft = Boolean(showTokensLeft);
        if (showQueriesLeft !== undefined) cascadeData.showQueriesLeft = Boolean(showQueriesLeft);
        if (systemPromptOverride !== undefined) cascadeData.systemPromptOverride = systemPromptOverride || null;
        // Context limits — cascaded to all companies when global settings are saved
        const body = req.body as Record<string, unknown>;
        if (body.maxAggregateChars !== undefined)         cascadeData.maxAggregateChars         = Number(body.maxAggregateChars);
        if (body.maxClientReportsInContext !== undefined) cascadeData.maxClientReportsInContext  = Number(body.maxClientReportsInContext);
        if (body.maxStudiesInContext !== undefined)       cascadeData.maxStudiesInContext        = Number(body.maxStudiesInContext);
        if (body.maxTrendResultsInContext !== undefined)  cascadeData.maxTrendResultsInContext   = Number(body.maxTrendResultsInContext);
        if (body.maxExtractedTextPerDoc !== undefined)    cascadeData.maxExtractedTextPerDoc     = Number(body.maxExtractedTextPerDoc);
        if (body.maxCitationsPerSource !== undefined)     cascadeData.maxCitationsPerSource      = Number(body.maxCitationsPerSource);
        if (body.maxTotalCitations !== undefined)         cascadeData.maxTotalCitations          = Number(body.maxTotalCitations);
        if (body.maxChatHistoryExchanges !== undefined)   cascadeData.maxChatHistoryExchanges    = Number(body.maxChatHistoryExchanges);
        if (Object.keys(cascadeData).length > 0) {
          await storage.cascadeGlobalToCompanies(cascadeData as any);
        }
      }

      const { aiApiKey: _stripped, ...safeUpdated } = updated;
      res.json({ ...safeUpdated, hasApiKey: !!(updated as any).aiApiKey });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Reset token counter for a company
  app.post("/api/admin/ra/reset-tokens/:companyId", requireAdmin, async (req, res) => {
    try {
      const rawId = req.params.companyId;
      const companyId = rawId === "_global" ? null : rawId;
      const updated = await storage.upsertRaSettings(companyId, { tokensUsed: 0 });
      res.json(updated);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Prompt template defaults
  const DEFAULT_PROMPT_TEMPLATES: Record<string, string> = {
    default: "You are the Innovatr Research Assistant — a sharp, commercially-minded intelligence partner for brand teams.",
    no_reports: "Your company doesn't have study data yet. I'm drawing on Innovatr's broader market intelligence to answer your question.",
    few_reports: "Based on your early-stage research portfolio, the analysis below combines your study results with broader Innovatr market signals.",
    good_data: "With multiple studies in your portfolio, the analysis draws on a rich evidence base — your company-specific data and broader Innovatr market intelligence.",
  };

  // List all prompt templates (with defaults merged)
  app.get("/api/admin/ra/prompts", requireAdmin, async (_req, res) => {
    try {
      const templates = await storage.getAllRaPromptTemplates();
      const byKey: Record<string, string> = { ...DEFAULT_PROMPT_TEMPLATES };
      templates.forEach(t => { byKey[t.key] = t.body; });
      const result = Object.entries(byKey).map(([key, body]) => ({ key, body }));
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // In-memory ASK error log
  app.get("/api/admin/ra/errors", requireAdmin, (_req, res) => {
    res.json(raErrorLog);
  });

  // Notification log (last 20 budget alerts sent)
  app.get("/api/admin/ra/notification-log", requireAdmin, async (_req, res) => {
    try {
      const log = await storage.getRaNotificationLog(20);
      res.json(log);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // RA message stats for a company
  app.get("/api/admin/ra/stats/:companyId", requireAdmin, async (req, res) => {
    try {
      const { companyId } = req.params;
      const stats = await storage.getRaMessageStatsByCompanyId(companyId);
      res.json(stats);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Admin: list threads for a company (newest first, max 100)
  app.get("/api/admin/ra/companies/:companyId/threads", requireAdmin, async (req, res) => {
    try {
      const { companyId } = req.params;
      const threads = await storage.getRaThreadsByCompany(companyId);
      res.json(threads);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Admin: list archived threads for a company
  app.get("/api/admin/ra/companies/:companyId/threads/archived", requireAdmin, async (req, res) => {
    try {
      const { companyId } = req.params;
      const threads = await storage.getArchivedRaThreadsForCompany(companyId);
      res.json(threads);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Admin: archive (soft-delete) a single thread
  app.patch("/api/admin/ra/threads/:threadId/archive", requireAdmin, async (req, res) => {
    try {
      const { threadId } = req.params;
      const thread = await storage.getRaThread(threadId);
      if (!thread) return res.status(404).json({ error: "Not found" });
      await storage.archiveRaThread(threadId);
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Admin: list declined guardrail events for a company
  app.get("/api/admin/ra/companies/:companyId/declined", requireAdmin, async (req, res) => {
    try {
      const { companyId } = req.params;
      const events = await storage.getDeclinedRaEventsByCompany(companyId);
      res.json(events);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Admin: archive all active threads for a company (clear all)
  app.patch("/api/admin/ra/companies/:companyId/threads/archive-all", requireAdmin, async (req, res) => {
    try {
      const { companyId } = req.params;
      await storage.archiveAllRaThreadsForCompany(companyId);
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Admin: get messages for any thread (no company scoping needed — admin access)
  app.get("/api/admin/ra/threads/:threadId/messages", requireAdmin, async (req, res) => {
    try {
      const { threadId } = req.params;
      const thread = await storage.getRaThread(threadId);
      if (!thread) return res.status(404).json({ error: "Thread not found" });
      const messages = await storage.getRaMessagesByThread(threadId);
      res.json(messages);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Get prompt template by key (with default fallback)
  app.get("/api/admin/ra/prompts/:key", requireAdmin, async (req, res) => {
    try {
      const { key } = req.params;
      const template = await storage.getRaPromptTemplate(key);
      res.json({ key, body: template?.body ?? DEFAULT_PROMPT_TEMPLATES[key] ?? "" });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.put("/api/admin/ra/prompts/:key", requireAdmin, async (req, res) => {
    try {
      const { key } = req.params;
      const { body } = req.body;
      if (typeof body !== "string") return res.status(400).json({ error: "body is required" });
      const updated = await storage.upsertRaPromptTemplate(key, body);
      res.json(updated);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Per-company deep analytics: per-user and per-thread token breakdown
  app.get("/api/admin/ra/analytics/:companyId", requireAdmin, async (req, res) => {
    try {
      const { companyId } = req.params;
      const data = await storage.getCompanyRaAnalytics(companyId);
      res.json(data);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Stream a reply — saves user + assistant messages to DB, streams tokens via SSE
  app.post("/api/ai/ra/threads/:threadId/chat", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.user!.id;
      // activeCompanyId — session company, respects view-as mode.
      // Used for thread ownership check, data fetching, budget tracking, and
      // token tracking. Threads are stamped with the active company so admins
      // working in view-as mode create threads that belong to the client.
      const activeCompanyId = req.user!.companyId ?? undefined;
      const activeCompanyIdOrNull = activeCompanyId ?? null;
      const { threadId } = req.params;
      const { message, sources: sourcesParam, systemPromptHint, deepResearch: deepResearchParam, includeMemberDocs: includeMemberDocsParam } = req.body;
      const deepResearch: boolean = deepResearchParam === true;
      const includeMemberDocs: boolean = includeMemberDocsParam !== false; // default true

      if (!message || typeof message !== "string") {
        return res.status(400).json({ error: "message is required" });
      }

      const thread = await storage.getRaThread(threadId);
      const allowed = thread && (activeCompanyIdOrNull !== null ? thread.companyId === activeCompanyIdOrNull : thread.userId === userId && thread.companyId === null);
      if (!allowed) return res.status(404).json({ error: "Not found" });

      // ── Validate OPENAI_API_KEY before committing to SSE ──
      if (!process.env.OPENAI_API_KEY) {
        return res.status(500).json({
          error: "Research Assistant is not configured. Please contact your administrator.",
          code: "RA_NOT_CONFIGURED",
        });
      }

      // ── Check RA enabled + budget before switching to SSE ──
      // Per-user tracking: company users tracked by companyId, solo users by userId.
      const trackingId = activeCompanyId ?? userId;
      let raSet = await storage.getRaSettings(trackingId);
      // getRaSettings falls back to the global row when no specific row exists; detect that.
      const hasOwnRaSettings = raSet?.companyId === trackingId;

      if (hasOwnRaSettings && raSet && !raSet.isEnabled) {
        return res.status(403).json({ error: "Research Assistant is disabled for your account", code: "RA_DISABLED" });
      }

      // Auto-create per-user/per-company row with membership-tier defaults on first use
      if (!hasOwnRaSettings) {
        const tier = (req.user as any).membershipTier ?? "FREE";
        const globalRow = hasOwnRaSettings ? null : raSet; // reuse already-fetched global fallback
        const nextReset = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 1);
        // Determine if this is a company user or solo user for limit resolution
        const isCompanyUser = !!activeCompanyId;
        const tierLimit = resolveTierQueryLimit(tier, globalRow, isCompanyUser ? {} : null);
        raSet = await storage.upsertRaSettings(trackingId, {
          isEnabled: globalRow?.isEnabled ?? true,
          monthlyTokenBudget: globalRow?.monthlyTokenBudget ?? 100000,
          creditMode: (globalRow as any)?.creditMode ?? "queries",
          monthlyQueryBudget: tierLimit,
          queryBudgetOverridden: false,
          queriesUsed: 0,
          tokensUsed: 0,
          budgetResetAt: nextReset,
        } as any);
      }

      if (raSet?.budgetResetAt && raSet.budgetResetAt < new Date()) {
        // Period has expired — reset now so the budget check below uses fresh counts
        const resetSettings = await storage.incrementRaTokens(trackingId, 0).catch(() => null);
        if (resetSettings) raSet = resetSettings;
      }

      // Credit-mode gate — enforced for all users regardless of company membership
      const raCreditMode = (raSet as any)?.creditMode ?? "queries";
      if (raCreditMode === "queries" && raSet) {
        const queriesUsed = (raSet as any).queriesUsed ?? 0;
        // Resolve the effective limit:
        // 1. If the company has their own row with a stored budget, use it directly.
        // 2. Otherwise calculate from tier defaults in the global row.
        const isCompanyUser = !!activeCompanyId;
        const storedBudget = hasOwnRaSettings ? ((raSet as any)?.monthlyQueryBudget ?? null) : null;
        const gRow = hasOwnRaSettings ? await storage.getExactRaSettings(null) : raSet;
        const tier = (req.user as any).membershipTier ?? "FREE";
        const monthlyQueryBudget = storedBudget !== null
          ? storedBudget
          : resolveTierQueryLimit(tier, gRow, isCompanyUser ? {} : null);
        if (queriesUsed >= monthlyQueryBudget) {
          const tierLabel = { FREE: "Non-Member", STARTER: "Starter", GROWTH: "Growth", SCALE: "Scale" }[tier] ?? tier;
          return res.status(429).json({
            error: `You've used all ${monthlyQueryBudget} AI queries included in your ${tierLabel} plan this month. Upgrade to continue.`,
            code: "RA_QUERY_LIMIT_REACHED",
            queriesUsed,
            monthlyQueryBudget,
            tier,
          });
        }
      } else if (raSet && raSet.tokensUsed >= raSet.monthlyTokenBudget) {
        return res.status(429).json({ error: "Monthly token budget reached. Please contact your account manager.", code: "RA_LIMIT_REACHED" });
      }

      const sources: AISource = (["trends", "research", "studies", "client_reports", "combined"].includes(sourcesParam) ? sourcesParam : thread.sources) as AISource;

      // Persist user message immediately
      await storage.createRaMessage({ threadId, role: "user", content: message, meta: null });

      // Auto-title thread from first user message
      if (!thread.title) {
        const title = message.length > 60 ? message.slice(0, 57) + "…" : message;
        await storage.updateRaThread(threadId, { title });
      }

      // Switch to SSE
      res.setHeader("Content-Type", "text/event-stream");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("Connection", "keep-alive");
      res.setHeader("X-Accel-Buffering", "no");
      res.flushHeaders();

      type FlushableResponse = typeof res & { flush?: () => void };
      const sendEvent = (data: object) => {
        res.write(`data: ${JSON.stringify(data)}\n\n`);
        (res as FlushableResponse).flush?.();
      };

      const {
        extractKeyPointsFromProse,
        buildCitations,
        fetchAndSummarizeAsset,
        capAggregateExtractedText,
      } = await import("./ai-query-handler");
      const { searchPDFs } = await import("./pdf-library");
      const { streamRaResponse } = await import("./ra-llm");

      // Load prior conversation — structured for LLM history, plain string for PDF search
      const priorMessages = await storage.getRaMessagesByThread(threadId);
      const chatHistoryDepth = (raSet?.maxChatHistoryExchanges ?? 5) * 2;
      const conversationHistory = priorMessages.slice(-chatHistoryDepth).map(m => ({
        role: m.role as "user" | "assistant",
        content: m.content,
      }));
      const enrichedQuery = conversationHistory.length > 0
        ? conversationHistory.map(m => `${m.role === "user" ? "User" : "Assistant"}: ${m.content}`).join("\n") + `\nUser: ${message}`
        : message;

      const [studiesRaw, company] = await Promise.all([
        (activeCompanyId && (sources === "research" || sources === "studies" || sources === "combined"))
          ? storage.getStudiesByCompanyId(activeCompanyId).catch((): Study[] => [])
          : Promise.resolve([] as Study[]),
        activeCompanyId
          ? storage.getCompany(activeCompanyId).catch(() => null)
          : Promise.resolve(null),
      ]);

      const studies: ResearchStudy[] = studiesRaw.map((s: Study) => ({
        title: s.title,
        status: s.status,
        type: s.studyType ?? undefined,
        description: s.description ?? undefined,
        scores: (s as any).scores,
      }));

      let allowedIndustries: string[] | null = null;
      try {
        const { resolveIndustryGroups } = await import("./pdf-library");
        allowedIndustries = resolveIndustryGroups(company?.industry ?? null);
      } catch { /* no restriction */ }

      // ── Context limits for RA thread — derived from raSet (already loaded above) ──
      // Computed HERE (before pdfSearchPromise AND clientDataPromise) so both async
      // callbacks can reference threadCtxLimits without triggering a TDZ ReferenceError.
      const { DEFAULT_CONTEXT_LIMITS: DQL2 } = await import("./ai-query-handler");
      const threadCtxLimits = {
        maxAggregateChars:         raSet?.maxAggregateChars         ?? DQL2.maxAggregateChars,
        maxClientReportsInContext:  raSet?.maxClientReportsInContext  ?? DQL2.maxClientReportsInContext,
        maxStudiesInContext:        raSet?.maxStudiesInContext        ?? DQL2.maxStudiesInContext,
        maxTrendResultsInContext:   raSet?.maxTrendResultsInContext   ?? DQL2.maxTrendResultsInContext,
        maxExtractedTextPerDoc:     raSet?.maxExtractedTextPerDoc     ?? DQL2.maxExtractedTextPerDoc,
        maxCitationsPerSource:      raSet?.maxCitationsPerSource      ?? DQL2.maxCitationsPerSource,
        maxTotalCitations:          raSet?.maxTotalCitations          ?? DQL2.maxTotalCitations,
        maxChatHistoryExchanges:    raSet?.maxChatHistoryExchanges    ?? DQL2.maxChatHistoryExchanges,
      };

      // Kick off trend PDFs and company data fetches in parallel
      const pdfSearchPromise: Promise<SearchResult[]> =
        (sources === "trends" || sources === "combined")
          ? searchPDFs(enrichedQuery, "trends", threadCtxLimits.maxTrendResultsInContext, allowedIndustries).catch((): SearchResult[] => [])
          : Promise.resolve([] as SearchResult[]);

      // Inject full extracted text of admin-uploaded library reports via the extract cache.
      // RA thread is always authenticated; gate by published + non-archived + not companyOnly.
      const libraryExtractPromise2: Promise<CsvDataSummary[]> =
        (sources === "trends" || sources === "combined")
          ? (async (): Promise<CsvDataSummary[]> => {
              try {
                const [allReports, allExtracts] = await Promise.all([
                  storage.getAllReports(),
                  storage.listReportExtracts(),
                ]);
                const authorizedIds = new Set(
                  allReports
                    .filter(r => {
                      if (r.status !== "published" || (r as any).isArchived) return false;
                      if (r.accessLevel === "companyOnly") {
                        const allowed: string[] = Array.isArray(r.clientCompanyIds) ? r.clientCompanyIds : [];
                        return !!(activeCompanyId && allowed.includes(activeCompanyId));
                      }
                      return true;
                    })
                    .map(r => r.id)
                );
                return allExtracts
                  .filter(e => e.sourceType === "report" && e.status === "extracted" && e.extractedText && authorizedIds.has(e.sourceId))
                  .map(e => ({
                    filename: e.fileName,
                    reportTitle: e.fileName.replace(/\.[^.]+$/, "").replace(/[-_]/g, " "),
                    rowCount: 0,
                    columns: [] as string[],
                    numericStats: {},
                    categoricalStats: {},
                    extractedText: e.extractedText!,
                  } as CsvDataSummary));
              } catch {
                return [];
              }
            })()
          : Promise.resolve([] as CsvDataSummary[]);

      const clientDataPromise =
        (activeCompanyId && (sources === "research" || sources === "client_reports" || sources === "combined"))
          ? (async () => {
              try {
                const [companyReports, dataFiles] = await Promise.all([
                  storage.getClientReportsByCompanyId(activeCompanyId),
                  storage.getDataFilesByCompanyId(activeCompanyId),
                ]);
                const clientReportContext: ClientReportContext[] = companyReports.map((cr: ClientReport) => ({
                  title: cr.title,
                  description: cr.description ?? undefined,
                  studyType: cr.studyType ?? undefined,
                  industry: cr.industry ?? undefined,
                  verbatim1: cr.verbatim1 ?? undefined,
                  verbatim2: cr.verbatim2 ?? undefined,
                  topIdeaLabel: cr.topIdeaLabel ?? undefined,
                  topIdeaIdeaScore: cr.topIdeaIdeaScore ?? undefined,
                  topIdeaInterest: cr.topIdeaInterest ?? undefined,
                  pdfUrl: cr.pdfUrl ?? undefined,
                }));
                const reportIdToTitle = new Map(companyReports.map((r: ClientReport) => [r.id, r.title]));

                // Attached data files (CSV/PPTX/PDF) + main report PDFs — all in parallel
                const [assetResults, mainPdfResults] = await Promise.all([
                  Promise.all(
                    dataFiles.map((df: ClientReportDataFile) =>
                      fetchAndSummarizeAsset(df.fileUrl, df.filename, reportIdToTitle.get(df.clientReportId) ?? "Client Report").catch(() => null)
                    )
                  ),
                  Promise.all(
                    companyReports
                      .filter((cr: ClientReport) => !!cr.pdfUrl)
                      .map(async (cr: ClientReport) => {
                        // Use DB extract cache when available — avoids re-downloading on every query
                        const cached = await storage.getReportExtract("client_report", cr.id).catch(() => null);
                        if (cached?.status === "extracted" && cached.extractedText) {
                          const filename = cr.pdfUrl!.split("/").pop() ?? `${cr.title}.pdf`;
                          return {
                            filename,
                            reportTitle: cr.title,
                            rowCount: 0,
                            columns: [],
                            numericStats: {},
                            categoricalStats: {},
                            extractedText: cached.extractedText,
                          } as CsvDataSummary;
                        }
                        const filename = cr.pdfUrl!.split("/").pop() ?? `${cr.title}.pdf`;
                        return fetchAndSummarizeAsset(cr.pdfUrl!, filename, cr.title).catch(() => null);
                      })
                  ),
                ]);

                const allAssets = [
                  ...assetResults.filter((s): s is CsvDataSummary => s !== null),
                  ...mainPdfResults.filter((s): s is CsvDataSummary => s !== null),
                ];
                const csvDataContext = capAggregateExtractedText(allAssets, threadCtxLimits.maxAggregateChars);
                return { clientReportContext, csvDataContext };
              } catch {
                return { clientReportContext: [] as ClientReportContext[], csvDataContext: [] as CsvDataSummary[] };
              }
            })()
          : Promise.resolve({ clientReportContext: [] as ClientReportContext[], csvDataContext: [] as CsvDataSummary[] });

      // Await ALL data before calling LLM — eliminates contradictory partial responses
      // Enforce company-level enableMyDocs setting server-side — client flag alone is not enough
      const memberDocsAllowed = includeMemberDocs && (raSet?.enableMyDocs !== false);

      const memberDocsPromise: Promise<CsvDataSummary[]> =
        (memberDocsAllowed && activeCompanyId)
          ? storage.listAiReadyMemberDocuments(activeCompanyId).then(docs =>
              docs
                .filter(d => d.extractedText && d.extractedText.length > 0)
                .map(d => ({
                  series: "Member Upload",
                  title: d.title || d.filename,
                  text: d.extractedText ?? "",
                  characterCount: (d.extractedText ?? "").length,
                }))
            ).catch((): CsvDataSummary[] => [])
          : Promise.resolve([] as CsvDataSummary[]);

      const [trendResults, { clientReportContext, csvDataContext: clientCsvContext2 }, libraryExtractContext2, memberDocsContext] = await Promise.all([
        pdfSearchPromise,
        clientDataPromise,
        libraryExtractPromise2,
        memberDocsPromise,
      ]);
      // Keep company DM docs separate from Innovatr library extracts.
      // Library extracts are Innovatr-owned shared content — they must NOT be
      // merged into csvDataContext (company data) or the LLM mislabels them as
      // "[CompanyName]'s own document".
      // threadCtxLimits is already computed above (before clientDataPromise).

      const csvDataContext = capAggregateExtractedText([...clientCsvContext2, ...memberDocsContext], threadCtxLimits.maxAggregateChars);
      const libraryExtracts = capAggregateExtractedText(libraryExtractContext2, threadCtxLimits.maxAggregateChars);

      // ── Resolve provider config: company row → global defaults ──────────────
      // raSet here may already be the global row (if company has no row of its own).
      // If it IS a company row, coalesce its null fields with the global row's values.
      const globalRaSetForThread = raSet?.companyId ? await storage.getExactRaSettings(null) : null;
      const raProviderConfig = {
        provider: (raSet?.aiProvider || globalRaSetForThread?.aiProvider || null) as any,
        model:    raSet?.aiModel    || globalRaSetForThread?.aiModel    || null,
        apiKey:   raSet?.aiApiKey   || globalRaSetForThread?.aiApiKey   || null,
        baseUrl:  raSet?.aiBaseUrl  || globalRaSetForThread?.aiBaseUrl  || null,
      };

      const { checkProviderAccess: checkRaProviderAccess } = await import("./ra-llm");
      const raProviderCheck = checkRaProviderAccess(raProviderConfig);
      if (!raProviderCheck.ok) {
        sendEvent({ type: "error", message: "Contact Innovatr for further access to this AI model." });
        sendEvent({ type: "done" });
        res.end();
        return;
      }

      // Stream real LLM response — context is strictly isolated per activeCompanyId
      const { textStream, getUsage } = await streamRaResponse({
        query: message,
        sources,
        companyId: activeCompanyId,
        contextLimits: threadCtxLimits,
        companyName: company?.name,
        companyIndustry: company?.industry,
        studies,
        clientReportContext,
        csvDataContext,
        libraryExtracts,
        trendResults,
        conversationHistory,
        systemPromptOverride: raSet?.systemPromptOverride,
        providerConfig: raProviderConfig,
        systemPromptHint: typeof systemPromptHint === "string" ? systemPromptHint : undefined,
        maxTokens: raSet?.maxTokens ?? null,
        deepResearch,
      });

      // Flexible delimiter regex — handles LLM whitespace/newline variations
      const RA_DELIM_RE = /---\s*RECOMMENDATIONS\s*---/;
      const RA_DELIM_HOLD = 30;
      let fullAssistantText = "";
      let streamedUpTo = 0;
      let delimiterFound = false;

      for await (const chunk of textStream) {
        fullAssistantText += chunk;

        if (!delimiterFound) {
          const m = RA_DELIM_RE.exec(fullAssistantText);
          if (m) {
            delimiterFound = true;
            const toEmit = fullAssistantText.slice(streamedUpTo, m.index);
            if (toEmit) sendEvent({ type: "token", text: toEmit });
            streamedUpTo = m.index;
          } else {
            const safeEnd = Math.max(streamedUpTo, fullAssistantText.length - RA_DELIM_HOLD);
            if (safeEnd > streamedUpTo) {
              sendEvent({ type: "token", text: fullAssistantText.slice(streamedUpTo, safeEnd) });
              streamedUpTo = safeEnd;
            }
          }
        }
      }

      // Flush any held-back prose if the delimiter never appeared
      if (!delimiterFound && streamedUpTo < fullAssistantText.length) {
        sendEvent({ type: "token", text: fullAssistantText.slice(streamedUpTo) });
      }

      // ── Parse prose vs LLM recommendations ──────────────────────────────
      const delimMatch = RA_DELIM_RE.exec(fullAssistantText);
      let proseText = fullAssistantText;
      let llmRecommendations: Array<string | { action: string; cta?: string; ctaType?: string }> = [];
      if (delimMatch) {
        proseText = fullAssistantText.slice(0, delimMatch.index).trimEnd();
        const recsRaw = fullAssistantText.slice(delimMatch.index + delimMatch[0].length).trim();
        try {
          const parsed = JSON.parse(recsRaw);
          if (Array.isArray(parsed)) {
            llmRecommendations = parsed
              .filter((r: unknown) => {
                if (typeof r === "string") return r.trim().length > 0;
                if (typeof r === "object" && r !== null && "action" in r) return true;
                return false;
              })
              .slice(0, 4);
          }
        } catch { /* fall back to empty array — no crash */ }
      }

      // Build structured sidebar data from assembled sources
      // Key findings only extracted in deep research mode — in standard mode they would
      // just duplicate the prose response, so we pass an empty array instead.
      const findings = deepResearch ? extractKeyPointsFromProse(proseText) : [];
      const citations = buildCitations(csvDataContext, clientReportContext, trendResults, studies, threadCtxLimits);
      const reportsAnalysed = trendResults.length + studies.length + clientReportContext.length + csvDataContext.length;

      const meta = { findings, citations, recommendations: llmRecommendations, reportsAnalysed, deepResearch };

      // summaryFinal uses prose-only text — corrects the client display (overrides any streamed delimiter/JSON)
      sendEvent({ type: "meta", summaryFinal: proseText, ...meta });

      // ── Token tracking — use real OpenAI token counts ───────
      const usageData = getUsage();
      const tokenCount = usageData?.totalTokens
        ?? Math.round((message.split(/\s+/).length + fullAssistantText.split(/\s+/).length) * 1.3);

      // Compute per-message cost using the active model's real per-token rates
      const { estimateRaCostUsd } = await import("./ra-llm");
      const estimatedCostUsd = usageData
        ? estimateRaCostUsd(usageData.promptTokens, usageData.completionTokens, raProviderConfig.model)
        : null;

      // Send done event with usage data so the client can display a token/cost footnote
      sendEvent({
        type: "done",
        usage: usageData
          ? {
              promptTokens: usageData.promptTokens,
              completionTokens: usageData.completionTokens,
              totalTokens: usageData.totalTokens,
              estimatedCostUsd,
            }
          : null,
      });
      res.end();

      // Track usage for all authenticated users (company and solo alike)
      try {
        const prevPct = raSet
          ? Math.round((raSet.tokensUsed / raSet.monthlyTokenBudget) * 100)
          : 0;
        const updated = await storage.incrementRaTokens(trackingId, tokenCount);
        if (updated && activeCompanyId) {
          // Budget alert emails only for company accounts (not solo users)
          const newPct = Math.round((updated.tokensUsed / updated.monthlyTokenBudget) * 100);
          if (newPct >= 80 && prevPct < 80) {
            const { sendRaBudgetAlert } = await import("./emails/email-service");
            const alertData = {
              companyId: activeCompanyId,
              companyName: company?.name ?? activeCompanyId,
              pctUsed: newPct,
              tokensUsed: updated.tokensUsed,
              monthlyTokenBudget: updated.monthlyTokenBudget,
              raTier: raSet?.raTier ?? null,
            };
            sendRaBudgetAlert(alertData).catch(e => console.error("RA budget alert email failed:", e));
            storage.logRaNotification(alertData).catch(e => console.error("RA notification log failed:", e));
          }
        }
      } catch (e) {
        console.error("RA token increment failed:", e);
      }
      // Increment query counter when credit mode is "queries"
      if (raCreditMode === "queries") {
        storage.incrementRaQueries(trackingId).catch(e => console.error("RA query increment failed:", e));
      }

      // Persist assistant reply after streaming — prose only (no delimiter/JSON)
      await storage.createRaMessage({
        threadId,
        role: "assistant",
        content: proseText,
        meta: JSON.stringify(meta),
        tokenCount,
      });

    } catch (err: any) {
      console.error("Research Assistant error:", err);
      const statusCode: number = err?.status ?? err?.statusCode ?? 0;
      const isOpenAiError = statusCode === 429 || statusCode === 401 || statusCode === 403 || statusCode >= 500 || err?.code === "insufficient_quota";
      const friendlyMessage = statusCode === 429 || err?.code === "insufficient_quota"
        ? "The AI service is temporarily over its usage limit. Our team has been alerted and will resolve this shortly. Please try again in a few minutes."
        : statusCode === 401 || statusCode === 403
        ? "The AI service credentials need attention. Our team has been notified. Please try again shortly."
        : statusCode >= 500
        ? "The AI service is experiencing issues right now. Our team has been notified. Please try again in a moment."
        : isOpenAiError
        ? "The AI service returned an unexpected error. Our team has been alerted. Please try again shortly."
        : (err?.message ?? "Failed");
      try { res.write(`data: ${JSON.stringify({ type: "error", message: friendlyMessage })}\n\n`); } catch { /* */ }
      res.end();
      // Log to in-memory error store
      pushRaError({
        source: "research_assistant",
        companyId: (req as any).user?.companyId ?? null,
        userId: (req as any).user?.id ?? null,
        query: "",
        statusCode,
        rawMessage: err?.message ?? "Unknown error",
        provider: null,
        model: null,
      });
      if (isOpenAiError) {
        import("./emails/email-service").then(({ sendOpenAiErrorAlert }) => {
          sendOpenAiErrorAlert({
            statusCode,
            errorMessage: err?.message ?? "Unknown error",
            source: "research_assistant",
            timestamp: new Date().toISOString(),
          }).catch((e: any) => console.error("OpenAI error alert email failed:", e));
        }).catch(() => {});
      }
    }
  });

  // ── Dig ETL Proxy Routes ──────────────────────────────
  // These routes proxy through to the Innovatr Dig ETL read API.
  // Tenant isolation is enforced by passing req.user.companyId as X-Company-Id.

  function handleDigError(res: Response, err: unknown) {
    if (err instanceof DigApiError) {
      return res.status(err.status).json({ error: err.body });
    }
    console.error("dig-etl proxy error:", err);
    return res.status(500).json({
      error: { code: "INTERNAL", message: "Upstream Dig ETL error" },
    });
  }

  app.get("/api/member/dig/studies", requireAuth, async (req: AuthenticatedRequest, res) => {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(401).json({ error: { code: "UNAUTHORIZED", message: "No company context" } });
    try {
      res.json(await digApi.listStudies(companyId));
    } catch (err) { handleDigError(res, err); }
  });

  app.get("/api/member/dig/studies/:id", requireAuth, async (req: AuthenticatedRequest, res) => {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(401).json({ error: { code: "UNAUTHORIZED", message: "No company context" } });
    try {
      res.json(await digApi.getStudy(companyId, req.params.id));
    } catch (err) { handleDigError(res, err); }
  });

  app.get("/api/member/dig/studies/:id/concepts", requireAuth, async (req: AuthenticatedRequest, res) => {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(401).json({ error: { code: "UNAUTHORIZED", message: "No company context" } });
    try {
      res.json(await digApi.listConcepts(companyId, req.params.id));
    } catch (err) { handleDigError(res, err); }
  });

  app.get("/api/member/dig/studies/:id/concepts/:cid", requireAuth, async (req: AuthenticatedRequest, res) => {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(401).json({ error: { code: "UNAUTHORIZED", message: "No company context" } });
    try {
      res.json(await digApi.getConcept(companyId, req.params.id, req.params.cid));
    } catch (err) { handleDigError(res, err); }
  });

  app.get("/api/member/dig/studies/:id/concepts/:cid/heatmap", requireAuth, async (req: AuthenticatedRequest, res) => {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(401).json({ error: { code: "UNAUTHORIZED", message: "No company context" } });
    try {
      res.json(await digApi.getHeatmap(companyId, req.params.id, req.params.cid));
    } catch (err) { handleDigError(res, err); }
  });

  app.get("/api/member/dig/studies/:id/ranking", requireAuth, async (req: AuthenticatedRequest, res) => {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(401).json({ error: { code: "UNAUTHORIZED", message: "No company context" } });
    try {
      res.json(await digApi.getRanking(companyId, req.params.id));
    } catch (err) { handleDigError(res, err); }
  });

  app.get("/api/member/dig/studies/:id/demographics", requireAuth, async (req: AuthenticatedRequest, res) => {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(401).json({ error: { code: "UNAUTHORIZED", message: "No company context" } });
    try {
      res.json(await digApi.getDemographics(companyId, req.params.id));
    } catch (err) { handleDigError(res, err); }
  });

  app.get("/api/member/dig/studies/:id/themes", requireAuth, async (req: AuthenticatedRequest, res) => {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(401).json({ error: { code: "UNAUTHORIZED", message: "No company context" } });
    try {
      res.json(await digApi.getThemes(companyId, req.params.id));
    } catch (err) { handleDigError(res, err); }
  });

  app.post("/api/member/dig/search", requireAuth, async (req: AuthenticatedRequest, res) => {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(401).json({ error: { code: "UNAUTHORIZED", message: "No company context" } });
    try {
      const searchBody = {
        query: typeof req.body?.query === "string" ? req.body.query : "",
        study_id: typeof req.body?.study_id === "string" ? req.body.study_id : undefined,
        concept_id: typeof req.body?.concept_id === "string" ? req.body.concept_id : undefined,
        limit: typeof req.body?.limit === "number" ? Math.min(Math.max(1, req.body.limit), 100) : undefined,
      };
      res.json(await digApi.search(companyId, searchBody));
    } catch (err) { handleDigError(res, err); }
  });

  // ── Data Manager API ──────────────────────────────────────────────────────────

  // Upload + extract, then auto-trigger analysis in background
  app.post("/api/admin/data-manager/upload", requireAdmin, dataManagerUpload.single("file"), async (req: AuthenticatedRequest, res) => {
    try {
      if (!req.file) return res.status(400).json({ error: "No file provided" });

      const { extractDocumentText, mimeToFileType } = await import("./data-manager-extractor");
      const fileType = mimeToFileType(req.file.mimetype, req.file.originalname);
      const docType = (req.body.docType === "client") ? "client" : (req.body.docType === "study") ? "study" : "trend";
      const companyId = (docType === "client" || docType === "study") ? (req.body.companyId ?? null) : null;

      // Create the record immediately as "uploaded"
      const doc = await storage.createDataManagerDocument({
        originalName: req.file.originalname,
        fileType,
        mimeType: req.file.mimetype,
        fileSizeBytes: req.file.size,
        docType,
        companyId,
        extractionStatus: "uploaded",
      } as any);

      // Persist the original file so admins can download it later
      const storageKey = `dm/${doc.id}/${req.file.originalname.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
      const uploadResult = await uploadFile(req.file.buffer, storageKey);
      if (uploadResult.ok) {
        await storage.updateDataManagerDocument(doc.id, {
          fileUrl: `/api/admin/data-manager/files/${doc.id}`,
          storageKey,
        } as any);
      }

      // Run extraction synchronously (buffers are in memory — fast)
      // Pass doc.id so vision extraction can create a uniquely-named temp directory
      try {
        const result = await extractDocumentText(req.file.buffer, fileType, req.file.originalname, doc.id);
        if (result.text && result.characterCount > 0) {
          const extracted = await storage.updateDataManagerDocument(doc.id, {
            extractedText: result.text,
            pageCount: result.pageCount,
            characterCount: result.characterCount,
            extractionStatus: "extracted",
            extractionMethod: result.extractionMethod,
            extractedAt: new Date(),
            errorMessage: null,
          } as any);
          // Respond immediately with "extracted" status so the UI can render
          res.json(extracted);
          // Auto-trigger AI analysis in background (uploaded → extracted → analysed → ai_ready)
          runDataManagerAnalysis(doc.id).catch(err =>
            console.error("[data-manager] Background analysis error:", err)
          );
          return;
        } else {
          const isVisualDoc = ["pdf", "pptx", "ppt"].includes(fileType);
          const updated = await storage.updateDataManagerDocument(doc.id, {
            extractionStatus: isVisualDoc ? "scanned_pdf" : "failed",
            errorMessage: isVisualDoc
              ? "No text found — this appears to be an image-only or scanned document. Text extraction was not possible."
              : (result.error ?? "No text could be extracted"),
          });
          return res.json(updated);
        }
      } catch (extractErr: any) {
        const updated = await storage.updateDataManagerDocument(doc.id, {
          extractionStatus: "failed",
          errorMessage: extractErr?.message ?? "Extraction error",
        });
        return res.json(updated);
      }
    } catch (err: any) {
      console.error("[data-manager] Upload error:", err);
      return res.status(500).json({ error: err?.message ?? "Upload failed" });
    }
  });

  // List all documents
  app.get("/api/admin/data-manager", requireAdmin, async (_req, res) => {
    try {
      const [docs, dataFiles] = await Promise.all([
        storage.listDataManagerDocuments(),
        storage.listAllClientReportDataFiles(),
      ]);

      // Normalise DM docs — omit full text for performance, add per-key storage chip
      const dmItems = await Promise.all(docs.map(async d => ({
        ...d,
        extractedText: d.extractedText ? `[${d.characterCount ?? 0} chars]` : null,
        storageLocation: await getStorageLocation((d as any).storageKey),
        source: "data_manager" as const,
      })));

      // Normalise client_reports via their report_extracts
      const [allClientReports, allExtracts, allLibraryReports] = await Promise.all([
        storage.getAllClientReports(),
        storage.listReportExtracts(),
        storage.getAllReports(),
      ]);
      const crExtractMap = new Map(
        allExtracts.filter(e => e.sourceType === "client_report").map(e => [e.sourceId, e])
      );
      const rptExtractMap = new Map(
        allExtracts.filter(e => e.sourceType === "report").map(e => [e.sourceId, e])
      );
      const crItems = allClientReports
        .filter(cr => !cr.isArchived)
        .map(cr => {
          const extract = crExtractMap.get(cr.id);
          const charCount = extract?.extractedText?.length ?? 0;
          const extractionStatus =
            (cr as any).dmAnalysedAt ? "ai_ready"
            : extract?.status === "scanned_pdf" ? "scanned_pdf"
            : extract?.status === "extracted" ? "extracted"
            : extract?.status === "failed" ? "failed"
            : extract?.status === "pending" ? "uploaded"
            : cr.pdfUrl ? "uploaded"
            : "extracted"; // no PDF — metadata-only, treat as extracted
          return {
            id: cr.id,
            originalName: cr.title,
            friendlyName: null,
            fileType: "pdf",
            mimeType: "application/pdf",
            fileSizeBytes: null,
            extractedText: extract?.extractedText ? `[${charCount} chars]` : null,
            pageCount: extract?.pageCount ?? null,
            characterCount: charCount || null,
            aiSummary: null,
            detectedIndustry: cr.industry ?? null,
            metaTags: cr.tags ?? null,
            extractionStatus,
            storageLocation: "disk" as const,
            errorMessage: extract?.errorMessage ?? null,
            fileUrl: cr.pdfUrl ?? null,
            storageKey: cr.pdfUrl ?? null,
            docType: "client" as const,
            reportCategory: null,
            companyId: cr.companyId,
            pushedToLibrary: true,
            pushedReportId: cr.id,
            uploadedAt: cr.uploadedAt?.toISOString() ?? cr.createdAt?.toISOString() ?? new Date().toISOString(),
            extractedAt: extract?.extractedAt?.toISOString() ?? null,
            analysedAt: null,
            source: "client_report" as const,
          };
        });

      // Normalise client_report_data_files into a compatible shape
      const dfItems = dataFiles.map(f => {
        const ext = f.filename.split(".").pop()?.toLowerCase() ?? "csv";
        const charCount = f.extractedText?.length ?? 0;
        return {
          id: f.id,
          originalName: f.filename,
          friendlyName: null,
          fileType: ext,
          mimeType: f.mimeType,
          fileSizeBytes: null,
          extractedText: f.extractedText ? `[${charCount} chars]` : null,
          pageCount: f.pageCount,
          characterCount: charCount || null,
          aiSummary: null,
          detectedIndustry: null,
          metaTags: null,
          extractionStatus: (f.extractedText ? "extracted" : "uploaded") as string,
          storageLocation: "disk" as const,
          errorMessage: null,
          fileUrl: f.fileUrl,
          storageKey: null,
          docType: "client" as const,
          reportCategory: null,
          companyId: f.companyId,
          pushedToLibrary: true,
          pushedReportId: f.clientReportId,
          uploadedAt: f.uploadedAt?.toISOString() ?? new Date().toISOString(),
          extractedAt: null,
          analysedAt: null,
          source: "data_file" as const,
        };
      });

      // Normalise Trend Library reports (reports table) — use report_extracts for PDF status,
      // or body text status for body-only reports.
      const rptItems = allLibraryReports
        .filter(r => !(r as any).isArchived)
        .map(r => {
          const extract = rptExtractMap.get(r.id);
          const hasPdf = !!r.pdfUrl;
          const hasBody = !!(r.body && r.body.length > 0);
          const dmAnalysedAt = (r as any).dmAnalysedAt as Date | null | undefined;

          let extractionStatus: string;
          if (hasPdf) {
            // PDF-backed report — status driven by report_extracts
            if (!extract || extract.status === "pending") extractionStatus = "uploaded";
            else if (extract.status === "failed") extractionStatus = "failed";
            else if (extract.status === "scanned_pdf") extractionStatus = "scanned_pdf";
            else if (extract.status === "extracted" && dmAnalysedAt) extractionStatus = "ai_ready";
            else extractionStatus = "extracted";
          } else if (hasBody) {
            // Body-only — text is already available, AI analysis drives status
            extractionStatus = dmAnalysedAt ? "ai_ready" : "extracted";
          } else {
            extractionStatus = "uploaded";
          }

          const extractCharCount = extract?.extractedText?.length ?? 0;
          const bodyCharCount = r.body?.length ?? 0;
          const charCount = extractCharCount || bodyCharCount;

          const rptAccessLevel = (r as any).accessLevel ?? "public";
          const rptClientCompanyIds: string[] = (r as any).clientCompanyIds ?? [];
          return {
            id: r.id,
            originalName: r.title,
            friendlyName: null,
            fileType: hasPdf ? "pdf" : "body",
            mimeType: "application/pdf",
            fileSizeBytes: null,
            extractedText: charCount ? `[${charCount} chars]` : null,
            pageCount: extract?.pageCount ?? null,
            characterCount: charCount || null,
            aiSummary: (r as any).dmAiSummary ?? null,
            detectedIndustry: (r as any).dmAiIndustry ?? null,
            metaTags: (r as any).dmMetaTags ?? null,
            extractionStatus,
            storageLocation: "disk" as const,
            errorMessage: extract?.errorMessage ?? null,
            fileUrl: r.pdfUrl ?? null,
            storageKey: null,
            docType: (rptAccessLevel === "companyOnly" ? "client" : "trend") as "trend" | "client" | "study",
            reportCategory: r.category ?? null,
            companyId: rptClientCompanyIds[0] ?? null,
            pushedToLibrary: true,
            pushedReportId: r.id,
            uploadedAt: r.date ? new Date(r.date).toISOString() : new Date().toISOString(),
            extractedAt: extract?.extractedAt?.toISOString() ?? null,
            analysedAt: dmAnalysedAt ? dmAnalysedAt.toISOString() : null,
            source: "report" as const,
            accessLevel: rptAccessLevel,
          };
        });

      res.json([...dmItems, ...crItems, ...dfItems, ...rptItems]);
    } catch (err: any) {
      res.status(500).json({ error: err?.message });
    }
  });

  // List all reports (for Data Manager "Reports Library" tab) — must be before /:id route
  app.get("/api/admin/data-manager/reports", requireAdmin, async (_req, res) => {
    try {
      const reports = await storage.getAllReports();
      // Return lightweight fields only — body is too large for a list view
      res.json(reports
        .filter(r => !r.isArchived)
        .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
        .map(r => ({
          id: r.id,
          title: r.title,
          category: r.category,
          industry: r.industry,
          accessLevel: r.accessLevel,
          status: r.status,
          date: r.date,
          teaser: r.teaser,
          hasBody: !!(r.body && r.body.length > 0),
          bodyLength: r.body?.length ?? 0,
          topics: r.topics ?? [],
          dmAvailable: (r as any).dmAvailable ?? true,
          dmAnalysedAt: (r as any).dmAnalysedAt ?? null,
          dmAiSummary: (r as any).dmAiSummary ?? null,
          dmAiIndustry: (r as any).dmAiIndustry ?? null,
          dmMetaTags: (r as any).dmMetaTags ?? [],
          pdfUrl: r.pdfUrl ?? null,
        })));
    } catch (err: any) {
      res.status(500).json({ error: err?.message });
    }
  });

  // List all studies (for Data Manager "Studies" tab) — must be before /:id route
  app.get("/api/admin/data-manager/studies", requireAdmin, async (_req, res) => {
    try {
      const studies = await storage.getAllStudies();
      res.json(studies
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        .map(s => ({
          id: s.id,
          title: s.title,
          companyId: s.companyId,
          companyName: s.companyName,
          studyType: s.studyType,
          status: s.status,
          description: s.description,
          tags: s.tags ?? [],
          createdAt: s.createdAt,
          dmAvailable: (s as any).dmAvailable ?? true,
          dmAnalysedAt: (s as any).dmAnalysedAt ?? null,
          dmAiSummary: (s as any).dmAiSummary ?? null,
          dmAiIndustry: (s as any).dmAiIndustry ?? null,
          dmMetaTags: (s as any).dmMetaTags ?? [],
          briefId: s.briefId ?? null,
        })));
    } catch (err: any) {
      res.status(500).json({ error: err?.message });
    }
  });

  // AI analysis for a Reports Library item — must be before /:id route
  app.post("/api/admin/data-manager/reports/:id/analyse", requireAdmin, async (req, res) => {
    try {
      const report = await storage.getReport(req.params.id);
      if (!report) return res.status(404).json({ error: "Report not found" });
      const text = [report.title, report.teaser, report.body].filter(Boolean).join("\n\n");
      if (!text || text.trim().length < 10) return res.status(422).json({ error: "Report has no usable text content to analyse" });

      const OpenAI = (await import("openai")).default;
      const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
      const snippet = text.slice(0, 8000);
      const prompt = `Analyse the following report text and return a JSON object with these exact fields:
- "summary": A 2–3 sentence summary of what this report contains and its key findings or purpose.
- "industry": The primary industry this report relates to (e.g. "FMCG", "Retail", "Finance", "Healthcare", "Technology", "Beauty & Personal Care", "Food & Beverage", "Fashion", "Automotive", "Media & Entertainment", "Other").
- "tags": An array of 5–10 short, relevant meta tags (strings) that will help an AI retrieve this report when answering research questions. Include topic, methodology, geography, consumer segment, and category tags where applicable.

Respond with only valid JSON, no markdown.

Report text:
${snippet}`;

      const completion = await client.chat.completions.create({
        model: "gpt-4o-mini",
        messages: [{ role: "user", content: prompt }],
        max_completion_tokens: 600,
      });

      const raw = completion.choices[0]?.message?.content ?? "{}";
      let parsed: any = {};
      try {
        const m = raw.match(/\{[\s\S]*\}/);
        parsed = JSON.parse(m?.[0] ?? "{}");
      } catch { parsed = {}; }

      await storage.updateReport(req.params.id, {
        dmAiSummary: parsed.summary ?? null,
        dmAiIndustry: parsed.industry ?? null,
        dmMetaTags: Array.isArray(parsed.tags) ? parsed.tags : [],
        dmAnalysedAt: new Date(),
      } as any);

      const updated = await storage.getReport(req.params.id);
      res.json(updated);
    } catch (err: any) {
      console.error("[dm-reports] Analysis error:", err);
      res.status(500).json({ error: err?.message ?? "Analysis failed" });
    }
  });

  // Update DM metadata for a Reports Library item (dmAvailable, dmAiIndustry, dmMetaTags) — before /:id
  const dmReportPatchSchema = z.object({
    dmAvailable: z.boolean().optional(),
    dmAiIndustry: z.string().max(200).nullable().optional(),
    dmMetaTags: z.array(z.string().max(100)).optional(),
    dmAiSummary: z.string().max(2000).nullable().optional(),
  });
  app.patch("/api/admin/data-manager/reports/:id", requireAdmin, async (req, res) => {
    try {
      const report = await storage.getReport(req.params.id);
      if (!report) return res.status(404).json({ error: "Report not found" });
      const parsed = dmReportPatchSchema.safeParse(req.body);
      if (!parsed.success) return res.status(422).json({ error: "Invalid payload", details: parsed.error.flatten() });
      await storage.updateReport(req.params.id, parsed.data as any);
      const updated = await storage.getReport(req.params.id);
      res.json(updated);
    } catch (err: any) {
      res.status(500).json({ error: err?.message });
    }
  });

  // AI analysis for a Studies Library item — must be before /:id route
  app.post("/api/admin/data-manager/studies/:id/analyse", requireAdmin, async (req, res) => {
    try {
      const study = await storage.getStudy(req.params.id);
      if (!study) return res.status(404).json({ error: "Study not found" });
      const text = [study.title, study.description].filter(Boolean).join("\n\n");
      if (!text || text.trim().length < 10) return res.status(422).json({ error: "Study has no usable text content to analyse" });

      const OpenAI = (await import("openai")).default;
      const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
      const snippet = text.slice(0, 6000);
      const prompt = `Analyse the following research study and return a JSON object with these exact fields:
- "summary": A 2–3 sentence summary of what this study is about and its key findings.
- "industry": The primary industry this study relates to (e.g. "FMCG", "Retail", "Finance", "Healthcare", "Technology", "Beauty & Personal Care", "Food & Beverage", "Fashion", "Automotive", "Media & Entertainment", "Other").
- "tags": An array of 5–10 short, relevant meta tags (strings) that will help an AI retrieve this study when answering research questions. Include topic, methodology, geography, consumer segment, and category tags where applicable.

Respond with only valid JSON, no markdown.

Study text:
${snippet}`;

      const completion = await client.chat.completions.create({
        model: "gpt-4o-mini",
        messages: [{ role: "user", content: prompt }],
        max_completion_tokens: 600,
      });

      const raw = completion.choices[0]?.message?.content ?? "{}";
      let parsed: any = {};
      try {
        const m = raw.match(/\{[\s\S]*\}/);
        parsed = JSON.parse(m?.[0] ?? "{}");
      } catch { parsed = {}; }

      await storage.updateStudy(req.params.id, {
        dmAiSummary: parsed.summary ?? null,
        dmAiIndustry: parsed.industry ?? null,
        dmMetaTags: Array.isArray(parsed.tags) ? parsed.tags : [],
        dmAnalysedAt: new Date(),
      } as any);

      const updated = await storage.getStudy(req.params.id);
      res.json(updated);
    } catch (err: any) {
      console.error("[dm-studies] Analysis error:", err);
      res.status(500).json({ error: err?.message ?? "Analysis failed" });
    }
  });

  // Update DM metadata for a Studies Library item — before /:id
  const dmStudyPatchSchema = z.object({
    dmAvailable: z.boolean().optional(),
    dmAiIndustry: z.string().max(200).nullable().optional(),
    dmMetaTags: z.array(z.string().max(100)).optional(),
    dmAiSummary: z.string().max(2000).nullable().optional(),
  });
  app.patch("/api/admin/data-manager/studies/:id", requireAdmin, async (req, res) => {
    try {
      const study = await storage.getStudy(req.params.id);
      if (!study) return res.status(404).json({ error: "Study not found" });
      const parsed = dmStudyPatchSchema.safeParse(req.body);
      if (!parsed.success) return res.status(422).json({ error: "Invalid payload", details: parsed.error.flatten() });
      await storage.updateStudy(req.params.id, parsed.data as any);
      const updated = await storage.getStudy(req.params.id);
      res.json(updated);
    } catch (err: any) {
      res.status(500).json({ error: err?.message });
    }
  });

  // Serve original uploaded file — must be before /:id route
  app.get("/api/admin/data-manager/files/:id", requireAdmin, async (req, res) => {
    try {
      const doc = await storage.getDataManagerDocument(req.params.id);
      if (!doc) return res.status(404).json({ error: "Document not found" });
      const storageKey = (doc as any).storageKey as string | null;
      if (!storageKey) return res.status(404).json({ error: "No stored file for this document. It may have been uploaded before file storage was added." });
      const buffer = await downloadFile(storageKey);
      if (!buffer) return res.status(404).json({ error: "File not found on disk. It may have been cleaned up." });
      res.setHeader("Content-Type", doc.mimeType || "application/octet-stream");
      res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(doc.originalName)}"`);
      res.setHeader("Content-Length", buffer.length);
      res.send(buffer);
    } catch (err: any) {
      console.error("[data-manager] File serve error:", err);
      res.status(500).json({ error: "Failed to retrieve file" });
    }
  });

  // Full links map for all docs — must be before /:id to avoid "links" being matched as an id
  app.get("/api/admin/data-manager/links", requireAdmin, async (req, res) => {
    try {
      const allDocs = await storage.listDataManagerDocuments();
      const allIds = allDocs.map(d => d.id);
      const linksMap = allIds.length > 0 ? await storage.getDocumentLinksMap(allIds) : {};
      res.json(linksMap);
    } catch (err: any) {
      res.status(500).json({ error: err?.message ?? "Failed" });
    }
  });

  // Migration Readiness — status matrix, checklist, company fractions
  app.get("/api/admin/data-manager/readiness", requireAdmin, async (_req, res) => {
    try {
      const [dmDocs, allReports, allClientReports, allStudies, allMemberDocs, allExtracts, allCompanies] = await Promise.all([
        storage.listDataManagerDocuments(),
        storage.getAllReports(),
        storage.getAllClientReports(),
        storage.getAllStudies(),
        storage.getAllMemberDocuments(),
        storage.listReportExtracts(),
        storage.getAllCompanies(),
      ]);
      // Build fast lookups from sourceId → extract record
      const reportExtractMap = new Map<string, any>();
      const clientReportExtractMap = new Map<string, any>();
      for (const ex of allExtracts) {
        if (ex.sourceType === "report") reportExtractMap.set(ex.sourceId, ex);
        else if (ex.sourceType === "client_report") clientReportExtractMap.set(ex.sourceId, ex);
      }
      // DM docs that were pushed to library — their library report must not be double-counted
      const pushedReportIds = new Set(dmDocs.filter(d => d.pushedReportId).map(d => d.pushedReportId!));

      const now = Date.now();
      const TEN_MIN_MS = 10 * 60 * 1000;
      const VALID_CATS = new Set(["IRL", "INSIGHTS", "LAUNCH", "INSIDE"]);
      const STATUSES = ["uploaded", "extracted", "analysing", "analysed", "ai_ready", "failed", "scanned_pdf"] as const;
      type StatusKey = typeof STATUSES[number];
      const emptyRow = (): Record<StatusKey, number> & { total: number } =>
        Object.assign(Object.fromEntries(STATUSES.map(s => [s, 0])) as Record<StatusKey, number>, { total: 0 });

      const matrix: Record<string, ReturnType<typeof emptyRow>> = {
        IRL: emptyRow(), INSIGHTS: emptyRow(), LAUNCH: emptyRow(), INSIDE: emptyRow(),
        "No Category": emptyRow(), "Client Reports": emptyRow(), "Studies": emptyRow(),
        "Member Uploads": emptyRow(),
      };

      let totalDocs = 0;
      let totalAiReady = 0;

      for (const doc of dmDocs) {
        const st = (doc.extractionStatus ?? "uploaded") as StatusKey;
        if (doc.docType === "trend") {
          // Default missing category to INSIGHTS
          const cat = (doc.reportCategory && VALID_CATS.has(doc.reportCategory)) ? doc.reportCategory : "INSIGHTS";
          matrix[cat][st]++;
          matrix[cat].total++;
        } else if (doc.docType === "client") {
          matrix["Client Reports"][st]++;
          matrix["Client Reports"].total++;
        } else {
          matrix["Studies"][st]++;
          matrix["Studies"].total++;
        }
        totalDocs++;
        if (st === "ai_ready") totalAiReady++;
      }

      for (const r of allReports.filter(r => !(r as any).isArchived)) {
        if (pushedReportIds.has(r.id)) continue; // already counted as a DM doc
        const dmAnalysedAt = (r as any).dmAnalysedAt;
        const hasBody = !!(r.body && r.body.length > 0);
        const extract = reportExtractMap.get(r.id);
        // Derive status from extract record when available; fall back to body/pdfUrl heuristic
        let st: StatusKey;
        if (dmAnalysedAt) {
          st = "ai_ready";
        } else if (extract) {
          const exSt = extract.status as string;
          if (exSt === "failed") st = "failed";
          else if (exSt === "scanned_pdf") st = "scanned_pdf";
          else if (exSt === "extracted" || hasBody) st = "extracted";
          else st = "uploaded";
        } else {
          st = hasBody ? "extracted" : (r.pdfUrl ? "uploaded" : "uploaded");
        }
        // Default missing category to INSIGHTS
        const cat = (r.category && VALID_CATS.has(r.category)) ? r.category : "INSIGHTS";
        matrix[cat][st]++;
        matrix[cat].total++;
        totalDocs++;
        if (st === "ai_ready") totalAiReady++;
      }

      for (const cr of allClientReports.filter((cr: any) => !cr.isArchived)) {
        const extract = clientReportExtractMap.get(cr.id);
        const dmAnalysedAt = (cr as any).dmAnalysedAt;
        const hasPdf = !!(cr as any).pdfUrl;
        let st: StatusKey;
        if (dmAnalysedAt) {
          st = "ai_ready";
        } else if (extract) {
          const exSt = extract.status as string;
          if (exSt === "failed") st = "failed";
          else if (exSt === "scanned_pdf") st = "scanned_pdf";
          else if (exSt === "extracted") st = "extracted";
          else st = "uploaded";
        } else {
          // No extract record: same rule as the main list endpoint —
          // PDF present → uploaded (needs extraction); no PDF → metadata-only → extracted
          st = hasPdf ? "uploaded" : "extracted";
        }
        matrix["Client Reports"][st]++;
        matrix["Client Reports"].total++;
        totalDocs++;
        if (st === "ai_ready") totalAiReady++;
      }

      for (const s of allStudies) {
        const hasText = !!(s.description && s.description.length > 10);
        const dmAnalysedAt = (s as any).dmAnalysedAt;
        const st: StatusKey = dmAnalysedAt ? "ai_ready" : hasText ? "extracted" : "uploaded";
        matrix["Studies"][st]++;
        matrix["Studies"].total++;
        totalDocs++;
        if (st === "ai_ready") totalAiReady++;
      }

      for (const md of allMemberDocs) {
        const st: StatusKey = (md as any).isAiReady ? "ai_ready" : (md as any).status ?? "uploaded";
        const validSt = STATUSES.includes(st as any) ? st : "uploaded";
        matrix["Member Uploads"][validSt as StatusKey]++;
        matrix["Member Uploads"].total++;
        totalDocs++;
        if ((md as any).isAiReady) totalAiReady++;
      }

      // Check failures/stuck across all tracked sources (scanned_pdf is a warning state, not "failed")
      const failedDmDocs = dmDocs.filter(d => d.extractionStatus === "failed");
      const failedExtracts = allExtracts.filter(ex =>
        ex.status === "failed" &&
        !pushedReportIds.has(ex.sourceId) // avoid double-counting DM-pushed reports
      );
      const failedMemberDocs = allMemberDocs.filter(md => (md as any).status === "failed");
      const failedDocs = [...failedDmDocs, ...failedExtracts, ...failedMemberDocs];

      const stuckDmDocs = dmDocs.filter(d =>
        d.extractionStatus === "analysing" &&
        (d as any).updatedAt && (now - new Date((d as any).updatedAt).getTime()) > TEN_MIN_MS
      );
      const stuckAnalysing = stuckDmDocs;
      const pushedWithoutReportId = dmDocs.filter(d => d.pushedToLibrary && !d.pushedReportId);

      // Per-company fraction: counts DM client/study docs + allClientReports so the
      // fraction reflects the full canonical corpus shown in the readiness matrix.
      const companyMap = new Map<string, { total: number; aiReady: number }>();
      const addToCompanyMap = (cid: string | null | undefined, isAiReady: boolean) => {
        const key = cid ?? "__none__";
        if (!companyMap.has(key)) companyMap.set(key, { total: 0, aiReady: 0 });
        const entry = companyMap.get(key)!;
        entry.total++;
        if (isAiReady) entry.aiReady++;
      };
      for (const doc of dmDocs.filter(d => d.docType === "client" || d.docType === "study")) {
        addToCompanyMap(doc.companyId, doc.extractionStatus === "ai_ready");
      }
      for (const cr of allClientReports.filter((cr: any) => !cr.isArchived)) {
        // Avoid double-counting DM docs that overlap with client_reports table
        addToCompanyMap((cr as any).companyId, !!(cr as any).dmAnalysedAt);
      }
      for (const s of allStudies) {
        addToCompanyMap((s as any).companyId, !!(s as any).dmAnalysedAt);
      }

      const companyFractions = [...companyMap.entries()]
        .filter(([, v]) => v.total > 0)
        .map(([companyId, v]) => ({
          companyId,
          total: v.total,
          aiReady: v.aiReady,
          pct: Math.round((v.aiReady / v.total) * 100),
        }))
        .sort((a, b) => a.pct - b.pct);

      // Check active registered companies only (exclude soft-deleted / inactive tenants)
      const activeCompanies = allCompanies.filter(c => (c as any).isActive !== false);
      const companiesWithNoReady = activeCompanies.map(c => {
        const entry = companyMap.get(c.id) ?? { total: 0, aiReady: 0 };
        return { companyId: c.id, total: entry.total, aiReady: entry.aiReady, pct: entry.total > 0 ? Math.round(entry.aiReady / entry.total * 100) : 0 };
      }).filter(c => c.aiReady === 0);

      res.json({
        matrix,
        overall: { total: totalDocs, aiReady: totalAiReady },
        checklist: {
          noFailed: { ok: failedDocs.length === 0, count: failedDocs.length, ids: failedDocs.map(d => d.id).slice(0, 10) },
          noStuckAnalysing: { ok: stuckAnalysing.length === 0, count: stuckAnalysing.length, ids: stuckAnalysing.map(d => d.id).slice(0, 10) },
          pushedHaveReportId: { ok: pushedWithoutReportId.length === 0, count: pushedWithoutReportId.length, ids: pushedWithoutReportId.map(d => d.id).slice(0, 10) },
          atLeastOneAiReadyPerCompany: { ok: companiesWithNoReady.length === 0, companiesWithNoReady },
        },
        companyFractions,
      });
    } catch (err: any) {
      console.error("[data-manager] Readiness error:", err);
      res.status(500).json({ error: err?.message ?? "Failed to compute readiness" });
    }
  });

  // Bulk process — sequential extraction/analysis for a category
  app.post("/api/admin/data-manager/bulk-process", requireAdmin, async (req, res) => {
    try {
      const { category, action, docType } = req.body as { category?: string; action: "extract" | "analyse"; docType?: string };
      if (!action) return res.status(400).json({ error: "action is required" });

      const docs = await storage.listDataManagerDocuments();
      const targets = docs.filter(d => {
        if (docType && d.docType !== docType) return false;
        if (category && category !== "ALL") {
          if (d.docType === "trend") {
            // Missing category defaults to INSIGHTS
            const effectiveCat = d.reportCategory || "INSIGHTS";
            if (effectiveCat !== category) return false;
          } else {
            if (d.docType !== docType) return false;
          }
        }
        if (action === "extract") return d.extractionStatus === "uploaded" && !!(d as any).storageKey;
        if (action === "analyse") return (d.extractionStatus === "extracted" || d.extractionStatus === "analysed");
        return false;
      });

      // --- Bulk-extract non-DM sources (library reports and client_reports with pdfUrl) ---
      // These appear in the readiness matrix as "uploaded" but are NOT DM documents,
      // so they must be included explicitly in the extract action.
      const allExtracts = action === "extract" ? await storage.listReportExtracts() : [];
      const extractedSet = new Set(allExtracts.filter(e => e.status === "extracted" || e.status === "ai_ready").map(e => e.sourceId));

      // Library reports with a pdfUrl that lack a successful extract record
      type LibraryExtractTarget = { type: "report"; id: string; storagePath: string; filename: string };
      const libraryExtractTargets: LibraryExtractTarget[] = [];
      if (action === "extract" && (!docType || docType === "trend")) {
        const allReports = await storage.getAllReports();
        for (const r of allReports) {
          if (!(r as any).pdfUrl) continue;
          if (extractedSet.has(r.id)) continue; // already extracted
          if (category && category !== "ALL" && (r as any).category !== category) continue;
          const raw = (r as any).pdfUrl as string;
          let sp = raw; while (sp.startsWith("/api/files/")) sp = sp.slice("/api/files/".length);
          libraryExtractTargets.push({ type: "report", id: r.id, storagePath: sp, filename: sp.split("/").pop() ?? "report.pdf" });
        }
      }

      // Client reports with a pdfUrl that lack a successful extract record
      type ClientExtractTarget = { type: "client_report"; id: string; storagePath: string; filename: string };
      const clientExtractTargets: ClientExtractTarget[] = [];
      if (action === "extract" && (!docType || docType === "client")) {
        const allCrs = await storage.getAllClientReports();
        for (const cr of allCrs) {
          if (!(cr as any).pdfUrl) continue;
          if (extractedSet.has(cr.id)) continue; // already extracted
          if ((cr as any).isArchived) continue;
          const raw = (cr as any).pdfUrl as string;
          let sp = raw; while (sp.startsWith("/api/files/")) sp = sp.slice("/api/files/".length);
          clientExtractTargets.push({ type: "client_report", id: cr.id, storagePath: sp, filename: sp.split("/").pop() ?? "file.pdf" });
        }
      }
      // --- End non-DM extract targets ---

      // Also include library reports (reports table) for the "analyse" action
      // Only when not scoped to client/study docTypes (those are DM-only doc types)
      const libraryReportTargets: Array<{ id: string; title: string; body: string | null }> = [];
      if (action === "analyse" && (!docType || docType === "trend")) {
        const allReports = await storage.getAllReports();
        for (const r of allReports) {
          if ((r as any).isArchived) continue;
          if ((r as any).dmAnalysedAt) continue; // already analysed
          if (category && category !== "ALL" && r.category !== category) continue;
          const hasText = !!(r.body && r.body.length > 10);
          if (!hasText) continue;
          libraryReportTargets.push({ id: r.id, title: r.title, body: r.body });
        }
      }

      // Include client_reports table rows for the "analyse" action (same corpus as matrix)
      const clientReportTargets: Array<{ id: string; title: string; body: string | null }> = [];
      if (action === "analyse" && (!docType || docType === "client")) {
        const [allCrs, allExtracts] = await Promise.all([storage.getAllClientReports(), storage.listReportExtracts()]);
        const crExtractMap = new Map<string, any>();
        for (const ex of allExtracts) {
          if (ex.sourceType === "client_report" && ex.extractedText) crExtractMap.set(ex.sourceId, ex);
        }
        for (const cr of allCrs) {
          if ((cr as any).isArchived) continue;
          if ((cr as any).dmAnalysedAt) continue;
          const ext = crExtractMap.get(cr.id);
          const text = ext?.extractedText ?? (cr as any).description ?? null;
          if (!text || text.length < 50) continue;
          clientReportTargets.push({ id: cr.id, title: (cr as any).title ?? cr.id, body: text });
        }
      }

      // Include studies table rows for the "analyse" action (same corpus as matrix)
      const studyTargets: Array<{ id: string; title: string; body: string | null }> = [];
      if (action === "analyse" && (!docType || docType === "study")) {
        const allSt = await storage.getAllStudies();
        for (const s of allSt) {
          if ((s as any).dmAnalysedAt) continue;
          const text = (s as any).description ?? null;
          if (!text || text.length < 50) continue;
          studyTargets.push({ id: s.id, title: (s as any).title ?? s.id, body: text });
        }
      }

      const totalQueued = targets.length + libraryExtractTargets.length + clientExtractTargets.length + libraryReportTargets.length + clientReportTargets.length + studyTargets.length;
      res.json({ queued: totalQueued, dmCount: targets.length, reportCount: libraryReportTargets.length + clientReportTargets.length + studyTargets.length + libraryExtractTargets.length + clientExtractTargets.length, ids: targets.map(d => d.id) });

      const analyseWithOpenAI = async (id: string, title: string, body: string, updateFn: (parsed: any) => Promise<void>) => {
        try {
          const OpenAI = (await import("openai")).default;
          const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
          const snippet = body.slice(0, 8000);
          const completion = await client.chat.completions.create({
            model: "gpt-4o-mini",
            messages: [{ role: "user", content: `Analyse the following document text and return a JSON object with: "summary" (2-3 sentence summary), "industry" (primary industry), "tags" (5-10 relevant meta tags array). Respond with only valid JSON, no markdown.\n\n${snippet}` }],
            max_completion_tokens: 600,
          });
          const raw = completion.choices[0]?.message?.content ?? "{}";
          let parsed: any = {};
          try { const m = raw.match(/\{[\s\S]*\}/); parsed = JSON.parse(m?.[0] ?? "{}"); } catch { parsed = {}; }
          await updateFn(parsed);
        } catch (e: any) {
          console.error(`[bulk-process] analyse error for ${id}:`, e?.message);
        }
      };

      (async () => {
        const { extractDataManagerDocument } = await import("./data-manager-analysis");
        for (const doc of targets) {
          try {
            if (action === "extract") {
              // Canonical extraction pipeline: PDF / DOCX / PPTX / CSV all handled
              // inside extractDataManagerDocument (via data-manager-extractor + mammoth).
              // Do NOT auto-analyse here — bulk extract stops at "extracted" so the
              // operator can inspect before running AI analysis as a separate step.
              await extractDataManagerDocument(doc.id);
            } else {
              await runDataManagerAnalysis(doc.id);
            }
          } catch (e: any) {
            console.error(`[bulk-process] doc ${doc.id}:`, e?.message);
          }
        }
        // Bulk-extract library reports (reports table) that have pdfUrl but no extract record
        for (const r of libraryExtractTargets) {
          try {
            await extractAndStore(r.type, r.id, r.storagePath, r.filename);
          } catch (e: any) {
            console.error(`[bulk-process] extract library report ${r.id}:`, e?.message);
          }
        }
        // Bulk-extract client_reports that have pdfUrl but no extract record
        for (const cr of clientExtractTargets) {
          try {
            await extractAndStore(cr.type, cr.id, cr.storagePath, cr.filename);
          } catch (e: any) {
            console.error(`[bulk-process] extract client_report ${cr.id}:`, e?.message);
          }
        }
        // Process library reports for "analyse" action
        for (const r of libraryReportTargets) {
          await analyseWithOpenAI(r.id, r.title, r.body ?? "", async (parsed) => {
            await storage.updateReport(r.id, {
              dmAiSummary: parsed.summary ?? null,
              dmAiIndustry: parsed.industry ?? null,
              dmMetaTags: Array.isArray(parsed.tags) ? parsed.tags : [],
              dmAnalysedAt: new Date(),
            } as any);
          });
        }
        // Process client_reports rows for "analyse" action
        for (const cr of clientReportTargets) {
          await analyseWithOpenAI(cr.id, cr.title, cr.body ?? "", async (parsed) => {
            await storage.updateClientReport(cr.id, {
              dmAiSummary: parsed.summary ?? null,
              dmAiIndustry: parsed.industry ?? null,
              dmMetaTags: Array.isArray(parsed.tags) ? parsed.tags : [],
              dmAnalysedAt: new Date(),
            } as any);
          });
        }
        // Process studies rows for "analyse" action
        for (const s of studyTargets) {
          await analyseWithOpenAI(s.id, s.title, s.body ?? "", async (parsed) => {
            await storage.updateStudy(s.id, {
              dmAiSummary: parsed.summary ?? null,
              dmAiIndustry: parsed.industry ?? null,
              dmMetaTags: Array.isArray(parsed.tags) ? parsed.tags : [],
              dmAnalysedAt: new Date(),
            } as any);
          });
        }
      })().catch(console.error);
    } catch (err: any) {
      console.error("[data-manager] Bulk process error:", err);
      res.status(500).json({ error: err?.message ?? "Bulk process failed" });
    }
  });

  // Get single document (with full extracted text)
  app.get("/api/admin/data-manager/:id", requireAdmin, async (req, res) => {
    try {
      const doc = await storage.getDataManagerDocument(req.params.id);
      if (doc) {
        return res.json({ ...doc, storageLocation: await getStorageLocation((doc as any).storageKey), source: "data_manager" });
      }
      // Fallback: check reports table
      const report = await storage.getReport(req.params.id);
      if (report) {
        const extract = await storage.getReportExtract("report", report.id);
        const hasPdf = !!report.pdfUrl;
        const hasBody = !!(report.body && report.body.length > 0);
        const dmAnalysedAt = (report as any).dmAnalysedAt as Date | null | undefined;
        let extractionStatus: string;
        if (hasPdf) {
          if (!extract || extract.status === "pending") extractionStatus = "uploaded";
          else if (extract.status === "failed") extractionStatus = "failed";
          else if (extract.status === "scanned_pdf") extractionStatus = "scanned_pdf";
          else if (extract.status === "extracted" && dmAnalysedAt) extractionStatus = "ai_ready";
          else extractionStatus = "extracted";
        } else if (hasBody) {
          extractionStatus = dmAnalysedAt ? "ai_ready" : "extracted";
        } else {
          extractionStatus = "uploaded";
        }
        const charCount = extract?.extractedText?.length ?? report.body?.length ?? 0;
        const rptGetAccessLevel = (report as any).accessLevel ?? "public";
        const rptGetClientCompanyIds: string[] = (report as any).clientCompanyIds ?? [];
        return res.json({
          id: report.id,
          originalName: report.title,
          friendlyName: null,
          fileType: hasPdf ? "pdf" : "body",
          mimeType: "application/pdf",
          fileSizeBytes: null,
          extractedText: charCount ? extract?.extractedText ?? report.body ?? null : null,
          pageCount: extract?.pageCount ?? null,
          characterCount: charCount || null,
          aiSummary: (report as any).dmAiSummary ?? null,
          detectedIndustry: (report as any).dmAiIndustry ?? null,
          metaTags: (report as any).dmMetaTags ?? null,
          extractionStatus,
          storageLocation: "disk",
          errorMessage: extract?.errorMessage ?? null,
          fileUrl: report.pdfUrl ?? null,
          storageKey: null,
          docType: rptGetAccessLevel === "companyOnly" ? "client" : "trend",
          reportCategory: report.category ?? null,
          companyId: rptGetClientCompanyIds[0] ?? null,
          pushedToLibrary: true,
          pushedReportId: report.id,
          uploadedAt: report.date ? new Date(report.date).toISOString() : new Date().toISOString(),
          extractedAt: extract?.extractedAt?.toISOString() ?? null,
          analysedAt: dmAnalysedAt ? dmAnalysedAt.toISOString() : null,
          source: "report",
        });
      }
      // Fallback: check studies table
      const study = await storage.getStudy(req.params.id);
      if (study) {
        const charCount = (study as any).description?.length ?? 0;
        const hasAnalysis = !!(study as any).dmAnalysedAt;
        return res.json({
          id: study.id,
          originalName: study.title,
          friendlyName: null,
          fileType: "description",
          mimeType: "text/plain",
          fileSizeBytes: null,
          extractedText: charCount ? ((study as any).description ?? null) : null,
          pageCount: null,
          characterCount: charCount || null,
          aiSummary: (study as any).dmAiSummary ?? null,
          detectedIndustry: (study as any).dmAiIndustry ?? null,
          metaTags: (study as any).dmMetaTags ?? null,
          extractionStatus: hasAnalysis ? "ai_ready" : charCount > 0 ? "extracted" : "uploaded",
          storageLocation: "disk",
          errorMessage: null,
          fileUrl: null,
          storageKey: null,
          docType: "study",
          reportCategory: null,
          companyId: study.companyId ?? null,
          pushedToLibrary: true,
          pushedReportId: study.id,
          uploadedAt: (study as any).createdAt ? new Date((study as any).createdAt).toISOString() : new Date().toISOString(),
          extractedAt: null,
          analysedAt: hasAnalysis ? new Date((study as any).dmAnalysedAt).toISOString() : null,
          source: "study",
        });
      }
      // Fallback: check member documents
      const memberDoc = await storage.getMemberDocument(req.params.id);
      if (memberDoc) {
        return res.json({
          id: memberDoc.id,
          originalName: (memberDoc as any).title || memberDoc.filename,
          friendlyName: null,
          fileType: memberDoc.filename.split(".").pop()?.toLowerCase() ?? "pdf",
          mimeType: (memberDoc as any).mimeType ?? "application/octet-stream",
          fileSizeBytes: (memberDoc as any).fileSize ?? null,
          extractedText: null,
          pageCount: null,
          characterCount: null,
          aiSummary: null,
          detectedIndustry: null,
          metaTags: null,
          extractionStatus: memberDoc.isAiReady ? "ai_ready" : "uploaded",
          storageLocation: "disk",
          errorMessage: null,
          fileUrl: (memberDoc as any).fileUrl ?? (memberDoc as any).storagePath ?? null,
          storageKey: null,
          docType: "client",
          reportCategory: null,
          companyId: memberDoc.companyId ?? null,
          pushedToLibrary: false,
          pushedReportId: null,
          uploadedAt: memberDoc.createdAt ? new Date(memberDoc.createdAt).toISOString() : new Date().toISOString(),
          extractedAt: null,
          analysedAt: null,
          source: "member",
        });
      }
      return res.status(404).json({ error: "Not found" });
    } catch (err: any) {
      res.status(500).json({ error: err?.message });
    }
  });

  // Update document metadata (type, company, tags, summary)
  app.patch("/api/admin/data-manager/:id", requireAdmin, async (req, res) => {
    try {
      const doc = await storage.getDataManagerDocument(req.params.id);
      if (doc) {
        const allowed: Record<string, true> = { docType: true, companyId: true, metaTags: true, aiSummary: true, detectedIndustry: true, reportCategory: true, friendlyName: true };
        const updates: Record<string, any> = {};
        for (const key of Object.keys(req.body)) {
          if (allowed[key]) updates[key] = req.body[key];
        }
        if (updates.docType === "trend") updates.companyId = null;
        const updated = await storage.updateDataManagerDocument(req.params.id, updates);
        return res.json(updated);
      }
      // Fallback: handle reports table (update dm AI metadata + company/type assignment)
      const report = await storage.getReport(req.params.id);
      if (report) {
        const allowedRpt = { metaTags: "dmMetaTags", aiSummary: "dmAiSummary", detectedIndustry: "dmAiIndustry" } as Record<string, string>;
        const updates: Record<string, any> = {};
        for (const [key, col] of Object.entries(allowedRpt)) {
          if (key in req.body) updates[col] = req.body[key];
        }
        // Allow updating company association — stored as clientCompanyIds array
        if ("companyId" in req.body) {
          const cid = req.body.companyId;
          updates.clientCompanyIds = cid ? [cid] : [];
        }
        // Allow updating docType → maps to accessLevel
        if ("docType" in req.body) {
          if (req.body.docType === "client") updates.accessLevel = "companyOnly";
          else if (req.body.docType === "trend") { updates.accessLevel = "public"; updates.clientCompanyIds = []; }
        }
        if (Object.keys(updates).length > 0) await storage.updateReport(req.params.id, updates as any);
        return res.json({ ok: true });
      }
      // Fallback: handle studies table (update dm AI metadata)
      const studyForPatch = await storage.getStudy(req.params.id);
      if (studyForPatch) {
        const allowedStudy: Record<string, string> = { metaTags: "dmMetaTags", aiSummary: "dmAiSummary", detectedIndustry: "dmAiIndustry" };
        const updates: Record<string, any> = {};
        for (const [key, col] of Object.entries(allowedStudy)) {
          if (key in req.body) updates[col] = req.body[key];
        }
        if (Object.keys(updates).length > 0) await storage.updateStudy(req.params.id, updates as any);
        return res.json({ ok: true });
      }
      return res.status(404).json({ error: "Not found" });
    } catch (err: any) {
      res.status(500).json({ error: err?.message });
    }
  });

  // Delete document
  app.delete("/api/admin/data-manager/:id", requireAdmin, async (req, res) => {
    try {
      const doc = await storage.getDataManagerDocument(req.params.id);
      if (!doc) return res.status(404).json({ error: "Not found" });
      await storage.deleteDataManagerDocument(req.params.id);
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ error: err?.message });
    }
  });

  // Manual re-analysis: runs the shared helper synchronously and returns updated doc
  app.post("/api/admin/data-manager/:id/analyse", requireAdmin, async (req, res) => {
    try {
      const doc = await storage.getDataManagerDocument(req.params.id);
      if (doc) {
        if (!doc.extractedText) return res.status(400).json({ error: "Document has no extracted text" });
        await runDataManagerAnalysis(req.params.id);
        const updated = await storage.getDataManagerDocument(req.params.id);
        return res.json(updated);
      }
      // Fallback: report analysis (reuse the /reports/:id/analyse logic inline)
      const report = await storage.getReport(req.params.id);
      if (!report) {
        // Fallback: study analysis
        const studyForAnalyse = await storage.getStudy(req.params.id);
        if (!studyForAnalyse) return res.status(404).json({ error: "Not found" });
        const studyText = [studyForAnalyse.title, (studyForAnalyse as any).description].filter(Boolean).join("\n\n");
        if (!studyText || studyText.trim().length < 10) return res.status(422).json({ error: "Study has no usable text content to analyse" });
        const OpenAIStudy = (await import("openai")).default;
        const oaiStudy = new OpenAIStudy({ apiKey: process.env.OPENAI_API_KEY });
        const studySnippet = studyText.slice(0, 6000);
        const studyPrompt = `Analyse the following research study and return a JSON object with these exact fields:\n- "summary": A 2–3 sentence summary.\n- "industry": The primary industry (e.g. "FMCG", "Retail", "Finance", "Healthcare", "Technology", "Beauty & Personal Care", "Food & Beverage", "Fashion", "Automotive", "Media & Entertainment", "Other").\n- "tags": An array of 5–10 short, relevant meta tags.\n\nRespond with only valid JSON, no markdown.\n\nStudy text:\n${studySnippet}`;
        const studyCompletion = await oaiStudy.chat.completions.create({ model: "gpt-4o-mini", messages: [{ role: "user", content: studyPrompt }], max_completion_tokens: 600 });
        const studyRaw = studyCompletion.choices[0]?.message?.content ?? "{}";
        let studyParsed: any = {};
        try { const m = studyRaw.match(/\{[\s\S]*\}/); studyParsed = JSON.parse(m?.[0] ?? "{}"); } catch { studyParsed = {}; }
        await storage.updateStudy(req.params.id, { dmAiSummary: studyParsed.summary ?? null, dmAiIndustry: studyParsed.industry ?? null, dmMetaTags: Array.isArray(studyParsed.tags) ? studyParsed.tags : [], dmAnalysedAt: new Date() } as any);
        return res.json({ ok: true, dmAiSummary: studyParsed.summary, dmAiIndustry: studyParsed.industry, dmMetaTags: studyParsed.tags });
      }
      const extract = await storage.getReportExtract("report", report.id);
      const text = extract?.extractedText ?? [report.title, report.teaser, report.body].filter(Boolean).join("\n\n");
      if (!text || text.trim().length < 10) return res.status(422).json({ error: "Report has no usable text content to analyse" });
      const OpenAI = (await import("openai")).default;
      const oaiClient = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
      const snippet = text.slice(0, 8000);
      const prompt = `Analyse the following report text and return a JSON object with these exact fields:\n- "summary": A 2–3 sentence summary.\n- "industry": The primary industry (e.g. "FMCG", "Retail", "Finance", "Healthcare", "Technology", "Beauty & Personal Care", "Food & Beverage", "Fashion", "Automotive", "Media & Entertainment", "Other").\n- "tags": An array of 5–10 short, relevant meta tags.\n\nRespond with only valid JSON, no markdown.\n\nReport text:\n${snippet}`;
      const completion = await oaiClient.chat.completions.create({ model: "gpt-4o-mini", messages: [{ role: "user", content: prompt }], max_completion_tokens: 600 });
      const raw = completion.choices[0]?.message?.content ?? "{}";
      let parsed: any = {};
      try { const m = raw.match(/\{[\s\S]*\}/); parsed = JSON.parse(m?.[0] ?? "{}"); } catch { parsed = {}; }
      await storage.updateReport(req.params.id, { dmAiSummary: parsed.summary ?? null, dmAiIndustry: parsed.industry ?? null, dmMetaTags: Array.isArray(parsed.tags) ? parsed.tags : [], dmAnalysedAt: new Date() } as any);
      return res.json({ ok: true, dmAiSummary: parsed.summary, dmAiIndustry: parsed.industry, dmMetaTags: parsed.tags });
    } catch (err: any) {
      console.error("[data-manager] Analysis error:", err);
      res.status(500).json({ error: err?.message ?? "Analysis failed" });
    }
  });

  // Re-extract: re-download from storage and attempt text extraction again, then auto-analyse
  app.post("/api/admin/data-manager/:id/re-extract", requireAdmin, async (req, res) => {
    try {
      const { extractDocumentText: extractDocText } = await import("./data-manager-extractor");

      // Check in order: DM doc → client_report → client_report_data_file
      let doc = await storage.getDataManagerDocument(req.params.id);
      if (!doc) {
        // Try client_report (uses the extractAndStore / report_extracts pipeline)
        const clientReport = await storage.getClientReport(req.params.id);
        if (clientReport) {
          if (!clientReport.pdfUrl) return res.status(400).json({ error: "Client report has no PDF URL for re-extraction" });
          const { extractAndStore } = await import("./pdf-extractor");
          // Strip all /api/files/ prefix repetitions so the extractor gets a clean storage key
          let crPath = clientReport.pdfUrl; while (crPath.startsWith("/api/files/")) crPath = crPath.slice("/api/files/".length);
          await extractAndStore("client_report", clientReport.id, crPath, clientReport.title);
          const updatedExtract = await storage.getReportExtract("client_report", clientReport.id);
          return res.json({ id: clientReport.id, source: "client_report", extractionStatus: updatedExtract?.status ?? "extracted" });
        }

        // Try library report (reports table)
        const libraryReport = await storage.getReport(req.params.id);
        if (libraryReport) {
          if (!libraryReport.pdfUrl) {
            // Body-text report: re-commit body to report_extracts
            if (!libraryReport.body || libraryReport.body.trim().length < 10) {
              return res.status(400).json({ error: "This report has no PDF and no body text to extract" });
            }
            const wordCount = libraryReport.body.split(/\s+/).filter(Boolean).length;
            await storage.upsertReportExtract({
              sourceType: "report",
              sourceId: libraryReport.id,
              storagePath: "",
              fileName: libraryReport.title,
              status: "extracted",
              extractedText: libraryReport.body,
              pageCount: null,
              wordCount,
              errorMessage: null,
              extractedAt: new Date(),
              extractionMethod: "text-layer",
            } as any);
            return res.json({ id: libraryReport.id, source: "report", extractionStatus: "extracted" });
          }
          const { extractAndStore: extractAndStoreRpt } = await import("./pdf-extractor");
          // Strip all /api/files/ prefix repetitions so the extractor gets a clean storage key
          let rptPath = libraryReport.pdfUrl; while (rptPath.startsWith("/api/files/")) rptPath = rptPath.slice("/api/files/".length);
          await extractAndStoreRpt("report", libraryReport.id, rptPath, libraryReport.title);
          const updatedExtract = await storage.getReportExtract("report", libraryReport.id);
          const extractionStatus = updatedExtract?.status ?? "extracted";
          if (extractionStatus === "failed") {
            return res.status(422).json({ error: updatedExtract?.errorMessage ?? "Could not extract text — the file may be missing or unreadable.", extractionStatus });
          }
          return res.json({ id: libraryReport.id, source: "report", extractionStatus });
        }

        // Try client_report_data_file
        const dataFile = await storage.getClientReportDataFile(req.params.id);
        if (!dataFile) return res.status(404).json({ error: "Not found" });
        if (!dataFile.fileUrl) return res.status(400).json({ error: "No file URL available for re-extraction" });
        const resp = await fetch(dataFile.fileUrl);
        if (!resp.ok) return res.status(502).json({ error: "Could not fetch file for re-extraction" });
        const buf = Buffer.from(await resp.arrayBuffer());
        const ext = dataFile.filename.split(".").pop()?.toLowerCase() ?? "";
        const result = await extractDocText(buf, ext, dataFile.filename, dataFile.id);
        if (result.text && result.characterCount > 0) {
          const updated = await storage.updateClientReportDataFile(dataFile.id, {
            extractedText: result.text,
            pageCount: result.pageCount ?? null,
          });
          return res.json({ ...updated, source: "data_file", extractionStatus: "extracted" });
        } else {
          return res.status(422).json({ error: result.error ?? "No text could be extracted from this file" });
        }
      }

      if (!(doc as any).storageKey) return res.status(400).json({ error: "No stored file available for re-extraction" });

      // Reset to uploaded state
      await storage.updateDataManagerDocument(req.params.id, {
        extractionStatus: "uploaded",
        errorMessage: null,
        extractedText: null,
      });

      const buffer = await downloadFile((doc as any).storageKey);
      if (!buffer) {
        const updated = await storage.updateDataManagerDocument(req.params.id, {
          extractionStatus: "failed",
          errorMessage: "Could not download file from storage for re-extraction",
        });
        return res.json(updated);
      }

      const result = await extractDocText(buffer, (doc as any).fileType, doc.originalName, doc.id);
      if (result.text && result.characterCount > 0) {
        const extracted = await storage.updateDataManagerDocument(req.params.id, {
          extractedText: result.text,
          pageCount: result.pageCount,
          characterCount: result.characterCount,
          extractionStatus: "extracted",
          extractionMethod: result.extractionMethod,
          extractedAt: new Date(),
          errorMessage: null,
        });
        res.json(extracted);
        // Auto-trigger AI analysis in background
        runDataManagerAnalysis(req.params.id).catch(err =>
          console.error("[data-manager] Background re-analysis error:", err)
        );
      } else {
        const isVisualDoc = ["pdf", "pptx", "ppt"].includes((doc as any).fileType ?? "");
        const updated = await storage.updateDataManagerDocument(req.params.id, {
          extractionStatus: isVisualDoc ? "scanned_pdf" : "failed",
          errorMessage: isVisualDoc
            ? "No text found — this appears to be an image-only or scanned document."
            : (result.error ?? "No text could be extracted"),
        });
        return res.json(updated);
      }
    } catch (err: any) {
      console.error("[data-manager] Re-extract error:", err);
      return res.status(500).json({ error: err?.message ?? "Re-extraction failed" });
    }
  });

  // Push trend document to the Insights Library
  app.post("/api/admin/data-manager/:id/push-to-library", requireAdmin, async (req, res) => {
    try {
      const doc = await storage.getDataManagerDocument(req.params.id);
      if (!doc) return res.status(404).json({ error: "Not found" });
      const pushableStatuses = ["extracted", "analysed", "ai_ready"];
      if (!pushableStatuses.includes(doc.extractionStatus ?? "")) {
        return res.status(400).json({ error: "Document must be extracted before pushing to library" });
      }

      // Determine access level and category based on doc type
      const accessLevel = doc.docType === "trend" ? "member" : "companyOnly";
      const category = doc.docType === "trend"
        ? (doc.reportCategory ?? "Insights")
        : doc.docType === "study"
          ? "Study"
          : (doc.reportCategory ?? "Client Report");

      // Create a report entry in the intelligence library
      const report = await storage.createReport({
        title: (doc.friendlyName || doc.originalName.replace(/\.[^.]+$/, "")).replace(/[-_]/g, " "),
        slug: `dm-${doc.id.slice(0, 8)}-${Date.now()}`,
        category,
        industry: doc.detectedIndustry ?? undefined,
        teaser: doc.aiSummary?.slice(0, 300) ?? "Uploaded via Data Manager",
        body: doc.extractedText ?? "",
        accessLevel,
        status: "published",
        topics: Array.isArray(doc.metaTags) ? doc.metaTags : [],
        industryTag: doc.detectedIndustry ?? undefined,
        themeTags: Array.isArray(doc.metaTags) ? doc.metaTags.slice(0, 5) : [],
        isClientReport: doc.docType !== "trend",
        clientCompanyIds: doc.companyId ? [doc.companyId] : [],
      } as any);

      await storage.updateDataManagerDocument(doc.id, {
        pushedToLibrary: true,
        pushedReportId: report.id,
      });

      res.json({ ok: true, reportId: report.id });
    } catch (err: any) {
      console.error("[data-manager] Push to library error:", err);
      res.status(500).json({ error: err?.message ?? "Failed to push to library" });
    }
  });

  app.delete("/api/admin/data-manager/:id/remove-from-library", requireAdmin, async (req, res) => {
    try {
      const doc = await storage.getDataManagerDocument(req.params.id);
      if (!doc) return res.status(404).json({ error: "Not found" });
      if (!doc.pushedToLibrary) return res.status(400).json({ error: "Document is not in the library" });

      if (doc.pushedReportId) {
        await storage.deleteReport(doc.pushedReportId).catch(() => {});
      }

      await storage.updateDataManagerDocument(doc.id, {
        pushedToLibrary: false,
        pushedReportId: null,
      });

      res.json({ ok: true });
    } catch (err: any) {
      console.error("[data-manager] Remove from library error:", err);
      res.status(500).json({ error: err?.message ?? "Failed to remove from library" });
    }
  });

  // ── Document Links (admin) ─────────────────────────────────────────────────

  app.get("/api/admin/data-manager/:id/links", requireAdmin, async (req, res) => {
    try {
      const linked = await storage.getDocumentLinks(req.params.id);
      res.json(linked.map(d => ({
        id: d.id,
        originalName: d.originalName,
        friendlyName: d.friendlyName ?? null,
        fileType: d.fileType,
        docType: d.docType,
        extractionStatus: d.extractionStatus,
        aiSummary: d.aiSummary ?? null,
        companyId: d.companyId ?? null,
      })));
    } catch (err: any) {
      res.status(500).json({ error: err?.message ?? "Failed" });
    }
  });

  app.post("/api/admin/data-manager/:id/links", requireAdmin, async (req, res) => {
    try {
      const { targetId } = req.body as { targetId?: string };
      if (!targetId) return res.status(400).json({ error: "targetId required" });
      const source = await storage.getDataManagerDocument(req.params.id);
      const target = await storage.getDataManagerDocument(targetId);
      if (!source) return res.status(400).json({ error: "Linking is only supported for Data Manager documents (source not found)" });
      if (!target) return res.status(400).json({ error: "Linking is only supported for Data Manager documents (target not found)" });
      if (source.docType !== target.docType) {
        return res.status(400).json({ error: `Cannot link documents of different types. Both must be the same type (${source.docType}).` });
      }
      await storage.addDocumentLink(req.params.id, targetId);
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ error: err?.message ?? "Failed" });
    }
  });

  app.delete("/api/admin/data-manager/:id/links/:linkedId", requireAdmin, async (req, res) => {
    try {
      await storage.removeDocumentLink(req.params.id, req.params.linkedId);
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ error: err?.message ?? "Failed" });
    }
  });

  // ─── End Data Manager API ──────────────────────────────────────────────────

  const httpServer = createServer(app);

  return httpServer;
}

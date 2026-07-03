/**
 * SCHEMA ADDITIONS
 * ================
 * Add these table definitions to your shared/schema.ts AFTER your existing tables.
 *
 * Prerequisites in schema.ts:
 *   import { pgTable, varchar, text, integer, boolean, timestamp, jsonb, uniqueIndex } from "drizzle-orm/pg-core";
 *   import { sql } from "drizzle-orm";
 *   import { createInsertSchema } from "drizzle-zod";
 *   import { z } from "zod";
 *
 * After adding these, run:  npm run db:push
 */

// ─── Research Assistant Threads ──────────────────────────────────────────────

export const raThreads = pgTable("ra_threads", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull(),
  companyId: varchar("company_id"),
  sources: varchar("sources", { length: 20 }).notNull().default("combined"),
  title: text("title"),
  preview: text("preview"),
  archived: boolean("archived").default(false).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const raMessages = pgTable("ra_messages", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  threadId: varchar("thread_id").notNull(),
  role: varchar("role", { length: 10 }).notNull(),
  content: text("content").notNull(),
  meta: text("meta"),
  tokenCount: integer("token_count").default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// Per-company (or global) Research Assistant settings
export const raSettings = pgTable("ra_settings", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  companyId: varchar("company_id"),               // null = global default
  isEnabled: boolean("is_enabled").notNull().default(true),
  monthlyTokenBudget: integer("monthly_token_budget").notNull().default(100000),
  tokensUsed: integer("tokens_used").notNull().default(0),
  budgetResetAt: timestamp("budget_reset_at"),
  systemPromptOverride: text("system_prompt_override"),
  raTier: varchar("ra_tier"),                     // "STARTER" | "GROWTH" | "SCALE" | "ENTERPRISE" | null
  aiProvider: varchar("ai_provider"),             // "openai" | "anthropic" | "ollama" | null
  aiModel: varchar("ai_model"),                   // e.g. "gpt-4o", "claude-3-5-sonnet-20241022"
  aiApiKey: text("ai_api_key"),                   // per-company key; null = use server env var
  aiBaseUrl: text("ai_base_url"),                 // for Ollama: "http://host:11434"
  maxTokens: integer("max_tokens").notNull().default(7500),
  creditMode: varchar("credit_mode", { length: 20 }).notNull().default("queries"), // "queries" | "tokens" | "usd"
  monthlyQueryBudget: integer("monthly_query_budget").notNull().default(100),
  queriesUsed: integer("queries_used").notNull().default(0),
  enableMyDocs: boolean("enable_my_docs").notNull().default(true),
  showSpend: boolean("show_spend").notNull().default(true),
  showTokensLeft: boolean("show_tokens_left").notNull().default(true),
  showQueriesLeft: boolean("show_queries_left").notNull().default(true),
  nonMemberQueryLimit: integer("non_member_query_limit").notNull().default(25),
  memberQueryLimit: integer("member_query_limit").notNull().default(25),
  queryBudgetOverridden: boolean("query_budget_overridden").notNull().default(false),
  // Context & quality limits
  maxAggregateChars: integer("max_aggregate_chars").notNull().default(300000),
  maxClientReportsInContext: integer("max_client_reports_in_context").notNull().default(6),
  maxStudiesInContext: integer("max_studies_in_context").notNull().default(8),
  maxTrendResultsInContext: integer("max_trend_results_in_context").notNull().default(8),
  maxExtractedTextPerDoc: integer("max_extracted_text_per_doc").notNull().default(6000),
  maxCitationsPerSource: integer("max_citations_per_source").notNull().default(2),
  maxTotalCitations: integer("max_total_citations").notNull().default(6),
  maxChatHistoryExchanges: integer("max_chat_history_exchanges").notNull().default(5),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// Editable system-prompt templates keyed by tier
export const raPromptTemplates = pgTable("ra_prompt_templates", {
  key: varchar("key").primaryKey(),               // "no_reports" | "few_reports" | "good_data" | "default"
  body: text("body").notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// Log of budget-alert notification emails sent to admins
export const raNotificationLog = pgTable("ra_notification_log", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  companyId: varchar("company_id"),
  companyName: text("company_name"),
  pctUsed: integer("pct_used").notNull(),
  tokensUsed: integer("tokens_used").notNull(),
  monthlyTokenBudget: integer("monthly_token_budget").notNull(),
  raTier: varchar("ra_tier"),
  sentAt: timestamp("sent_at").defaultNow().notNull(),
});

export const insertRaThreadSchema = createInsertSchema(raThreads).omit({ id: true, createdAt: true, updatedAt: true });
export const insertRaMessageSchema = createInsertSchema(raMessages).omit({ id: true, createdAt: true });
export const insertRaSettingsSchema = createInsertSchema(raSettings).omit({ id: true, createdAt: true, updatedAt: true });
export const insertRaPromptTemplateSchema = createInsertSchema(raPromptTemplates).omit({ updatedAt: true });
export const insertRaNotificationLogSchema = createInsertSchema(raNotificationLog).omit({ id: true, sentAt: true });

export type InsertRaThread = z.infer<typeof insertRaThreadSchema>;
export type RaThread = typeof raThreads.$inferSelect;
export type InsertRaMessage = z.infer<typeof insertRaMessageSchema>;
export type RaMessage = typeof raMessages.$inferSelect;
export type InsertRaSettings = z.infer<typeof insertRaSettingsSchema>;
export type RaSettings = typeof raSettings.$inferSelect;
export type RaPromptTemplate = typeof raPromptTemplates.$inferSelect;
export type RaNotificationLog = typeof raNotificationLog.$inferSelect;

// ── PDF text extraction cache ──────────────────────────────────────────────────
// Stores extracted text from uploaded PDFs/PPTX files so the AI query handler
// can inject report content without re-downloading from object storage on every query.
export const reportExtracts = pgTable("report_extracts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  sourceType: varchar("source_type", { length: 20 }).notNull(), // "report" | "client_report"
  sourceId: varchar("source_id").notNull(),
  fileName: text("file_name").notNull().default(""),
  storagePath: text("storage_path").notNull().default(""),
  pageCount: integer("page_count"),
  wordCount: integer("word_count"),
  extractedText: text("extracted_text"),
  status: varchar("status", { length: 20 }).notNull().default("pending"), // "pending" | "extracted" | "failed"
  extractionMethod: varchar("extraction_method", { length: 20 }), // "text-layer" | "vision" | null
  errorMessage: text("error_message"),
  extractedAt: timestamp("extracted_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertReportExtractSchema = createInsertSchema(reportExtracts).omit({ id: true, createdAt: true });
export type InsertReportExtract = z.infer<typeof insertReportExtractSchema>;
export type ReportExtract = typeof reportExtracts.$inferSelect;

// ── Data Manager Documents ─────────────────────────────────────────────────────
// Purpose-built pipeline for uploading, extracting, AI-analysing, and serving
// documents as LLM context. Text stored directly in PostgreSQL.
// Status progression: uploaded → extracted → analysed → ai_ready
export const dataManagerDocuments = pgTable("data_manager_documents", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  originalName: text("original_name").notNull(),
  friendlyName: text("friendly_name"),
  fileType: varchar("file_type", { length: 10 }).notNull(), // "pdf" | "pptx" | "docx" | "csv"
  mimeType: text("mime_type").notNull(),
  fileSizeBytes: integer("file_size_bytes"),
  extractedText: text("extracted_text"),
  pageCount: integer("page_count"),
  characterCount: integer("character_count"),
  aiSummary: text("ai_summary"),
  detectedIndustry: text("detected_industry"),
  metaTags: jsonb("meta_tags").$type<string[]>().default([]),
  extractionStatus: varchar("extraction_status", { length: 20 }).notNull().default("uploaded"),
  // "uploaded" | "extracted" | "analysed" | "ai_ready" | "failed"
  extractionMethod: varchar("extraction_method", { length: 20 }), // "text-layer" | "vision" | null
  aiReady: boolean("ai_ready").notNull().default(false),
  errorMessage: text("error_message"),
  fileUrl: text("file_url"),
  storageKey: text("storage_key"),
  docType: varchar("doc_type", { length: 10 }).notNull().default("trend"), // "trend" | "client" | "study"
  reportCategory: varchar("report_category", { length: 20 }), // "IRL" | "INSIGHTS" | "LAUNCH" | "INSIDE"
  companyId: varchar("company_id"),  // null = trend (available to all); set = client-only
  pushedToLibrary: boolean("pushed_to_library").notNull().default(false),
  pushedReportId: varchar("pushed_report_id"),
  uploadedAt: timestamp("uploaded_at").defaultNow().notNull(),
  extractedAt: timestamp("extracted_at"),
  analysedAt: timestamp("analysed_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertDataManagerDocumentSchema = createInsertSchema(dataManagerDocuments).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  uploadedAt: true,
}).extend({
  originalName: z.string().min(1),
  fileType: z.string().min(1),
  mimeType: z.string().min(1),
  docType: z.enum(["trend", "client", "study"]).default("trend"),
  extractionStatus: z.enum(["uploaded", "extracted", "analysing", "analysed", "ai_ready", "failed", "scanned_pdf"]).default("uploaded"),
});

export type InsertDataManagerDocument = z.infer<typeof insertDataManagerDocumentSchema>;
export type DataManagerDocument = typeof dataManagerDocuments.$inferSelect;

// ── Member Documents ──────────────────────────────────────────────────────────
// Self-service document library for members. Members upload PDFs, DOCX, and CSV
// files which are processed via the same extraction pipeline as the Data Manager
// and made available as AI context in Research Assistant — strictly company-scoped.
// Status progression: pending → extracting → extracted → analysing → ai_ready | failed
export const memberDocuments = pgTable("member_documents", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  companyId: varchar("company_id").notNull(),
  userId: varchar("user_id").notNull(),
  title: text("title").notNull(),
  filename: text("filename").notNull(),
  fileSize: integer("file_size"),
  mimeType: text("mime_type").notNull(),
  storagePath: text("storage_path").notNull(),
  extractedText: text("extracted_text"),
  pageCount: integer("page_count"),
  extractionMethod: varchar("extraction_method", { length: 20 }),
  aiSummary: text("ai_summary"),
  aiTags: text("ai_tags").array().default([]),
  status: varchar("status", { length: 20 }).notNull().default("pending"),
  isAiReady: boolean("is_ai_ready").notNull().default(false),
  errorMessage: text("error_message"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertMemberDocumentSchema = createInsertSchema(memberDocuments).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
}).extend({
  title: z.string().min(1),
  filename: z.string().min(1),
  mimeType: z.string().min(1),
  status: z.enum(["pending", "extracting", "extracted", "analysing", "ai_ready", "failed"]).default("pending"),
});

export type InsertMemberDocument = z.infer<typeof insertMemberDocumentSchema>;
export type MemberDocument = typeof memberDocuments.$inferSelect;

// ── Document Links ─────────────────────────────────────────────────────────────
// Many-to-many junction table for linking Data Manager documents together.
// Stored symmetrically: adding A→B also inserts B→A so queries are O(1).
export const documentLinks = pgTable("document_links", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  sourceDocId: varchar("source_doc_id").notNull().references(() => dataManagerDocuments.id, { onDelete: "cascade" }),
  targetDocId: varchar("target_doc_id").notNull().references(() => dataManagerDocuments.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => ({
  uniqPair: uniqueIndex("document_links_pair_idx").on(t.sourceDocId, t.targetDocId),
}));

export const insertDocumentLinkSchema = createInsertSchema(documentLinks).omit({ id: true, createdAt: true });
export type InsertDocumentLink = z.infer<typeof insertDocumentLinkSchema>;
export type DocumentLink = typeof documentLinks.$inferSelect;

// ── reports table: new columns ─────────────────────────────────────────────────
// Add these columns to your existing `reports` pgTable definition:
//
//   dmAvailable: boolean("dm_available").notNull().default(true),
//   dmAnalysedAt: timestamp("dm_analysed_at"),
//   dmAiSummary: text("dm_ai_summary"),
//   dmAiIndustry: text("dm_ai_industry"),
//   dmMetaTags: jsonb("dm_meta_tags").$type<string[]>().default([]),
//
// These columns are also needed on `clientReports` / `studies` tables if you
// plan to use the Data Manager analysis pipeline on those record types.

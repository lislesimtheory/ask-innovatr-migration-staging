import { useMemo, useEffect, useState, useCallback } from "react";
import { logActivity } from "@/lib/activityLogger";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Search, ArrowRight, ArrowLeft, ChevronDown, ChevronUp, Lock, Building2, Grid3x3, List, RefreshCw, Loader2, Crown, Clock, MessageSquarePlus, TrendingUp, LogIn, UserPlus, CheckCircle2, Sparkles, ListChecks, AlertCircle } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import PortalLayout from "./PortalLayout";
import { LoginDialog } from "@/components/LoginDialog";
import { PortalBreadcrumbs } from "@/components/portal/PortalBreadcrumbs";
import { Link, useLocation } from "wouter";
import { useAuth } from "@/contexts/AuthContext";
import { useScrollRestoration } from "@/hooks/use-scroll-restoration";
import { useUrlFilters } from "@/hooks/use-url-filters";
import { 
  isFreeContent, 
  getEffectiveAccessLevel
} from "@shared/access";
import insightsCover1 from "@assets/category-insights.webp";
import insightsCover2 from "@assets/category-insights-2.webp";
import insightsCover3 from "@assets/category-insights-3.webp";
import launchCover1 from "@assets/category-launch.webp";
import launchCover2 from "@assets/category-launch-2.webp";
import launchCover3 from "@assets/category-launch-3.webp";
import insideCover1 from "@assets/category-inside.webp";
import insideCover2 from "@assets/category-inside-2.webp";
import insideCover3 from "@assets/category-inside-3.webp";
import irlCover1 from "@assets/category-irl.webp";
import irlCover2 from "@assets/category-irl-2.webp";
import irlCover3 from "@assets/category-irl-3.webp";
import foodCover from "@assets/industry-food.webp";
import beveragesCover from "@assets/industry-beverages.webp";
import alcoholCover from "@assets/industry-alcohol.webp";
import financialCover from "@assets/industry-financial.webp";
import fmcgCover from "@assets/industry-fmcg.webp";
import beautyCover from "@assets/industry-beauty.webp";

const categoryCoverVariations: Record<string, string[]> = {
  insights: [insightsCover1, insightsCover2, insightsCover3],
  irl: [irlCover1, irlCover2, irlCover3],
  inside: [insideCover1, insideCover2, insideCover3],
  launch: [launchCover1, launchCover2, launchCover3],
};

const industryCoverImages: Record<string, string> = {
  food: foodCover,
  beverages: beveragesCover,
  alcohol: alcoholCover,
  financial: financialCover,
  fmcgs: fmcgCover,
  beauty: beautyCover,
};

function normalizeCategoryKey(category: string): string {
  const normalized = category.toLowerCase().trim().replace("innovatr ", "");
  return normalized;
}

function getCoverImage(category: string, industry?: string, reportId?: number): string {
  if (industry) {
    const industryKey = industry.toLowerCase().trim();
    if (industryCoverImages[industryKey]) {
      return industryCoverImages[industryKey];
    }
  }
  const key = normalizeCategoryKey(category);
  const variations = categoryCoverVariations[key] || categoryCoverVariations.insights;
  const variationIndex = (reportId || 0) % variations.length;
  return variations[variationIndex];
}

const categoryColors: Record<string, { bg: string; text: string }> = {
  insights: { bg: "bg-blue-50", text: "text-[#5B6EF7]" },
  launch: { bg: "bg-orange-50", text: "text-orange-700" },
  inside: { bg: "bg-violet-50", text: "text-violet-700" },
  irl: { bg: "bg-rose-50", text: "text-rose-700" },
};

const REPORT_REQUEST_INDUSTRIES = [
  "Food",
  "Beverages",
  "Alcohol",
  "Financial",
  "FMCGs",
  "Beauty",
  "Retail",
  "Technology",
  "Other",
] as const;

function getCategoryStyle(category: string) {
  const key = normalizeCategoryKey(category);
  return categoryColors[key] || categoryColors.insights;
}


interface Report {
  id: number | string;
  category: string;
  series?: string;
  displayCategories?: string[];
  industry: string;
  date: string;
  publishDate?: string;
  status?: "live" | "scheduled" | "draft" | "published";
  title: string;
  teaser: string;
  slug: string;
  coverImage: string;
  pdfPath: string | null;
  hasDownload?: boolean;
  videoPaths?: string[];
  tags: string[];
  isNew: boolean;
  isFeatured?: boolean;
  access?: "free" | "members";
  accessLevel?: string;
  allowedTiers?: string[];
  creditType?: string;
  creditCost?: number;
  clientCompanyIds?: string[];
  isClientReport?: boolean;
  content?: {
    intro: string;
    sections: { heading: string; body: string }[];
  };
}

function getAccessIndicator(report: Report, userTier?: string, isLoggedIn?: boolean, userCompanyId?: string, hasPaidSeatAccess?: boolean) {
  // Company-only reports show a building icon
  if (report.isClientReport) {
    return (
      <div className="absolute top-2 right-2 bg-background/90 rounded-full p-1.5 shadow-sm" title="Your organization">
        <Building2 className="w-3.5 h-3.5 text-emerald-600" />
      </div>
    );
  }
  
  // Users with paid seat access (paid seats + admins) have full access - no lock indicators
  if (hasPaidSeatAccess) {
    return null; // No locks for paid seat holders
  }
  
  // Logged-in FREE tier members: all content is locked (show lock on every report)
  if (isLoggedIn) {
    return (
      <div className="absolute top-2 right-2 rounded-full p-1.5" style={{ background: 'rgba(85,102,238,0.12)', backdropFilter: 'blur(4px)' }} title="Members only">
        <Lock className="w-3.5 h-3.5" style={{ color: '#5566EE' }} />
      </div>
    );
  }

  // Not logged in: only show lock for non-public content
  const effectiveAccess = getEffectiveAccessLevel({
    slug: report.slug,
    title: report.title,
    category: report.category,
    accessLevel: report.accessLevel
  });
  
  if (effectiveAccess === "PUBLIC") {
    return null;
  }
  
  return (
    <div className="absolute top-2 right-2 rounded-full p-1.5" style={{ background: 'rgba(85,102,238,0.12)', backdropFilter: 'blur(4px)' }} title="Members only">
      <Lock className="w-3.5 h-3.5" style={{ color: '#5566EE' }} />
    </div>
  );
}

interface TeaseModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  report: Report | null;
  isLoggedIn: boolean;
}

function TeaseModal({ open, onOpenChange, report, isLoggedIn }: TeaseModalProps) {
  const [, setLocation] = useLocation();
  
  if (!report) return null;
  
  const categoryStyle = getCategoryStyle(report.category);
  const coverImage = report.coverImage || getCoverImage(report.category, report.industry, typeof report.id === 'number' ? report.id : parseInt(String(report.id)) || 0);
  
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <div className="relative h-32 -mx-6 -mt-6 mb-4 overflow-hidden rounded-t-lg">
            <img
              src={coverImage}
              alt={report.title}
              className="w-full h-full object-cover"
              onError={(e) => {
                const img = e.target as HTMLImageElement;
                const fb = getCoverImage(report.category, report.industry, typeof report.id === "number" ? report.id : parseInt(String(report.id)) || 0);
                if (img.src !== fb) { img.src = fb; }
                img.onerror = null;
              }}
            />
            <div className="absolute inset-0 bg-gradient-to-t from-background/80 to-transparent" />
            <Badge 
              className={`absolute bottom-3 left-4 ${categoryStyle.bg} ${categoryStyle.text} text-xs font-medium px-2.5 py-1 border-0`}
            >
              {report.category}
            </Badge>
          </div>
          <DialogTitle 
            className="text-xl font-bold"
            style={{ fontFamily: 'DM Serif Display, serif' }}
          >
            {report.title}
          </DialogTitle>
          <DialogDescription className="text-sm text-muted-foreground mt-2">
            {report.teaser}
          </DialogDescription>
        </DialogHeader>
        
        <div className="bg-muted/50 rounded-lg p-4 mt-4">
          <div className="flex items-center gap-3 mb-3">
            <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center">
              <Crown className="w-5 h-5 text-primary" />
            </div>
            <div>
              <p className="font-semibold text-foreground">Members Only Content</p>
              <p className="text-xs text-muted-foreground">Upgrade to unlock full access</p>
            </div>
          </div>
          <p className="text-sm text-muted-foreground mb-4">
            This report is available for Innovatr members. Upgrade to Starter or above to unlock it and get access to our full library of insights.
          </p>
          <div className="flex gap-2">
            {!isLoggedIn && (
              <Button 
                variant="outline" 
                className="flex-1"
                onClick={() => {
                  onOpenChange(false);
                  setLocation("/login");
                }}
                data-testid="button-tease-login"
              >
                Sign In
              </Button>
            )}
            <Button 
              className="flex-1"
              onClick={() => {
                onOpenChange(false);
                setLocation("/portal/credits");
              }}
              data-testid="button-tease-upgrade"
            >
              {isLoggedIn ? "View Membership Options" : "Become a Member"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ReportCard({ report, userTier, isLoggedIn, userCompanyId, isPaidSeat, onLockedClick }: { report: Report; userTier?: string; isLoggedIn?: boolean; userCompanyId?: string; isPaidSeat?: boolean; onLockedClick?: (report: Report) => void }) {
  const [, setLocation] = useLocation();
  const formattedDate = new Date(report.date).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  });

  const categoryStyle = getCategoryStyle(report.category);
  const coverImage = report.coverImage || getCoverImage(report.category, report.industry, typeof report.id === 'number' ? report.id : parseInt(String(report.id)) || 0);
  const accessIndicator = getAccessIndicator(report, userTier, isLoggedIn, userCompanyId, isPaidSeat);
  
  const isPublicContent = isFreeContent({
    slug: report.slug,
    title: report.title,
    category: report.category,
    accessLevel: report.accessLevel
  });
  
  // Logged-in users must have a paid seat for ALL content
  // Non-logged-in users can freely access public/free content
  const isLocked = isLoggedIn ? !isPaidSeat : !isPublicContent;
  
  const isPublicWithPdf = !isLocked && isPublicContent && report.pdfPath;
  const ctaText = isLocked ? "Members only" : (isPublicWithPdf ? "Download full report" : "Read full issue");

  const handleClick = (e: React.MouseEvent) => {
    if (isLocked && onLockedClick) {
      e.preventDefault();
      onLockedClick(report);
    } else {
      setLocation(`/portal/explore/insights/${report.slug}`);
    }
  };

  return (
    <article 
      onClick={handleClick}
      className="group portal-card-lg cursor-pointer overflow-hidden flex flex-col h-full"
      data-testid={`report-card-${report.id}`}
    >
      <div className="p-4 pb-0">
        <div className="flex items-center gap-2 mb-3 flex-wrap">
          <Badge 
            className={`${categoryStyle.bg} ${categoryStyle.text} text-xs font-medium px-2.5 py-1 border-0`}
          >
            {report.category}
          </Badge>
          <Badge 
            variant="secondary"
            className="text-xs px-2.5 py-1 bg-muted text-muted-foreground"
          >
            {report.category.toLowerCase() === "inside" ? "Products" : report.industry}
          </Badge>
          {isLocked && (
            <Badge 
              variant="outline"
              className="text-xs px-2 py-1 border-muted-foreground/50 text-muted-foreground"
            >
              <Lock className="w-3 h-3 mr-1" />
              Members
            </Badge>
          )}
          {report.isNew && (
            <Badge 
              className="text-white text-xs font-medium px-2 py-1"
              style={{ backgroundColor: '#5B6EF7' }}
              data-testid={`badge-new-${report.id}`}
            >
              NEW
            </Badge>
          )}
          {report.isFeatured && (
            <Badge
              className="text-white text-xs font-medium px-2 py-1"
              style={{ backgroundColor: '#E8503A' }}
              data-testid={`badge-recommended-${report.id}`}
            >
              Recommended
            </Badge>
          )}
        </div>
      </div>

      <div className="relative h-56 mx-4 rounded-lg overflow-hidden">
        <img
          src={coverImage}
          alt={report.category}
          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
          onError={(e) => {
            const img = e.target as HTMLImageElement;
            const fb = getCoverImage(report.category, report.industry, typeof report.id === "number" ? report.id : parseInt(String(report.id)) || 0);
            if (img.src !== fb) { img.src = fb; }
            img.onerror = null;
          }}
        />
        {accessIndicator}
      </div>
      
      <div className="p-4 flex flex-col flex-1">
        <h3 
          className="font-serif text-xl leading-tight mb-2 text-foreground group-hover:text-[#5B6EF7] transition-colors line-clamp-2"
          style={{ fontFamily: 'DM Serif Display, serif' }}
        >
          {report.title}
        </h3>
        
        <p className="text-sm text-muted-foreground leading-relaxed line-clamp-2 mb-4 flex-1">
          {report.teaser}
        </p>
        
        <div className="flex flex-wrap gap-1.5 mb-4">
          {report.tags.slice(0, 2).map((tag, index) => (
            <Badge 
              key={index} 
              variant="secondary" 
              className="text-xs px-2 py-0.5 bg-muted text-muted-foreground hover:bg-muted/80"
            >
              {tag}
            </Badge>
          ))}
        </div>
        
        <div className="flex items-center justify-between pt-3 border-t border-border gap-2">
          <span className="text-sm text-muted-foreground flex items-center gap-1.5">
            {formattedDate}
            <span className="text-muted-foreground/60">·</span>
            <Clock className="w-3.5 h-3.5 text-muted-foreground/60" />
            <span className="text-muted-foreground/60">{Math.max(2, Math.ceil((report.teaser?.length || 0) / 500))} min read</span>
          </span>
          <div 
            className="flex items-center gap-1 text-sm font-medium transition-colors flex-shrink-0"
            style={{ color: isLocked ? 'var(--muted-foreground)' : '#5B6EF7' }}
          >
            <span>{ctaText}</span>
            {isLocked ? (
              <Lock className="w-4 h-4" />
            ) : (
              <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" />
            )}
          </div>
        </div>
      </div>
    </article>
  );
}

interface TrendInsight {
  headline: string;
  summary: string;
  keyPoints?: string[];
  reportId?: string;
  reportTitle?: string;
  reportSeries?: string;
  reportSlug?: string;
  pdfAvailable?: boolean;
}

export default function TrendsInsights() {
  const { filters, setFilters, clearFilters } = useUrlFilters();
  const [reports, setReports] = useState<Report[]>([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState(false);
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [refreshing, setRefreshing] = useState(false);
  const [teaseModalOpen, setTeaseModalOpen] = useState(false);
  const [teaseReport, setTeaseReport] = useState<Report | null>(null);
  const [requestModalOpen, setRequestModalOpen] = useState(false);
  const [requestForm, setRequestForm] = useState({ name: "", email: "", industry: "", topic: "", reason: "" });
  const [requestSubmitting, setRequestSubmitting] = useState(false);
  const [, navigate] = useLocation();
  const [loginDialogOpen, setLoginDialogOpen] = useState(false);
  const [loginDialogSignup, setLoginDialogSignup] = useState(false);
  const [loginDialogReturnTo, setLoginDialogReturnTo] = useState<string | undefined>(undefined);
  const [recReasons, setRecReasons] = useState<Record<string, string>>({});
  const { user, isAdmin, hasPaidSeatAccess, isAuthenticated, isPaidMember, activeCompany } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const userTier = user?.membershipTier;
  const userCompanyId = user?.companyId;
  const userIsPaidSeat = hasPaidSeatAccess;

  useEffect(() => {
    if (!loading && reports.length > 0) {
      fetch("/api/trends/mark-seen", { method: "POST", credentials: "include" })
        .then(() => queryClient.invalidateQueries({ queryKey: ["/api/trends/has-new"] }))
        .catch(() => {});
    }
  }, [loading, reports.length, queryClient]);
  
  const handleLockedClick = (report: Report) => {
    if (!isAuthenticated) {
      setLoginDialogReturnTo(`/portal/explore/insights/${report.slug}`);
      setLoginDialogSignup(true);
      setLoginDialogOpen(true);
    } else {
      setTeaseReport(report);
      setTeaseModalOpen(true);
    }
  };
  
  const handleUnlockedClick = (report: Report) => {
    navigate(`/portal/explore/insights/${report.slug}`);
  };

  const handleRequestSubmit = async () => {
    if (!requestForm.name || !requestForm.email || !requestForm.industry || !requestForm.topic || !requestForm.reason) {
      toast({ title: "Please fill in all fields", variant: "destructive" });
      return;
    }
    try {
      setRequestSubmitting(true);
      const res = await fetch("/api/report-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          ...requestForm,
          companyName: activeCompany?.name || user?.company || undefined,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.error || "Failed to submit request");
      }
      toast({ title: "Request submitted", description: "We'll review your request and get back to you." });
      setRequestModalOpen(false);
      setRequestForm({ name: "", email: "", industry: "", topic: "", reason: "" });
    } catch (err) {
      toast({ title: "Something went wrong", description: err instanceof Error ? err.message : "Please try again later.", variant: "destructive" });
    } finally {
      setRequestSubmitting(false);
    }
  };

  const openRequestModal = () => {
    if (user) {
      setRequestForm(prev => ({
        ...prev,
        name: prev.name || user.name || "",
        email: prev.email || user.email || "",
      }));
    }
    setRequestModalOpen(true);
  };
  
  useEffect(() => {
    logActivity("view_trends");
  }, []);

  useScrollRestoration("trends-insights");
  
  const fetchReports = useCallback(async () => {
    try {
      setLoading(true);
      setFetchError(false);
      const res = await fetch("/api/member/reports");
      if (res.ok) {
        const data = await res.json();
        const formattedReports = data.map((r: any) => ({
          ...r,
          coverImage: r.coverImageUrl || getCoverImage(r.category, r.industry, r.id),
          pdfPath: r.pdfUrl,
          tags: r.topics || [],
          isNew: false,
        }));
        setReports(formattedReports);
      } else {
        setFetchError(true);
      }
    } catch (error) {
      setFetchError(true);
    } finally {
      setLoading(false);
    }
  }, []);
  
  const handleRefresh = () => {
    setRefreshing(true);
    fetchReports().finally(() => setRefreshing(false));
  };

  useEffect(() => {
    fetchReports();
  }, [fetchReports]);

  const { data: companyData } = useQuery<{ industry?: string }>({
    queryKey: ['/api/member/company', user?.companyId],
    queryFn: async () => {
      const response = await fetch('/api/member/company');
      if (!response.ok) return null;
      return response.json();
    },
    enabled: !!user?.companyId,
  });
  const companyIndustry = companyData?.industry || null;

  const filteredAndSortedReports = useMemo(() => {
    let filtered = reports.filter((report) => {
      if (report.isClientReport) return false;
      // Only show live reports to public users (status must be "live" or undefined for backwards compatibility)
      const isLive = !report.status || report.status === "live" || report.status === "published";
      if (!isLive) return false;
      
      const searchLower = filters.search.toLowerCase();
      const matchesSearch = 
        report.title.toLowerCase().includes(searchLower) ||
        report.teaser.toLowerCase().includes(searchLower) ||
        (report.tags || []).some(tag => tag.toLowerCase().includes(searchLower));
      const matchesCategory = filters.category === "all" || 
        report.category.toLowerCase() === filters.category.toLowerCase();
      
      const matchesIndustry = (() => {
        if (filters.industry === "all") return true;
        // "My Industry" — fuzzy match against the logged-in company's industry
        if (filters.industry === "__my_industry__") {
          if (!companyIndustry) return true;
          const ci = companyIndustry.toLowerCase().trim();
          const ri = (report.industry || "").toLowerCase().trim();
          if (!ri) return false;
          return ri.includes(ci) || ci.includes(ri);
        }
        // "General Market" — cross-industry / no specific vertical
        if (filters.industry === "__general__") {
          const ri = (report.industry || "").toLowerCase().trim();
          return !ri || ri === "general" || ri.includes("cross") || ri.includes("general");
        }
        // Exact match from the dropdown
        return !!(report.industry && report.industry.toLowerCase() === filters.industry.toLowerCase());
      })();
      
      const isReportFree = isFreeContent({
        slug: report.slug,
        title: report.title,
        category: report.category,
        accessLevel: report.accessLevel
      });
      
      let matchesAccess = true;
      if (filters.access === "free") {
        matchesAccess = isReportFree;
      } else if (filters.access === "members") {
        matchesAccess = !isReportFree;
      }
      
      return matchesSearch && matchesCategory && matchesIndustry && matchesAccess;
    });

    return filtered.sort((a, b) => {
      switch (filters.sort) {
        case "newest":
          return new Date(b.date).getTime() - new Date(a.date).getTime();
        case "oldest":
          return new Date(a.date).getTime() - new Date(b.date).getTime();
        case "atoz":
          return a.title.localeCompare(b.title);
        default:
          return 0;
      }
    });
  }, [filters.search, filters.category, filters.industry, filters.sort, filters.access, reports, companyIndustry]);

  const displayedReports = filters.showAll ? filteredAndSortedReports : filteredAndSortedReports.slice(0, 6);
  const hasMoreReports = filteredAndSortedReports.length > 6;

  const [expandedInsightIdx, setExpandedInsightIdx] = useState<number | null>(null);

  const {
    data: trendInsightsData,
    isLoading: insightsLoading,
    refetch: refetchInsights,
    isFetching: insightsFetching,
  } = useQuery<{ insights: TrendInsight[]; generatedAt?: string }>({
    queryKey: ["/api/member/trend-insights", user?.companyId],
    queryFn: async () => {
      const r = await fetch("/api/member/trend-insights", { credentials: "include" });
      if (!r.ok) return { insights: [] };
      return r.json();
    },
    enabled: !!user,
    staleTime: 25 * 60 * 1000, // 25 min — slightly less than server-side 30 min cache
    gcTime: 30 * 60 * 1000,
  });

  const trendInsights = trendInsightsData?.insights ?? [];

  const recommendedReports = useMemo(() => {
    if (!reports.length || !user) return [];
    const count = 3;
    const newest = [...reports].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    if (newest.length <= count) return newest;

    const matchesIndustry = (r: Report) => {
      if (!companyIndustry) return false;
      const matchLower = companyIndustry.toLowerCase().trim();
      if (!matchLower) return false;
      const ri = r.industry?.toLowerCase().trim() || "";
      if (!ri) return false;
      if (ri === matchLower || ri.includes(matchLower) || matchLower.includes(ri)) return true;
      const displayCats = r.displayCategories || [];
      return displayCats.some(cat => cat.toLowerCase().trim() === matchLower);
    };

    const getIndustryKey = (r: Report) => (r.industry?.toLowerCase().trim() || "general");
    const getCategoryKey = (r: Report) => (r.category?.toLowerCase().trim() || "insights");

    const industryRelevant = newest.filter(matchesIndustry);
    const crossIndustry = newest.filter(r => !matchesIndustry(r));

    const selected: Report[] = [];
    const usedIndustries = new Set<string>();
    const usedCategories = new Set<string>();

    if (industryRelevant.length > 0) {
      selected.push(industryRelevant[0]);
      usedIndustries.add(getIndustryKey(industryRelevant[0]));
      usedCategories.add(getCategoryKey(industryRelevant[0]));
    }

    for (const report of crossIndustry) {
      if (selected.length >= count) break;
      if (selected.some(s => s.id === report.id)) continue;
      const indKey = getIndustryKey(report);
      const catKey = getCategoryKey(report);
      if (!usedIndustries.has(indKey) && !usedCategories.has(catKey)) {
        selected.push(report);
        usedIndustries.add(indKey);
        usedCategories.add(catKey);
      }
    }

    if (selected.length < count) {
      for (const report of crossIndustry) {
        if (selected.length >= count) break;
        if (selected.some(s => s.id === report.id)) continue;
        const indKey = getIndustryKey(report);
        if (!usedIndustries.has(indKey)) {
          selected.push(report);
          usedIndustries.add(indKey);
          usedCategories.add(getCategoryKey(report));
        }
      }
    }

    if (selected.length < count) {
      for (const report of newest) {
        if (selected.length >= count) break;
        if (!selected.some(s => s.id === report.id)) {
          selected.push(report);
        }
      }
    }

    return selected;
  }, [reports, companyIndustry, user]);

  const recommendedIds = useMemo(() => new Set(recommendedReports.map(r => String(r.id))), [recommendedReports]);

  useEffect(() => {
    if (!user) return;
    const featuredInList = reports.filter(r => r.isFeatured || recommendedIds.has(String(r.id)));
    if (!featuredInList.length) return;
    const toFetch = featuredInList.filter(r => !recReasons[String(r.id)]);
    if (!toFetch.length) return;
    const payload = toFetch.map(r => ({ id: String(r.id), title: r.title, category: r.category, teaser: r.teaser, industry: r.industry }));
    fetch("/api/member/reports/recommendation-reasons", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reports: payload, companyIndustry }),
    })
      .then(r => r.ok ? r.json() : null)
      .then(data => { if (data?.reasons) setRecReasons(prev => ({ ...prev, ...data.reasons })); })
      .catch(() => {});
  }, [recommendedIds, reports, companyIndustry, user]);

  if (!isAuthenticated) {
    return (
      <div className="min-h-screen" style={{ background: '#FAF9F7' }}>
        <div style={{ padding: '16px 24px' }}>
          <a
            href="/"
            data-testid="link-back-home"
            style={{
              fontFamily: '"DM Sans", sans-serif',
              fontSize: 14,
              fontWeight: 600,
              color: '#1D1D1F',
              textDecoration: 'none',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '8px 16px',
              borderRadius: 8,
              border: '1.5px solid rgba(29,29,31,0.12)',
              transition: 'background 0.2s ease',
            }}
            onMouseEnter={(e) => { e.currentTarget.style.background = 'rgba(29,29,31,0.04)'; }}
            onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
          >
            <ArrowLeft size={16} />
            Back to Home
          </a>
        </div>

        <div style={{ maxWidth: 680, margin: '0 auto', padding: '48px 24px 64px', textAlign: 'center' }}>
          <div style={{ marginBottom: 32 }}>
            <div style={{
              display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
              width: 64, height: 64, borderRadius: '50%',
              background: 'rgba(91,110,247,0.08)', marginBottom: 24,
            }}>
              <TrendingUp size={32} color="#5B6EF7" />
            </div>
            <h1
              data-testid="text-trends-gate-title"
              style={{
                fontFamily: '"DM Serif Display", serif',
                fontSize: 'clamp(2rem, 4vw, 3rem)',
                fontWeight: 400,
                color: '#1D1D1F',
                margin: '0 0 16px',
                letterSpacing: '-0.02em',
                lineHeight: 1.15,
              }}
            >
              Trends &amp; Insights Library
            </h1>
            <p style={{
              fontFamily: '"DM Sans", sans-serif',
              fontSize: 16,
              color: 'rgba(29,29,31,0.7)',
              margin: '0 auto 32px',
              maxWidth: 520,
              lineHeight: 1.65,
            }}>
              Get exclusive access to bi-weekly curated insights, trend reports, and competitor intelligence across South Africa's key industries.
            </p>
          </div>

          <div style={{
            display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
            gap: 12, maxWidth: 480, margin: '0 auto 40px', textAlign: 'left',
          }}>
            {[
              "Bi-weekly curated industry insights",
              "Trend reports & competitor alerts",
              "Downloadable research reports",
              "Personalised recommendations",
            ].map((feature) => (
              <div key={feature} style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                <CheckCircle2 size={18} color="#5B6EF7" style={{ flexShrink: 0, marginTop: 2 }} />
                <span style={{ fontFamily: '"DM Sans", sans-serif', fontSize: 14, color: 'rgba(29,29,31,0.7)' }}>{feature}</span>
              </div>
            ))}
          </div>

          <div style={{ display: 'flex', gap: 14, justifyContent: 'center', flexWrap: 'wrap' }}>
            <button
              onClick={() => { setLoginDialogSignup(true); setLoginDialogOpen(true); }}
              data-testid="button-signup-trends"
              style={{
                fontFamily: '"DM Sans", sans-serif',
                fontWeight: 700,
                fontSize: 15,
                color: '#fff',
                backgroundColor: '#E8503A',
                border: 'none',
                borderRadius: 10,
                padding: '14px 32px',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 10,
                transition: 'opacity 0.2s ease',
              }}
              onMouseEnter={(e) => { e.currentTarget.style.opacity = '0.9'; }}
              onMouseLeave={(e) => { e.currentTarget.style.opacity = '1'; }}
            >
              <UserPlus size={18} />
              Sign Up Free
            </button>
            <button
              onClick={() => { setLoginDialogSignup(false); setLoginDialogOpen(true); }}
              data-testid="button-login-trends"
              style={{
                fontFamily: '"DM Sans", sans-serif',
                fontWeight: 600,
                fontSize: 15,
                color: '#1D1D1F',
                backgroundColor: 'transparent',
                border: '1.5px solid rgba(29,29,31,0.18)',
                borderRadius: 10,
                padding: '14px 32px',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 10,
                transition: 'background 0.2s ease',
              }}
              onMouseEnter={(e) => { e.currentTarget.style.background = 'rgba(29,29,31,0.04)'; }}
              onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
            >
              <LogIn size={18} />
              Log In
            </button>
          </div>

          <p style={{
            fontFamily: '"DM Sans", sans-serif',
            fontSize: 13,
            color: 'rgba(29,29,31,0.5)',
            marginTop: 24,
          }}>
            Create a free account to browse insights. Upgrade to Starter for full access to all reports.
          </p>
        </div>

        <LoginDialog open={loginDialogOpen} onOpenChange={setLoginDialogOpen} defaultSignup={loginDialogSignup} returnTo={loginDialogReturnTo} />
      </div>
    );
  }

  return (
    <PortalLayout>
      <div className="min-h-screen bg-background">
        <div className="max-w-7xl mx-auto px-6 py-8">
          {fetchError && (
            <div className="mb-6 rounded-md border border-destructive/30 bg-destructive/5 p-4 flex items-start gap-3" data-testid="banner-fetch-error">
              <AlertCircle className="w-5 h-5 text-destructive flex-shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-medium text-destructive">Couldn't load reports</p>
                <p className="text-xs text-muted-foreground mt-0.5">There was a problem fetching the library. <button onClick={handleRefresh} className="underline hover:no-underline font-medium">Try again</button></p>
              </div>
            </div>
          )}
          {!isPaidMember && !isAdmin && (
            <div className="mb-6 rounded-md border border-primary/20 bg-primary/5 p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3" data-testid="banner-upgrade-starter">
              <div className="flex items-center gap-3">
                <Crown className="w-5 h-5 text-primary flex-shrink-0" />
                <div>
                  <p className="text-sm font-medium text-foreground">Upgrade to Starter for full access</p>
                  <p className="text-xs text-muted-foreground">Unlock all reports, downloads, and premium insights.</p>
                </div>
              </div>
              <Link href="/#membership">
                <Button size="sm" data-testid="button-upgrade-starter">
                  View Plans
                </Button>
              </Link>
            </div>
          )}
          <div className="mb-8 flex items-end justify-between gap-4">
            <div className="min-w-0 flex-1">
              <PortalBreadcrumbs items={[{ label: "Dashboard", href: "/portal/dashboard" }, { label: "Explore", href: "/portal/explore" }, { label: "Trends" }]} />
              <h1 
                className="text-4xl md:text-5xl font-bold mb-3 text-foreground"
                style={{ fontFamily: 'DM Serif Display, serif' }}
              >
                Trends & Insights Library
              </h1>
              <p className="text-lg text-muted-foreground" style={{ fontFamily: 'Roboto, sans-serif' }}>Your inside track on SA's shifting market.</p>
            </div>
            <div className="flex flex-col items-end gap-2 flex-shrink-0">
              <Button
                onClick={openRequestModal}
                className="gap-1.5"
                data-testid="button-request-report"
              >
                <MessageSquarePlus className="w-4 h-4" />
                Request a Report
              </Button>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="icon"
                  onClick={handleRefresh}
                  disabled={refreshing}
                  data-testid="button-refresh"
                >
                  <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
                </Button>
                <Button
                  variant={viewMode === "grid" ? "default" : "outline"}
                  size="icon"
                  onClick={() => setViewMode("grid")}
                  data-testid="button-view-grid"
                >
                  <Grid3x3 className="w-4 h-4" />
                </Button>
                <Button
                  variant={viewMode === "list" ? "default" : "outline"}
                  size="icon"
                  onClick={() => setViewMode("list")}
                  data-testid="button-view-list"
                >
                  <List className="w-4 h-4" />
                </Button>
              </div>
            </div>
          </div>

          {isAdmin && (
            <div className="flex items-center gap-2 mb-6 flex-wrap">
              {[
                { value: "all", label: "All" },
                { value: "Insights", label: "Insights" },
                { value: "Launch", label: "Launch" },
                { value: "Inside", label: "Inside" },
                { value: "IRL", label: "IRL" },
              ].map((cat) => {
                const isActive = filters.category === cat.value;
                return (
                  <button
                    key={cat.value}
                    onClick={() => setFilters({ category: cat.value })}
                    className={`px-4 py-1.5 rounded-full text-sm font-medium border transition-colors ${
                      isActive
                        ? "bg-primary text-primary-foreground border-primary"
                        : "bg-transparent text-muted-foreground border-border hover:border-foreground/30"
                    }`}
                    data-testid={`pill-category-${cat.value.toLowerCase()}`}
                  >
                    {cat.label}
                  </button>
                );
              })}
            </div>
          )}

          {/* Industry quick-filter pills — visible to logged-in users with a company */}
          {user && companyIndustry && (
            <div className="flex items-center gap-2 mb-4 flex-wrap">
              {[
                { value: "all", label: "All Reports" },
                { value: "__my_industry__", label: `My Industry (${companyIndustry})` },
                { value: "__general__", label: "General Market" },
              ].map((opt) => {
                const isActive = filters.industry === opt.value;
                return (
                  <button
                    key={opt.value}
                    onClick={() => setFilters({ industry: opt.value })}
                    className={`px-4 py-1.5 rounded-full text-sm font-medium border transition-colors ${
                      isActive
                        ? "bg-primary text-primary-foreground border-primary"
                        : "bg-transparent text-muted-foreground border-border hover:border-foreground/30"
                    }`}
                    data-testid={`pill-industry-${opt.value.replace(/_/g, "")}`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-3 mb-8">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-muted-foreground w-4 h-4" />
              <Input
                placeholder="Search by title, topic, or tag..."
                value={filters.search}
                onChange={(e) => setFilters({ search: e.target.value })}
                className="pl-10 h-10 rounded-full border-border focus:border-[#5B6EF7] focus:ring-[#5B6EF7]"
                data-testid="input-search-reports"
              />
            </div>
            
            <div className="flex gap-2">
              <Select value={filters.industry} onValueChange={(value) => setFilters({ industry: value })}>
                <SelectTrigger 
                  className="w-36 h-10 rounded-full border-border"
                  data-testid="select-industry"
                >
                  <SelectValue placeholder="Industry" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Industries</SelectItem>
                  <SelectItem value="__my_industry__">My Industry</SelectItem>
                  <SelectItem value="__general__">General Market</SelectItem>
                  <SelectItem value="Food">Food</SelectItem>
                  <SelectItem value="Beverages">Beverages</SelectItem>
                  <SelectItem value="Alcohol">Alcohol</SelectItem>
                  <SelectItem value="Financial">Financial</SelectItem>
                  <SelectItem value="FMCGs">FMCGs</SelectItem>
                  <SelectItem value="Beauty">Beauty</SelectItem>
                </SelectContent>
              </Select>

              <Select value={filters.sort} onValueChange={(value) => setFilters({ sort: value })}>
                <SelectTrigger 
                  className="w-36 h-10 rounded-full border-border"
                  data-testid="select-sort"
                >
                  <SelectValue placeholder="Sort" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="newest">Newest first</SelectItem>
                  <SelectItem value="oldest">Oldest first</SelectItem>
                  <SelectItem value="atoz">A to Z</SelectItem>
                </SelectContent>
              </Select>

              <Select value={filters.access} onValueChange={(value) => setFilters({ access: value })}>
                <SelectTrigger 
                  className="w-32 h-10 rounded-full border-border"
                  data-testid="select-access"
                >
                  <SelectValue placeholder="Access" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All</SelectItem>
                  <SelectItem value="free">Free</SelectItem>
                  <SelectItem value="members">Members</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {recommendedReports.length > 0 && user && (
            <div className="mb-10" data-testid="recommended-reports-section">
              <div className="flex items-center gap-2 mb-4">
                <TrendingUp className="w-5 h-5 text-[#5B6EF7]" />
                <h2 className="text-xl font-semibold text-foreground" style={{ fontFamily: 'DM Serif Display, serif' }}>
                  Recommended for You
                </h2>
                {companyIndustry && (
                  <Badge data-testid="badge-recommended-industry" className="text-xs no-default-hover-elevate no-default-active-elevate" variant="outline">
                    {companyIndustry}
                  </Badge>
                )}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                {recommendedReports.map((report) => (
                  <ReportCard
                    key={`rec-${report.id}`}
                    report={report}
                    userTier={userTier}
                    isLoggedIn={!!user}
                    userCompanyId={userCompanyId ?? undefined}
                    isPaidSeat={userIsPaidSeat}
                    onLockedClick={handleLockedClick}
                  />
                ))}
              </div>
            </div>
          )}

          {/* ── AI-generated trend insights (members only) ─────────────────── */}
          {user && (insightsLoading || trendInsights.length > 0) && (
            <div className="mb-10" data-testid="ai-trend-insights-section">
              <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-5 h-5" style={{ color: "#E8503A" }} />
                  <h2 className="text-xl font-semibold text-foreground" style={{ fontFamily: 'DM Serif Display, serif' }}>
                    AI Insights for Your Category
                  </h2>
                  {companyIndustry && (
                    <Badge className="text-xs no-default-hover-elevate no-default-active-elevate" variant="outline">
                      {companyIndustry}
                    </Badge>
                  )}
                </div>
                <button
                  onClick={() => refetchInsights()}
                  disabled={insightsFetching}
                  className="flex items-center gap-1.5 text-xs font-medium opacity-60 hover:opacity-100 transition-opacity disabled:opacity-30"
                  data-testid="button-refresh-ai-insights"
                >
                  {insightsFetching
                    ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    : <RefreshCw className="w-3.5 h-3.5" />
                  }
                  Regenerate
                </button>
              </div>

              {insightsLoading ? (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {[0, 1, 2].map(i => (
                    <div key={i} className="rounded-xl border border-border bg-card p-5 animate-pulse">
                      <div className="h-3 bg-muted rounded w-16 mb-3" />
                      <div className="h-5 bg-muted rounded w-3/4 mb-2" />
                      <div className="h-3 bg-muted rounded w-full mb-1" />
                      <div className="h-3 bg-muted rounded w-5/6" />
                    </div>
                  ))}
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {trendInsights.map((insight, idx) => {
                    const isExpanded = expandedInsightIdx === idx;
                    return (
                      <div
                        key={idx}
                        className="rounded-xl border border-border bg-card flex flex-col overflow-hidden"
                        data-testid={`card-ai-insight-${idx}`}
                      >
                        {/* Card header */}
                        <div className="px-5 pt-5 pb-3 flex-1">
                          {insight.reportSeries && (
                            <span
                              className="inline-block text-[10px] font-bold uppercase tracking-widest px-2 py-0.5 rounded-full mb-3"
                              style={{ background: "#E8503A15", color: "#E8503A" }}
                            >
                              {insight.reportSeries}
                            </span>
                          )}
                          <h3 className="text-sm font-semibold leading-snug text-foreground mb-2">
                            {insight.headline}
                          </h3>
                          <p className="text-xs text-muted-foreground leading-relaxed">
                            {insight.summary}
                          </p>
                        </div>

                        {/* Key points toggle */}
                        {insight.keyPoints && insight.keyPoints.length > 0 && (
                          <>
                            <button
                              onClick={() => setExpandedInsightIdx(isExpanded ? null : idx)}
                              className="flex items-center gap-1.5 px-5 py-2.5 text-xs font-medium transition-colors border-t border-border text-left w-full"
                              style={{ color: "#5566EE" }}
                              data-testid={`button-insight-expand-${idx}`}
                            >
                              <ListChecks className="w-3.5 h-3.5 flex-shrink-0" />
                              {isExpanded ? "Hide key points" : "See key points"}
                              {isExpanded
                                ? <ChevronUp className="w-3 h-3 ml-auto" />
                                : <ChevronDown className="w-3 h-3 ml-auto" />
                              }
                            </button>
                            {isExpanded && (
                              <ul className="px-5 pb-3 flex flex-col gap-1.5 border-t border-border bg-muted/30">
                                {insight.keyPoints.map((pt, pi) => (
                                  <li key={pi} className="flex items-start gap-2 text-xs text-foreground leading-snug pt-2">
                                    <span className="mt-0.5 flex-shrink-0 w-1.5 h-1.5 rounded-full bg-[#E8503A]" />
                                    {pt}
                                  </li>
                                ))}
                              </ul>
                            )}
                          </>
                        )}

                        {/* Footer — report link */}
                        {insight.reportSlug && (
                          <Link
                            href={`/portal/insights/${insight.reportSlug}`}
                            className="flex items-center gap-1.5 px-5 py-2.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors border-t border-border"
                            data-testid={`link-insight-report-${idx}`}
                          >
                            <ArrowRight className="w-3.5 h-3.5 flex-shrink-0" />
                            {insight.reportTitle || "View report"}
                          </Link>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <p className="text-sm text-muted-foreground mb-6">
            Showing {displayedReports.length} of {filteredAndSortedReports.length} reports
          </p>

          {viewMode === "grid" ? (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
              {displayedReports.map((report) => (
                <ReportCard 
                  key={report.id} 
                  report={report} 
                  userTier={userTier} 
                  isLoggedIn={!!user} 
                  userCompanyId={userCompanyId ?? undefined}
                  isPaidSeat={userIsPaidSeat}
                  onLockedClick={handleLockedClick}
                />
              ))}
            </div>
          ) : (
            <div className="space-y-3 mb-8">
              {displayedReports.map((report) => {
                const isPublicContent = isFreeContent({
                  slug: report.slug,
                  title: report.title,
                  category: report.category,
                  accessLevel: report.accessLevel
                });
                // Logged-in users need a paid seat for ALL content; non-logged-in can access public content
                const isLocked = user ? !userIsPaidSeat : !isPublicContent;
                
                return (
                  <div 
                    key={report.id} 
                    onClick={() => isLocked ? handleLockedClick(report) : handleUnlockedClick(report)}
                    className="flex items-center gap-4 p-4 portal-card cursor-pointer" 
                    data-testid={`list-report-${report.id}`}
                  >
                    <div 
                      className="w-20 h-14 rounded-md bg-cover bg-center flex-shrink-0"
                      style={{ backgroundImage: `url(${report.coverImage || getCoverImage(report.category, report.industry, typeof report.id === 'number' ? report.id : parseInt(String(report.id)) || 0)})` }}
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        <Badge className={`${getCategoryStyle(report.category).bg} ${getCategoryStyle(report.category).text} text-xs`}>
                          {report.category}
                        </Badge>
                        {isLocked && (
                          <Badge variant="outline" className="text-xs border-muted-foreground/50 text-muted-foreground">
                            <Lock className="w-3 h-3 mr-1" />
                            Members
                          </Badge>
                        )}
                        {report.isNew && (
                          <Badge className="bg-[#00D084] text-white text-xs">NEW</Badge>
                        )}
                      </div>
                      <h3 className="font-semibold text-foreground truncate">{report.title}</h3>
                      <p className="text-sm text-muted-foreground line-clamp-1">{report.teaser}</p>
                    </div>
                    {(report.isFeatured || recommendedIds.has(String(report.id))) && (
                      <div className="flex-shrink-0 flex flex-col items-end gap-1 min-w-[110px] max-w-[160px]" data-testid={`badge-recommended-list-${report.id}`}>
                        <Badge
                          className="text-white text-xs font-medium no-default-hover-elevate no-default-active-elevate"
                          style={{ backgroundColor: '#E8503A' }}
                        >
                          <Sparkles className="w-3 h-3 mr-1" />
                          Recommended
                        </Badge>
                        {recReasons[String(report.id)] && (
                          <span className="text-[11px] text-right leading-tight" style={{ color: '#E8503A' }}>
                            {recReasons[String(report.id)]}
                          </span>
                        )}
                      </div>
                    )}
                    {isLocked ? (
                      <Lock className="w-5 h-5 text-muted-foreground flex-shrink-0" />
                    ) : (
                      <ArrowRight className="w-5 h-5 text-muted-foreground flex-shrink-0" />
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {filteredAndSortedReports.length === 0 && (
            <div className="text-center py-12">
              <p className="text-muted-foreground text-lg">No reports match your search criteria.</p>
              <Button 
                variant="outline" 
                className="mt-4"
                onClick={clearFilters}
                data-testid="button-clear-filters"
              >
                Clear filters
              </Button>
            </div>
          )}

          {hasMoreReports && !filters.showAll && filteredAndSortedReports.length > 0 && (
            <div className="text-center">
              <Button
                variant="outline"
                size="lg"
                onClick={() => setFilters({ showAll: true })}
                className="rounded-full px-8 border-[#5B6EF7] text-[#5B6EF7] hover:bg-[#5B6EF7] hover:text-white"
                data-testid="button-show-all"
              >
                Show all reports
                <ChevronDown className="w-4 h-4 ml-2" />
              </Button>
            </div>
          )}

          {filters.showAll && hasMoreReports && (
            <div className="text-center">
              <Button
                variant="outline"
                size="lg"
                onClick={() => setFilters({ showAll: false })}
                className="rounded-full px-8 border-[#5B6EF7] text-[#5B6EF7] hover:bg-[#5B6EF7] hover:text-white"
                data-testid="button-show-less"
              >
                Show less
                <ChevronUp className="w-4 h-4 ml-2" />
              </Button>
            </div>
          )}
        </div>
      </div>
      
      <TeaseModal
        open={teaseModalOpen}
        onOpenChange={setTeaseModalOpen}
        report={teaseReport}
        isLoggedIn={!!user}
      />

      <Dialog open={requestModalOpen} onOpenChange={setRequestModalOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <MessageSquarePlus className="w-5 h-5 text-[#5B6EF7]" />
              Request a Report
            </DialogTitle>
            <DialogDescription>
              Send a real research request to the Innovatr team. We use this to prioritise new trend reports.
            </DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4 mt-2"
            onSubmit={(event) => {
              event.preventDefault();
              void handleRequestSubmit();
            }}
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="req-name">Your name</Label>
                <Input
                  id="req-name"
                  placeholder="Full name"
                  value={requestForm.name}
                  onChange={(e) => setRequestForm(prev => ({ ...prev, name: e.target.value }))}
                  data-testid="input-request-name"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="req-email">Email</Label>
                <Input
                  id="req-email"
                  type="email"
                  placeholder="you@company.com"
                  value={requestForm.email}
                  onChange={(e) => setRequestForm(prev => ({ ...prev, email: e.target.value }))}
                  data-testid="input-request-email"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="req-industry">Industry</Label>
              <Select
                value={requestForm.industry}
                onValueChange={(value) => setRequestForm(prev => ({ ...prev, industry: value }))}
              >
                <SelectTrigger id="req-industry" data-testid="select-request-industry">
                  <SelectValue placeholder="Select an industry" />
                </SelectTrigger>
                <SelectContent>
                  {REPORT_REQUEST_INDUSTRIES.map((industry) => (
                    <SelectItem key={industry} value={industry}>
                      {industry}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="req-topic">Trend or topic</Label>
              <Input
                id="req-topic"
                placeholder="e.g. Gen Z spending habits in SA"
                value={requestForm.topic}
                onChange={(e) => setRequestForm(prev => ({ ...prev, topic: e.target.value }))}
                data-testid="input-request-topic"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="req-reason">Why do you need this?</Label>
              <Textarea
                id="req-reason"
                placeholder="What question are you trying to answer? What decision will this inform?"
                value={requestForm.reason}
                onChange={(e) => setRequestForm(prev => ({ ...prev, reason: e.target.value }))}
                className="resize-none"
                rows={3}
                data-testid="input-request-reason"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setRequestModalOpen(false)} data-testid="button-request-cancel">
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={requestSubmitting}
                data-testid="button-request-submit"
              >
                {requestSubmitting ? <Loader2 className="w-4 h-4 animate-spin mr-1.5" /> : null}
                Submit Request
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </PortalLayout>
  );
}

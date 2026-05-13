import { useEffect, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Building2, Zap, Crown, Clock, Users } from "lucide-react";

interface Company {
  id: string;
  name: string;
  domain: string | null;
  tier: string;
  contractStart: string | null;
  contractEnd: string | null;
  monthlyFee: string | null;
  basicCreditsTotal: number;
  basicCreditsUsed: number;
  proCreditsTotal: number;
  proCreditsUsed: number;
  notes: string | null;
}

interface CompanyCreditsCardProps {
  companyId: string;
}

export default function CompanyCreditsCard({ companyId }: CompanyCreditsCardProps) {
  const [company, setCompany] = useState<Company | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fetchCompany = async () => {
      try {
        setLoading(true);
        const res = await fetch("/api/member/company");
        if (!res.ok) {
          throw new Error("Failed to fetch company");
        }
        const data = await res.json();
        setCompany(data);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load company");
      } finally {
        setLoading(false);
      }
    };

    if (companyId) {
      fetchCompany();
    }
  }, [companyId]);

  if (loading) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Building2 className="w-5 h-5 text-primary" />
            Company Credits
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="text-muted-foreground">Loading...</div>
        </CardContent>
      </Card>
    );
  }

  if (error || !company) {
    return null;
  }

  const basicRemaining = company.basicCreditsTotal - company.basicCreditsUsed;
  const proRemaining = company.proCreditsTotal - company.proCreditsUsed;
  const basicPercentage = company.basicCreditsTotal > 0 
    ? ((company.basicCreditsTotal - company.basicCreditsUsed) / company.basicCreditsTotal) * 100 
    : 0;
  const proPercentage = company.proCreditsTotal > 0 
    ? ((company.proCreditsTotal - company.proCreditsUsed) / company.proCreditsTotal) * 100 
    : 0;

  const formatDate = (dateStr: string | null) => {
    if (!dateStr) return "—";
    return new Date(dateStr).toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    });
  };

  return (
    <div
      className="rounded-2xl overflow-hidden"
      style={{
        background: "#ffffff",
        border: "1px solid rgba(85,102,238,0.09)",
        boxShadow: "0 4px 18px rgba(85,102,238,0.08), 0 1px 4px rgba(0,0,0,0.04)",
      }}
      data-testid="card-company-credits"
    >
      <div
        className="px-6 py-4 flex items-center justify-between"
        style={{ background: "linear-gradient(135deg, rgba(85,102,238,0.06) 0%, rgba(85,102,238,0.02) 100%)", borderBottom: "1px solid rgba(85,102,238,0.08)" }}
      >
        <div>
          <div className="text-[11px] font-bold tracking-widest uppercase mb-1" style={{ color: "#5566EE" }}>
            Company Account
          </div>
          <div className="font-serif text-xl font-medium leading-tight" style={{ color: "#1E1B3A" }} data-testid="text-company-credits-title">
            {company.name} Credit Pool
          </div>
          <div className="text-xs mt-0.5" style={{ color: "#8A7260" }} data-testid="text-company-credits-description">
            Shared credits for your team
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ background: "rgba(85,102,238,0.08)", border: "1px solid rgba(85,102,238,0.12)" }}>
            <Building2 className="w-5 h-5" style={{ color: "#5566EE" }} />
          </div>
          <Badge
            variant="secondary"
            className="bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300"
            data-testid="badge-company-tier"
          >
            <Crown className="w-3 h-3 mr-1" />
            {company.tier}
          </Badge>
        </div>
      </div>
      <div className="px-6 py-5 space-y-5">
        {(company.basicCreditsTotal > 0 || company.proCreditsTotal > 0) ? (
          <>
            {company.basicCreditsTotal > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium flex items-center gap-2" style={{ color: "#1E1B3A" }}>
                    <span className="w-6 h-6 rounded-lg flex items-center justify-center" style={{ background: "rgba(85,102,238,0.08)" }}>
                      <Zap className="w-3.5 h-3.5" style={{ color: "#5566EE" }} />
                    </span>
                    Test24 Basic
                  </span>
                  <span className="text-sm font-semibold" style={{ color: "#5566EE" }} data-testid="text-basic-credits-remaining">
                    {basicRemaining} <span className="font-normal text-xs" style={{ color: "#8A7260" }}>of {company.basicCreditsTotal}</span>
                  </span>
                </div>
                <div className="h-2 rounded-full overflow-hidden" style={{ background: "rgba(85,102,238,0.08)" }}>
                  <div
                    className="h-full rounded-full transition-all"
                    style={{ width: `${basicPercentage}%`, background: "linear-gradient(90deg, #5566EE, #7788FF)" }}
                    data-testid="progress-basic-credits"
                  />
                </div>
              </div>
            )}

            {company.proCreditsTotal > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium flex items-center gap-2" style={{ color: "#1E1B3A" }}>
                    <span className="w-6 h-6 rounded-lg flex items-center justify-center" style={{ background: "rgba(85,102,238,0.08)" }}>
                      <Crown className="w-3.5 h-3.5" style={{ color: "#5566EE" }} />
                    </span>
                    Test24 Pro
                  </span>
                  <span className="text-sm font-semibold" style={{ color: "#5566EE" }} data-testid="text-pro-credits-remaining">
                    {proRemaining} <span className="font-normal text-xs" style={{ color: "#8A7260" }}>of {company.proCreditsTotal}</span>
                  </span>
                </div>
                <div className="h-2 rounded-full overflow-hidden" style={{ background: "rgba(85,102,238,0.08)" }}>
                  <div
                    className="h-full rounded-full transition-all"
                    style={{ width: `${proPercentage}%`, background: "linear-gradient(90deg, #5566EE, #8B5CF6)" }}
                    data-testid="progress-pro-credits"
                  />
                </div>
              </div>
            )}

          </>
        ) : (
          <div className="text-center py-4" style={{ color: "#8A7260" }}>
            <Users className="w-8 h-8 mx-auto mb-2 opacity-50" />
            <p className="text-sm">Your company has access to Scale-tier reports.</p>
            <p className="text-xs mt-1">Credits are managed by {company.name}.</p>
          </div>
        )}
        {company.contractEnd && (
          <div className="flex items-center gap-2 text-xs mt-4 pt-4" style={{ borderTop: "1px solid rgba(85,102,238,0.08)", color: "#8A7260" }}>
            <Clock className="w-3.5 h-3.5" />
            <span data-testid="text-contract-end">Contract ends: {formatDate(company.contractEnd)}</span>
          </div>
        )}
      </div>
    </div>
  );
}

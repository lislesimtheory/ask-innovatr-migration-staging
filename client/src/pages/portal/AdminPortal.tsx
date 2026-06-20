import { useAuth } from "@/contexts/AuthContext";
import { useLocation } from "wouter";
import { useEffect } from "react";
import { parseAsStringLiteral, useQueryState } from "nuqs";
import { PortalTabContent, PortalTabs } from "@/components/portal/PortalTabs";
import PortalLayout from "./PortalLayout";
import AdminOrders from "./AdminOrders";
import AdminReports from "./AdminReports";
import AdminDeals from "./AdminDeals";
import AdminCaseStudies from "./AdminCaseStudies";
import AdminCompanies from "./AdminCompanies";
import AdminMembers from "./AdminMembers";
import AdminBriefs from "./AdminBriefs";
import AdminOverview from "./AdminOverview";
import AdminRA from "./AdminRA";
import AdminDataManager from "./AdminDataManager";

const ADMIN_TAB_VALUES = ["overview", "companies", "members", "reports", "briefs", "orders", "offers", "casestudies", "ra", "datamanager"] as const;
type AdminTab = typeof ADMIN_TAB_VALUES[number];

const ADMIN_TABS: { value: AdminTab; label: string; testId: string }[] = [
  { value: "overview", label: "Overview", testId: "tab-admin-overview" },
  { value: "companies", label: "Companies", testId: "tab-admin-companies" },
  { value: "members", label: "Members", testId: "tab-admin-members" },
  { value: "reports", label: "Intelligence", testId: "tab-admin-reports" },
  { value: "briefs", label: "Briefs", testId: "tab-admin-briefs" },
  { value: "orders", label: "Orders", testId: "tab-admin-orders" },
  { value: "offers", label: "Offers", testId: "tab-admin-offers" },
  { value: "casestudies", label: "Case Studies", testId: "tab-admin-casestudies" },
  { value: "ra", label: "Research Assistant", testId: "tab-admin-ra" },
  { value: "datamanager", label: "Data Manager", testId: "tab-admin-datamanager" },
];

export default function AdminPortal() {
  const [, setLocation] = useLocation();
  const { isAdmin, isAuthenticated, isViewingAsCompany } = useAuth();
  const [activeTab, setActiveTab] = useQueryState(
    "tab",
    parseAsStringLiteral(ADMIN_TAB_VALUES).withDefault("overview"),
  );

  useEffect(() => {
    if (!isAuthenticated || !isAdmin || isViewingAsCompany) {
      setLocation("/portal");
    }
  }, [isAuthenticated, isAdmin, isViewingAsCompany, setLocation]);
  if (!isAdmin || !isAuthenticated || isViewingAsCompany) {
    return null;
  }

  return (
    <PortalLayout>
      <div className="portal-page">
        <div className="portal-page-content space-y-6">
        <div className="pb-2">
          <div className="text-[11px] font-bold tracking-widest uppercase mb-2" style={{ color: "#3F34C6" }}>Admin Portal</div>
          <h1 className="font-serif text-4xl leading-tight mb-2" style={{ color: "#1E1B3A" }}>Admin Dashboard</h1>
          <p className="text-base leading-relaxed" style={{ color: "#8A7260" }}>Oversee companies, briefs, orders, reports, deals, and the smooth running of everything.</p>
        </div>

        <PortalTabs value={activeTab} onValueChange={(tab) => void setActiveTab(tab)} tabs={ADMIN_TABS} barClassName="px-0">
          <PortalTabContent value="overview" className="mt-6">
            <AdminOverview />
          </PortalTabContent>

          <PortalTabContent value="companies" className="mt-6">
            <AdminCompanies />
          </PortalTabContent>

          <PortalTabContent value="orders" className="mt-6">
            <AdminOrders />
          </PortalTabContent>

          <PortalTabContent value="briefs" className="mt-6">
            <AdminBriefs />
          </PortalTabContent>

          <PortalTabContent value="members" className="mt-6">
            <AdminMembers />
          </PortalTabContent>

          <PortalTabContent value="reports" className="mt-6">
            <AdminReports />
          </PortalTabContent>

          <PortalTabContent value="offers" className="mt-6">
            <AdminDeals />
          </PortalTabContent>

          <PortalTabContent value="casestudies" className="mt-6">
            <AdminCaseStudies />
          </PortalTabContent>

          <PortalTabContent value="ra" className="mt-6">
            <AdminRA />
          </PortalTabContent>

          <PortalTabContent value="datamanager" className="mt-6">
            <AdminDataManager />
          </PortalTabContent>
        </PortalTabs>
        </div>
      </div>
    </PortalLayout>
  );
}

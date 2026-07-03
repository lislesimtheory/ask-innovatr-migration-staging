import { useState } from "react";
import { Brain, Database } from "lucide-react";
import AdminDataManager from "./AdminDataManager";
import AdminRA from "./AdminRA";

const TABS = [
  { value: "ai" as const, label: "Company AI Settings", icon: Brain },
  { value: "documents" as const, label: "Documents", icon: Database },
];
type KnowledgeTab = typeof TABS[number]["value"];

export default function AdminKnowledge() {
  const [activeTab, setActiveTab] = useState<KnowledgeTab>("ai");

  return (
    <div>
      <div className="flex items-center gap-1 border-b mb-6">
        {TABS.map(({ value, label, icon: Icon }) => (
          <button
            key={value}
            data-testid={`tab-knowledge-${value}`}
            onClick={() => setActiveTab(value)}
            className={`flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors ${
              activeTab === value
                ? "border-violet-500 text-violet-700"
                : "border-transparent text-muted-foreground hover:text-gray-700"
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            {label}
          </button>
        ))}
      </div>

      {activeTab === "ai" && <AdminRA />}
      {activeTab === "documents" && <AdminDataManager />}
    </div>
  );
}

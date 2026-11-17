import React from "react";
import { ShieldCheck, FileCheck, Landmark, Award, Sparkles } from "lucide-react";

export function FinanceTrustBar({ onTriggerAiPrompt }) {
  const TRUST_ACTIONS = [
    {
      id: "sponsor-uc",
      label: "Sponsor Report Draft",
      icon: FileCheck,
      prompt:
        "Prepare a sponsor fund utilization report draft using only the figures and supporting evidence supplied in this conversation. Clearly mark unknowns and do not state that expenses were paid or verified unless evidence is provided.",
    },
    {
      id: "tds-escrow",
      label: "Prize Payout Review Draft",
      icon: Award,
      prompt:
        "Prepare a prize-payout review checklist from the supplied prize amounts. Do not assert tax treatment, escrow, or completed payments; flag those for verification by the event's accountant.",
    },
    {
      id: "non-profit-disclosure",
      label: "Event Finance Summary Draft",
      icon: Landmark,
      prompt:
        "Prepare an event income-and-expense summary from the supplied data. Do not claim a surplus transfer, non-profit status, or use of funds unless evidence is explicitly supplied; mark assumptions and missing records.",
    },
  ];

  return (
    <div className="rounded-2xl border border-[#c7e0f4] bg-linear-to-r from-[#deecf9]/40 via-[#faf9f6] to-blue-50/50 p-4 sm:p-5 text-slate-900 shadow-xs">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#deecf9] text-[#0078d4] border border-[#c7e0f4] font-bold">
              <ShieldCheck className="h-4 w-4" />
            </span>
            <h3 className="text-base font-extrabold tracking-tight text-slate-900 flex items-center gap-2">
              Finance Documentation Drafts
              <span className="rounded-md bg-[#deecf9] border border-[#c7e0f4] px-2 py-0.5 text-xs font-bold text-[#005a9e]">
                Review Required
              </span>
            </h3>
          </div>
          <p className="text-xs font-medium text-slate-600 leading-relaxed max-w-2xl">
            Generate working drafts from entered figures. Reconcile them with invoices, receipts, and qualified finance review before external use.
          </p>
        </div>

        {/* 3 ONE-CLICK AI TRUST PROMPTS */}
        <div className="flex flex-wrap items-center gap-2.5">
          {TRUST_ACTIONS.map((action) => {
            const Icon = action.icon;
            return (
              <button
                key={action.id}
                type="button"
                onClick={() => onTriggerAiPrompt?.(action.prompt)}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 hover:border-[#0078d4]/50 px-3.5 py-2 text-xs font-bold text-slate-800 transition shadow-xs hover:scale-[1.02] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-[#0078d4] focus-visible:outline-offset-2"
                aria-label={`Generate ${action.label}`}
              >
                <Icon className="h-4 w-4 text-[#0078d4] shrink-0" />
                <span>{action.label}</span>
                <Sparkles className="h-3.5 w-3.5 text-[#0078d4] shrink-0 ml-0.5" />
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

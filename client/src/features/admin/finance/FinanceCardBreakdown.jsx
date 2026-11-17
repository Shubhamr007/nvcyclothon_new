import React, { useId } from "react";
import { ChevronDown, Info } from "lucide-react";

const CATEGORY_COLORS = ["#0078d4", "#7c3aed", "#059669", "#ea580c", "#db2777", "#0f766e"];

export function FinanceCardBreakdown({ label, rows = [], note, total }) {
  const tooltipId = useId();
  return (
    <>
      <button
        type="button"
        aria-label={`Show ${label} category breakdown`}
        aria-describedby={tooltipId}
        onClick={(event) => event.preventDefault()}
        className="inline-grid h-6 w-6 shrink-0 place-items-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-[#0078d4] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0078d4]"
      >
        <Info className="h-4 w-4" aria-hidden="true" />
      </button>
      <div
        id={tooltipId}
        role="tooltip"
        className="pointer-events-auto invisible absolute right-0 top-full z-50 w-80 max-w-[calc(100vw-2rem)] pt-2 text-left opacity-0 transition duration-150 group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100"
      >
        <div className="overflow-hidden rounded-xl border border-slate-700 bg-slate-950 text-white shadow-2xl">
          <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
            <div>
              <p className="text-[10px] font-extrabold uppercase tracking-[.14em] text-slate-400">Card breakdown</p>
              <p className="mt-0.5 text-sm font-bold">{label}</p>
            </div>
            <ChevronDown className="h-4 w-4 rotate-180 text-slate-400" aria-hidden="true" />
          </div>
          <div className="max-h-72 overflow-y-auto px-4 py-2">
            {rows.length ? rows.map((row, index) => (
              <div key={`${row.label}-${index}`} className="flex items-center gap-2.5 border-b border-white/[.07] py-2 last:border-b-0">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: row.color || CATEGORY_COLORS[index % CATEGORY_COLORS.length] }} aria-hidden="true" />
                <span className="min-w-0 flex-1 text-xs font-medium leading-4 text-slate-200">{row.label}</span>
                <span className="shrink-0 text-right font-mono text-xs font-extrabold text-white">{row.value}</span>
              </div>
            )) : <p className="py-3 text-xs text-slate-400">No category figures are available yet.</p>}
          </div>
          {(total || note) && (
            <div className="border-t border-white/10 bg-white/[.04] px-4 py-3">
              {total && <div className="flex items-center justify-between gap-3 text-xs font-extrabold"><span>{total.label}</span><span className="font-mono">{total.value}</span></div>}
              {note && <p className={`${total ? "mt-2" : ""} text-[11px] leading-4 text-slate-400`}>{note}</p>}
            </div>
          )}
        </div>
      </div>
    </>
  );
}

export { CATEGORY_COLORS as FINANCE_CATEGORY_COLORS };

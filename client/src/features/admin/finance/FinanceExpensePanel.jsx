import React, { useState } from "react";
import { Award, ShieldAlert, Camera, Users, Package, Settings, RotateCcw, ChevronDown, ChevronUp, Plus, Trash2 } from "lucide-react";
import { DEFAULT_EXPENSE_CATEGORIES } from "./financeUtils";

const ICON_MAP = {
  Award,
  ShieldAlert,
  Camera,
  Users,
  Package,
  Settings,
};

function ExpenseAddForm({ catId, catTitle, onAdd }) {
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [costType, setCostType] = useState("fixed");
  const [unitCost, setUnitCost] = useState("");

  const handleSubmit = (e) => {
    e?.preventDefault();
    if (!name.trim()) return;
    const parsedAmount = amount === "" ? 0 : Math.max(0, Number(amount) || 0);
    onAdd(catId, name.trim(), parsedAmount, {
      isVariable: costType === "variable",
      unitCost: costType === "variable" && unitCost !== "" ? Number(unitCost) : undefined,
    });
    setName("");
    setAmount("");
    setCostType("fixed");
    setUnitCost("");
  };

  return (
    <form onSubmit={handleSubmit} className="ops-expense-row grid gap-2 border-t border-slate-200 pt-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_130px_145px_145px_auto]">
      <input
        type="text"
        placeholder={`Add new expense to ${catTitle}…`}
        value={name}
        onChange={(e) => setName(e.target.value)}
        aria-label={`Add new expense to ${catTitle}`}
        className="min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:border-[#0078d4] focus:outline-none focus:ring-1 focus:ring-[#0078d4]"
      />
      <input
        type="number"
        placeholder="Amount (₹)"
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
        aria-label="Amount in rupees"
        className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs font-bold text-slate-900 placeholder:text-slate-400 focus:border-[#0078d4] focus:outline-none focus:ring-1 focus:ring-[#0078d4]"
      />
      <select value={costType} onChange={(event) => setCostType(event.target.value)} aria-label="Expense cost type" className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-slate-800 focus:border-[#0078d4] focus:outline-none focus:ring-1 focus:ring-[#0078d4]">
        <option value="fixed">Fixed cost</option>
        <option value="variable">Per-rider cost</option>
      </select>
      {costType === "variable" ? (
        <input type="number" min="0" step="1" placeholder="₹ / rider" value={unitCost} onChange={(event) => setUnitCost(event.target.value)} aria-label="Variable expense amount per rider" className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs font-bold text-slate-900 placeholder:text-slate-400 focus:border-[#0078d4] focus:outline-none focus:ring-1 focus:ring-[#0078d4]" />
      ) : <span className="hidden xl:block" aria-hidden="true" />}
      <button
        type="submit"
        className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0078d4] px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-[#005a9e]"
      >
        <Plus className="h-4 w-4" /> Add
      </button>
    </form>
  );
}

export function FinanceExpensePanel({
  summary,
  categories = [],
  setCategories,
}) {
  const [expandedCat, setExpandedCat] = useState("prizes");

  const handleUpdateItem = (catId, itemId, field, val) => {
    setCategories((prev) =>
      prev.map((cat) => {
        if (cat.id !== catId) return cat;
        return {
          ...cat,
          items: cat.items.map((item) => {
            if (item.id !== itemId) return item;
            if (field === "amount") {
              return { ...item, amount: val === "" ? "" : Math.max(0, Number(val) || 0) };
            }
            if (field === "costType") {
              return val === "variable"
                ? { ...item, isVariable: true, unitCost: item.unitCost ?? item.variablePerRider ?? "" }
                : { ...item, isVariable: false, unitCost: undefined, variablePerRider: undefined };
            }
            if (field === "unitCost") {
              const unitCost = val === "" ? "" : Math.max(0, Number(val) || 0);
              return { ...item, unitCost, variablePerRider: unitCost };
            }
            return { ...item, [field]: val };
          }),
        };
      })
    );
  };

  const handleDeleteItem = (catId, itemId) => {
    setCategories((prev) =>
      prev.map((cat) => {
        if (cat.id !== catId) return cat;
        return {
          ...cat,
          items: cat.items.filter((item) => item.id !== itemId),
        };
      })
    );
  };

  const handleAddItem = (catId, name, amount, cost = {}) => {
    if (!name) return;
    setCategories((prev) =>
      prev.map((cat) => {
        if (cat.id !== catId) return cat;
        return {
          ...cat,
          items: [
            ...cat.items,
            {
              id: `item-${Date.now()}`,
              label: name,
              amount,
              isVariable: Boolean(cost.isVariable),
              ...(cost.isVariable ? { unitCost: cost.unitCost ?? "" } : {}),
            },
          ],
        };
      })
    );
  };

  const handleResetDefaults = () => {
    setCategories(DEFAULT_EXPENSE_CATEGORIES);
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs space-y-6">
      {/* HEADER & RESET BUTTON */}
      <div className="flex items-center justify-between">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="h-3 w-3 rounded-full bg-rose-600" />
            <h3 className="font-bold text-base text-slate-900">Event Expense Breakdown</h3>
          </div>
          <p className="text-xs text-slate-600 font-medium mt-1">
          Enter the total budget for each line. For per-rider costs, also enter the unit rate; include the expected rider count in that line’s total budget.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleResetDefaults}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-[#faf9f6] hover:bg-white px-3 py-1.5 text-xs font-bold text-slate-700 transition"
            title="Reset to standard cyclothon defaults"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Defaults
          </button>
          <span className="font-mono text-xs font-black text-rose-700 bg-rose-50 border border-rose-200 px-3 py-1 rounded-lg">
            Total: ₹{summary.grossExpenses.toLocaleString("en-IN")}
          </span>
        </div>
      </div>

      {/* CATEGORIES ACCORDION LIST */}
      <div className="space-y-3.5">
        {categories.map((cat) => {
          const Icon = ICON_MAP[cat.icon] || Package;
          const isExpanded = expandedCat === cat.id;
          const catTotal = summary.categoryExpenses[cat.id] || 0;
          const percentOfBudget = summary.grossExpenses > 0 ? Math.round((catTotal / summary.grossExpenses) * 100) : 0;

          return (
            <div
              key={cat.id}
              className="rounded-xl border border-slate-200 overflow-hidden transition shadow-2xs"
            >
              {/* Category Header Row */}
              <button
                type="button"
                onClick={() => setExpandedCat(isExpanded ? null : cat.id)}
                aria-expanded={isExpanded}
                className="w-full flex items-center justify-between p-4 bg-[#faf9f6] hover:bg-slate-100/70 text-left transition"
              >
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-white border border-slate-200 text-slate-800 shadow-2xs">
                    <Icon className="h-4.5 w-4.5" />
                  </div>
                  <div>
                    <p className="text-sm font-bold text-slate-900">{cat.title}</p>
                    <span className="text-xs text-slate-600 font-bold font-mono">
                      {cat.items.length} line items • {percentOfBudget}% of budget
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <span className="font-mono text-sm font-black text-slate-900">
                    ₹{catTotal.toLocaleString("en-IN")}
                  </span>
                  {isExpanded ? (
                    <ChevronUp className="h-5 w-5 text-slate-700" />
                  ) : (
                    <ChevronDown className="h-5 w-5 text-slate-700" />
                  )}
                </div>
              </button>

              {/* Items Table & Add Form */}
              {isExpanded && (
                <div className="p-4 bg-white border-t border-slate-200 space-y-3">
                  {cat.items.map((item) => (
                    <div
                      key={item.id}
                      className="ops-expense-row grid grid-cols-1 items-center gap-2 border-b border-slate-100 py-2 text-xs last:border-b-0 md:grid-cols-[minmax(0,1fr)_130px_145px_145px_auto]"
                    >
                      <input
                        type="text"
                        value={item.label || ""}
                        onChange={(e) => handleUpdateItem(cat.id, item.id, "label", e.target.value)}
                        aria-label={`Expense item name for ${item.label}`}
                        className="min-w-0 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-bold text-slate-900 transition hover:border-slate-300 focus:border-[#0078d4] focus:outline-none focus:ring-1 focus:ring-[#0078d4]"
                      />
                      <input type="number" min="0" step="1" value={item.amount ?? ""} onChange={(e) => handleUpdateItem(cat.id, item.id, "amount", e.target.value)} aria-label={`Budget amount in rupees for ${item.label}`} className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-right font-mono text-xs font-black text-slate-900 focus:border-[#0078d4] focus:outline-none focus:ring-1 focus:ring-[#0078d4]" />
                      <select value={item.isVariable ? "variable" : "fixed"} onChange={(e) => handleUpdateItem(cat.id, item.id, "costType", e.target.value)} aria-label={`Cost type for ${item.label}`} className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-800 focus:border-[#0078d4] focus:outline-none focus:ring-1 focus:ring-[#0078d4]">
                        <option value="fixed">Fixed cost</option><option value="variable">Per-rider cost</option>
                      </select>
                      {item.isVariable ? (
                        <input type="number" min="0" step="1" value={item.unitCost ?? item.variablePerRider ?? ""} onChange={(e) => handleUpdateItem(cat.id, item.id, "unitCost", e.target.value)} aria-label={`Variable cost per rider in rupees for ${item.label}`} placeholder="₹ / rider" className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-right font-mono text-xs font-bold text-slate-900 placeholder:text-slate-400 focus:border-[#0078d4] focus:outline-none focus:ring-1 focus:ring-[#0078d4]" />
                      ) : <span className="hidden md:block text-center text-slate-400">—</span>}
                      <button type="button" onClick={() => handleDeleteItem(cat.id, item.id)} className="justify-self-end rounded-md p-2 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600" title="Delete line item" aria-label={`Delete line item ${item.label}`}>
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}

                  {/* Inline Add Item Form with Enter submission */}
                  <ExpenseAddForm
                    catId={cat.id}
                    catTitle={cat.title}
                    onAdd={handleAddItem}
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

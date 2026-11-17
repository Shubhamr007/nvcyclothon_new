import React, { useState } from "react";
import { chartRows, money, share } from "./chartData";
import "./financeCharts.css";

export function DonutChart({ categories = [], title = "Expense distribution" }) {
  const [activeId, setActiveId] = useState(null);
  const { rows, total } = chartRows(categories);
  const active = rows.find((row, index) => String(row.id ?? index) === activeId);
  const radius = 70;
  const circumference = 2 * Math.PI * radius;

  return (
    <section className="finance-chart finance-cost-chart" aria-label={title}>
      <h3>{title}</h3>
      <p className="finance-chart-description">Planned expense budget by category. Select a category for its share.</p>
      <div className="finance-cost-layout">
        <div className="finance-donut">
          <svg viewBox="0 0 200 200" role="img" aria-label={`${title}: ${money(total)} across ${rows.length} categories`}>
            <circle cx="100" cy="100" r={radius} fill="none" stroke="#e2e8f0" strokeWidth="24" />
            <g transform="rotate(-90 100 100)">
              {rows.filter((row) => row.amount > 0).map((row, index) => (
                <circle key={row.id ?? index} cx="100" cy="100" r={radius} fill="none"
                  style={{ stroke: row.color, opacity: active && active !== row ? 0.35 : 1 }}
                  strokeWidth={active === row ? 28 : 24}
                  strokeDasharray={`${row.fraction * circumference} ${circumference - row.fraction * circumference}`}
                  strokeDashoffset={-row.offset * circumference}>
                  <title>{row.title}: {money(row.amount)} ({share(row.percent)})</title>
                </circle>
              ))}
            </g>
          </svg>
          <div className="finance-donut-center" aria-hidden="true">
            <span>{active ? active.title : 'Planned spend'}</span>
            <strong>{money(active ? active.amount : total)}</strong>
            <small>{active ? `${share(active.percent)} of budget` : total ? `${rows.filter((row) => row.amount > 0).length} budgeted categories` : 'No budget entered'}</small>
          </div>
        </div>
        <div className="finance-chart-legend">
          {!total && <p className="finance-chart-empty">No expense amounts entered. Add budgets in Budget Setup to see the cost distribution.</p>}
          {rows.map((row, index) => {
            const id = String(row.id ?? index);
            return (
              <button key={id} type="button" aria-pressed={activeId === id}
                className="finance-legend-row" onClick={() => setActiveId(activeId === id ? null : id)}>
                <span className="finance-chart-swatch" style={{ backgroundColor: row.color }} aria-hidden="true" />
                <span className="finance-legend-label">{row.title}</span>
                <span className="finance-legend-value">{money(row.amount)}<small>{share(row.percent)}</small></span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}

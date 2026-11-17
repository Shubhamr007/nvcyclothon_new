import React from 'react';
import { chartRows, money, share } from './chartData';
import './financeCharts.css';

export function RevenueSourcesChart({ summary }) {
  const { rows, total } = chartRows([
    { title: 'Paid registrations', amount: summary.regRevenue },
    { title: 'Confirmed sponsors', amount: summary.sponsorRevenue },
    { title: 'Confirmed vendors', amount: summary.vendorRevenue },
    { title: 'Confirmed delegations', amount: summary.delegationRevenue },
  ]);
  return (
    <section className="finance-chart" aria-label="Revenue by source">
      <h3>Revenue by source</h3>
      <p className="finance-chart-description">Registration receipts plus manually confirmed commercial amounts; bank settlement is not reconciled here. Total: {money(total)}.</p>
      {!total && <p className="finance-chart-empty">No confirmed revenue recorded yet.</p>}
      <ul className="finance-source-list">
        {rows.map((row) => (
          <li key={row.title}>
            <div className="finance-source-label"><span>{row.title}</span><strong>{money(row.amount)} <small>({share(row.percent)})</small></strong></div>
            <div className="finance-source-track" aria-hidden="true"><div style={{ width: `${row.percent}%`, backgroundColor: row.color }} /></div>
          </li>
        ))}
      </ul>
    </section>
  );
}

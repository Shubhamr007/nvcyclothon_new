export const CHART_COLORS = ['#2563eb', '#d97706', '#7c3aed', '#059669', '#e11d48', '#0891b2', '#475569'];

export function positiveAmount(value) {
  const amount = Number(value);
  return Number.isFinite(amount) && amount > 0 ? amount : 0;
}

export function chartRows(categories = []) {
  const rows = categories.map((category, index) => ({
    ...category,
    amount: positiveAmount(category.amount),
    // Stored values may be old CSS utility names, missing, transparent or invalid.
    color: /^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(String(category.color || ''))
      ? category.color : CHART_COLORS[index % CHART_COLORS.length],
  }));
  const total = rows.reduce((sum, row) => sum + row.amount, 0);
  let offset = 0;
  return {
    total,
    rows: rows.map((row) => {
      const fraction = total > 0 ? row.amount / total : 0;
      const result = { ...row, fraction, offset, percent: fraction * 100 };
      offset += fraction;
      return result;
    }),
  };
}

export const money = (value) => `₹${positiveAmount(value).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
export const share = (percent) => percent > 0 && percent < 0.1 ? '<0.1%' : `${Number(percent.toFixed(1))}%`;

import test from 'node:test';
import assert from 'node:assert/strict';
import { chartRows, share } from '../src/features/admin/finance/charts/chartData.js';

test('cost slices use their category totals and cover exactly one ring', () => {
  const { rows, total } = chartRows([{ amount: '300', color: '#0078d4' }, { amount: 100 }, { amount: 0 }]);
  assert.equal(total, 400);
  assert.deepEqual(rows.map(r => r.fraction), [.75, .25, 0]);
  assert.deepEqual(rows.map(r => r.offset), [0, .75, 1]);
  assert.equal(rows[0].color, '#0078d4');
  assert.notEqual(rows[1].color, rows[2].color);
});
test('invalid and negative values never produce invisible or invalid SVG arcs', () => {
  const { rows, total } = chartRows([{ amount: -1, color: 'bg-blue-500' }, { amount: Infinity, color: 'transparent' }, { amount: 'bad', color: 'url(x)' }]);
  assert.equal(total, 0);
  for (const row of rows) {
    assert.equal(row.fraction, 0);
    assert.equal(row.percent, 0);
    assert.match(row.color, /^#[a-f0-9]{6}$/i);
  }
});
test('a single category fills the ring and small positive shares remain readable', () => {
  assert.equal(chartRows([{ amount: 10 }]).rows[0].fraction, 1);
  assert.equal(share(.001), '<0.1%');
  assert.equal(share(12.345), '12.3%');
  assert.equal(share(0), '0%');
});

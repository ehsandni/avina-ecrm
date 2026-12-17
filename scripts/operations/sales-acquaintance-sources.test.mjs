import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planSalesAcquaintanceSources } from './sales-acquaintance-sources.mjs';
test('preserves IDs and existing labels; SMS and Persian SMS create no duplicate', () => {
  const plan = planSalesAcquaintanceSources([
    { id: 'legacy-sms', name: 'سرویس پیامک', status: 'active' },
    { id: 'referral', name: 'معرفی دوستان و آشنایان', status: 'active' },
    { id: 'inactive', name: 'تلگرام', status: 'inactive' },
  ]);
  assert.equal(plan.filter((row) => row.name === 'سرویس پیامک').length, 1);
  assert.equal(
    plan.find((row) => row.name === 'سرویس پیامک').existingId,
    'legacy-sms',
  );
  assert.equal(plan.find((row) => row.name === 'معرفی دوستان').action, 'keep');
  assert.equal(plan.find((row) => row.name === 'تلگرام').action, 'inactive');
  assert.equal(plan.filter((row) => row.action === 'create').length, 6);
});
test('an already synchronized reference directory is idempotent', () => {
  const first = planSalesAcquaintanceSources([]);
  const second = planSalesAcquaintanceSources(
    first.map((row, id) => ({ ...row, id: String(id), status: 'active' })),
  );
  assert.ok(second.every((row) => row.action === 'keep'));
});

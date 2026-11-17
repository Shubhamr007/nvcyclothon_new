const {legacyColumn,cleanupLegacyPaymentColumns}=require('../src/db/legacyPaymentCleanup');
describe('Explicit legacy-payment cleanup safeguards',()=>{
 it.each(['razorpay_order_id','razorpay_payment_id','razorpay_signature','RAZORPAY_KEY_ID','razor_pay_order_id'])('identifies provider-specific column %s',name=>expect(legacyColumn(name)).toBe(true));
 it.each(['payment_order_id','payment_id','payment_signature','payment_provider','cashfree_payment_time','registration_fee_paise'])('retains active provider-neutral column %s',name=>expect(legacyColumn(name)).toBe(false));
 it('defaults to a read-only transaction and makes no schema changes when no legacy columns exist',async()=>{
  const client={query:vi.fn(async()=>({rows:[]})),release:vi.fn()};
  const result=await cleanupLegacyPaymentColumns({connect:async()=>client});expect(result).toEqual({mode:'report-only',tables:[]});
  const sql=client.query.mock.calls.map(([text])=>text).join('\n');expect(sql).toContain('READ ONLY');expect(sql).not.toMatch(/CREATE TABLE|ALTER TABLE|INSERT INTO|DROP COLUMN/);expect(client.release).toHaveBeenCalledOnce();
 });
 it('rolls back and releases the connection on inspection errors',async()=>{
  const client={query:vi.fn(async text=>{if(text.includes('pg_catalog'))throw new Error('inspection failed');return {rows:[]};}),release:vi.fn()};
  await expect(cleanupLegacyPaymentColumns({connect:async()=>client})).rejects.toThrow('inspection failed');expect(client.query).toHaveBeenCalledWith('ROLLBACK');expect(client.release).toHaveBeenCalledOnce();
 });
});

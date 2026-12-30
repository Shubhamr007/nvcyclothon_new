const {registrationDay}=require('../src/services/registrationDay');
const {MockRepository}=require('../src/db/mockRepository');
describe('Registration metrics and directory periods',()=>{
 it('uses India midnight with an exclusive next-day boundary',()=>{
  expect(registrationDay(new Date('2026-11-18T18:30:00Z'))).toEqual({day:'2026-11-19',start:new Date('2026-11-18T18:30:00Z'),end:new Date('2026-11-19T18:30:00Z')});
 });
 it('counts creation and payment confirmation separately using the same India day',async()=>{
  const repo=new MockRepository();vi.spyOn(repo,'now').mockReturnValue(new Date('2026-11-19T06:00:00Z'));
  repo.tables.cyclothon_registrations=[
   {id:1,created_at:'2026-11-18T19:00:00Z',payment_status:'pending',status:'pending'},
   {id:2,created_at:'2026-11-17T00:00:00Z',payment_verified_at:'2026-11-19T01:00:00Z',payment_status:'paid',status:'approved'},
   {id:3,created_at:'2026-11-18T18:29:59Z',payment_verified_at:'2026-11-19T02:00:00Z',payment_status:'paid',status:'cancelled'},
   {id:4,created_at:'2026-11-19T18:30:00Z',payment_status:'pending',status:'pending'},
  ];
  const result=await repo.getAnalytics();expect(result).toMatchObject({registration_day:'2026-11-19',registrations_today:1,confirmed_today:1});
 });
 it('filters precisely, distinguishes confirmation from creation, and sorts newest first',async()=>{
  const {filterRegistrationView,inIndiaDay}=await import('../../client/src/features/admin/participants/registrationViews.js');
  const day='2026-11-19',rows=[
   {id:1,created_at:'2026-11-18T18:30:00Z',status:'pending',payment_status:'pending'},
   {id:2,created_at:'2026-11-18T18:29:59Z',payment_verified_at:'2026-11-19T01:00:00Z',status:'approved',payment_status:'paid'},
   {id:3,created_at:'2026-11-19T01:00:00Z',payment_verified_at:'2026-11-19T02:00:00Z',status:'cancelled',payment_status:'paid'},
   {id:4,created_at:'2026-11-19T18:30:00Z',status:'checked_in',payment_status:'paid'},
  ];
  expect(filterRegistrationView(rows,{kind:'registered_today',day}).map(row=>row.id)).toEqual([3,1]);
  expect(filterRegistrationView(rows,{kind:'confirmed_today',day}).map(row=>row.id)).toEqual([2]);
  expect(filterRegistrationView(rows,{kind:'pending',day}).map(row=>row.id)).toEqual([1]);
  expect(inIndiaDay(null,day)).toBe(false);expect(inIndiaDay('invalid',day)).toBe(false);
 });
});

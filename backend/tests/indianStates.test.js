const {canonicalIndianState}=require('../src/services/indianStates');
const {registrationCreateSchema,registrationFollowupSchema}=require('../src/services/validation');
const base={full_name:'Location Rider',email:'location@example.com',phone:'+919876543210',age:25,city:'Rewa',gender:'Male',ride_category:'10 Km Green Ride',t_shirt_size:'M',waiver_accepted:true,privacy_accepted:true,address_line1:'12 Rider Lane',state:'mp',postal_code:'486001'};
describe('Indian state validation and normalization',()=>{
 it.each([['mp','Madhya Pradesh'],['UP','Uttar Pradesh'],['New Delhi','Delhi'],['Orissa','Odisha']])('normalizes %s to %s',(input,expected)=>expect(canonicalIndianState(input)).toBe(expected));
 it('stores canonical state names through registration and review schemas',()=>{
  expect(registrationCreateSchema.parse(base).state).toBe('Madhya Pradesh');
  expect(registrationFollowupSchema.parse({address_line1:'12 Rider Lane',state:'mp',postal_code:'486001'}).state).toBe('Madhya Pradesh');
 });
 it.each(['Not a State','Madhya','<script>alert(1)</script>',''])('rejects invalid state %s',state=>expect(registrationCreateSchema.safeParse({...base,state}).success).toBe(false));
});

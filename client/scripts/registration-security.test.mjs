import test from 'node:test';
import assert from 'node:assert/strict';
import { assertRegistrationConfirmed, openCashfreeCheckout } from '../src/api/cashfree.js';

const confirmed = {id:10,status:'approved',payment_status:'paid'};
const checkout = {mode:'sandbox',payment_session_id:'test_session'};
test('registration success requires a paid and approved server response',()=>{
  assert.equal(assertRegistrationConfirmed(confirmed),confirmed);
  for (const value of [null,{}, {...confirmed,id:'10'}, {...confirmed,id:0}, {...confirmed,payment_status:'pending'}, {...confirmed,status:'pending'}, {...confirmed,status:'cancelled'}]) assert.throws(()=>assertRegistrationConfirmed(value),/verification is not complete/);
});
test('a successful checkout SDK result cannot approve an unpaid participant',async()=>{
  globalThis.window = {Cashfree:()=>({checkout:async()=>({paymentDetails:{status:'SUCCESS'}})})};
  await assert.rejects(openCashfreeCheckout({checkout,verifyPayment:async()=>({...confirmed,payment_status:'pending'})}),/verification is not complete/);
  delete globalThis.window;
});
test('dismissed checkout still checks the server and recovers completed payments',async()=>{
  globalThis.window = {Cashfree:()=>({checkout:async()=>({error:{message:'dismissed'}})})};
  assert.equal(await openCashfreeCheckout({checkout,verifyPayment:async()=>confirmed}),confirmed);
  delete globalThis.window;
});
test('preserves actionable server errors instead of claiming no payment happened',async()=>{
  globalThis.window = {Cashfree:()=>({checkout:async()=>({error:{message:'dismissed'}})})};
  const failure=new Error('Payment needs review by the event team');
  await assert.rejects(openCashfreeCheckout({checkout,verifyPayment:async()=>{throw failure;}}),error=>error===failure);
  delete globalThis.window;
});
test('a failed SDK download can retry instead of caching a rejected promise forever',async()=>{
  const sdk=await import(`../src/api/cashfree.js?retry=${Date.now()}`);
  let attempts=0, removed=0;
  globalThis.window={};
  globalThis.document={createElement:()=>({remove(){removed++;}}),head:{appendChild(script){attempts++;queueMicrotask(()=>{
    if(attempts===1) script.onerror();
    else {window.Cashfree=()=>({checkout:async()=>({})});script.onload();}
  });}}};
  await assert.rejects(sdk.openCashfreeCheckout({checkout,verifyPayment:async()=>confirmed}),/check your connection/);
  assert.equal(await sdk.openCashfreeCheckout({checkout,verifyPayment:async()=>confirmed}),confirmed);
  assert.equal(attempts,2); assert.equal(removed,1);
  delete globalThis.window;delete globalThis.document;
});

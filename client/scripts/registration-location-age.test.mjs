import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {guardianRequiredForAge} from '../src/features/cyclothon/participantAge.js';
import {canonicalState,citySuggestions,cityLabel,resolveCity} from '../src/components/address/locationOptions.js';
const rows=JSON.parse(await readFile(new URL('../public/data/india-cities.json',import.meta.url),'utf8'));
test('partial or uncommitted age never requests guardian details; validated adult ages stay adult',()=>{
  for(const age of [null,undefined,NaN,'2','1','5',0,1,2,4,12.5,101,19,25,45,56])assert.equal(guardianRequiredForAge(age),false,`age ${age}`);
  for(const age of [5,9,12,17])assert.equal(guardianRequiredForAge(age),true);
  assert.equal(guardianRequiredForAge(17,{minAge:18}),false);
  assert.equal(guardianRequiredForAge(12,{maxAge:10}),false);
});
test('Rewa selection or an exact typed city resolves to Madhya Pradesh',()=>{
  assert.deepEqual(resolveCity('Rewa',rows),{city:'Rewa',state:'Madhya Pradesh'});
  assert.deepEqual(resolveCity('  rewa  ',rows),{city:'Rewa',state:'Madhya Pradesh'});
  assert.deepEqual(resolveCity('रीवा',rows),{city:'Rewa',state:'Madhya Pradesh'});
  assert.deepEqual(resolveCity('Rewa — Madhya Pradesh',rows),{city:'Rewa',state:'Madhya Pradesh'});
});
test('ambiguous city names need a state or an explicit city/state selection',()=>{
  const cities=[['Same Town','Madhya Pradesh',''],['Same Town','Uttar Pradesh','']];
  assert.equal(resolveCity('Same Town',cities),null);
  assert.deepEqual(resolveCity('Same Town',cities,'UP'),{city:'Same Town',state:'Uttar Pradesh'});
  assert.deepEqual(resolveCity(cityLabel(cities[0]),cities),{city:'Same Town',state:'Madhya Pradesh'});
});
test('unknown towns remain manual entry and partial city names never guess a state',()=>{
  assert.equal(resolveCity('Re',rows),null);assert.equal(resolveCity('A New Local Village',rows),null);
});
test('searching a city in another state remains possible; suggestions are bounded and uniquely keyed',()=>{
  const mumbai=citySuggestions('Mumbai','Madhya Pradesh',rows);
  assert(mumbai.some(row=>row[0]==='Mumbai'&&row[1]==='Maharashtra'));
  assert(citySuggestions('','',rows).length<=50);
  assert.equal(new Set(rows.map(cityLabel)).size,rows.length);
  assert(rows.length>4000);
});
test('state search accepts codes and common legacy names with canonical saved values',()=>{
  for(const [input,expected] of [['mp','Madhya Pradesh'],[' Madhya Pradesh ','Madhya Pradesh'],['Orissa','Odisha'],['Pondicherry','Puducherry'],['New Delhi','Delhi']])assert.equal(canonicalState(input),expected);
  for(const input of ['Not a State','<script>alert(1)</script>',''])assert.equal(canonicalState(input),'');
});

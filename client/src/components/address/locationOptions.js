import { INDIA_STATES } from '../../data/indiaStates.js';
export const normalizeLocation = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/&/g,'and').replace(/[^\p{L}\p{N}]/gu,'');
const stateNames = new Map(INDIA_STATES.flatMap(([name,code])=>[[normalizeLocation(name),name],[normalizeLocation(code),name]]));
for(const [alias,name] of Object.entries({Orissa:'Odisha',Uttaranchal:'Uttarakhand',Pondicherry:'Puducherry','New Delhi':'Delhi','NCT Delhi':'Delhi','Dadra and Nagar Haveli':'Dadra and Nagar Haveli and Daman and Diu','Daman and Diu':'Dadra and Nagar Haveli and Daman and Diu'})) stateNames.set(normalizeLocation(alias),name);
export const canonicalState = value => stateNames.get(normalizeLocation(value)) || '';
export const cityLabel = row => `${row[0]} — ${row[1]}`;
export function resolveCity(value, rows, state = '') {
  const exact = rows.find(row=>cityLabel(row)===value);
  if(exact) return {city:exact[0],state:exact[1]};
  const query=normalizeLocation(value);
  if(!query) return null;
  const matches=rows.filter(row=>normalizeLocation(row[0])===query || normalizeLocation(row[2])===query);
  const inState=matches.filter(row=>row[1]===canonicalState(state));
  const choices=inState.length ? inState : matches;
  const unique=new Map(choices.map(row=>[`${row[0]}:${row[1]}`,row]));
  if(unique.size!==1)return null;
  const row=[...unique.values()][0];return {city:row[0],state:row[1]};
}
export function citySuggestions(value, state, rows, limit = 50) {
  const query=normalizeLocation(value),selected=canonicalState(state);
  return rows.filter(row=>(query || !selected || row[1]===selected) && (!query||normalizeLocation(row[0]).includes(query)||normalizeLocation(row[2]).includes(query)))
    .sort((a,b)=>Number(b[1]===selected)-Number(a[1]===selected)).slice(0,limit);
}
let cityPromise;
export function loadIndiaCities() {
  if(!cityPromise)cityPromise=fetch('/data/india-cities.json',{signal:AbortSignal.timeout(10000)})
    .then(response=>{if(!response.ok)throw new Error('Location suggestions unavailable');return response.json();})
    .then(rows=>{if(!Array.isArray(rows)||rows.some(row=>!Array.isArray(row)||row.length!==3||row.some(value=>typeof value!=='string')||!canonicalState(row[1])))throw new Error('Invalid location data');return rows;})
    .catch(error=>{cityPromise=undefined;throw error;});
  return cityPromise;
}

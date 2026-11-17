import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { INDIA_STATES } from '../../data/indiaStates';
import { canonicalState, cityLabel, citySuggestions, loadIndiaCities, resolveCity } from './locationOptions';

export function AddressLocationFields({city,state,onCityChange,onStateChange,cityInputProps={},stateInputProps={},cityError,stateError}) {
  const id=useId();
  const stateInput=useRef(null);
  useEffect(()=>{if(canonicalState(state))stateInput.current?.setCustomValidity('');},[state]);
  const [cities,setCities]=useState([]),[failed,setFailed]=useState(false);
  useEffect(()=>{let active=true;loadIndiaCities().then(rows=>{if(active)setCities(rows);}).catch(()=>{if(active)setFailed(true);});return()=>{active=false;};},[]);
  const suggestions=useMemo(()=>citySuggestions(city,state,cities),[city,state,cities]);
  const inputClass='mt-1.5 min-h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-base font-medium normal-case text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100';
  const chooseCity=value=>{
    const match=resolveCity(value,cities,state);
    if(match){onCityChange(match.city);onStateChange(match.state);}
  };
  return <>
    <label htmlFor={`${id}-city`} className="block min-w-0 text-sm font-semibold text-slate-800">City / town
      <input {...cityInputProps} id={`${id}-city`} name="city" list={`${id}-cities`} value={city || ''} required maxLength={100} autoComplete="address-level2" className={inputClass} aria-invalid={Boolean(cityError)} aria-describedby={`${id}-hint${cityError?` ${id}-city-error`:''}`}
        onChange={event=>{cityInputProps.onChange?.(event);onCityChange(event.target.value);if(cities.some(row=>cityLabel(row)===event.target.value))chooseCity(event.target.value);}}
        onBlur={event=>{cityInputProps.onBlur?.(event);chooseCity(event.target.value);}} placeholder="Type to search, e.g. Rewa" />
      <datalist id={`${id}-cities`}>{suggestions.map(row=><option key={cityLabel(row)} value={cityLabel(row)}>{row[2] || row[0]}</option>)}</datalist>
      {cityError && <span id={`${id}-city-error`} role="alert" className="mt-1 block text-xs font-medium text-red-700">{cityError.message || cityError}</span>}
    </label>
    <label htmlFor={`${id}-state`} className="block min-w-0 text-sm font-semibold text-slate-800">State / union territory
      <input {...stateInputProps} ref={element=>{stateInput.current=element;if(typeof stateInputProps.ref==='function')stateInputProps.ref(element);else if(stateInputProps.ref)stateInputProps.ref.current=element;}} id={`${id}-state`} name="state" list={`${id}-states`} value={state || ''} required maxLength={100} autoComplete="address-level1" className={inputClass} aria-invalid={Boolean(stateError)} aria-describedby={stateError?`${id}-state-error`:undefined}
        onChange={event=>{event.target.setCustomValidity('');stateInputProps.onChange?.(event);onStateChange(event.target.value);}}
        onBlur={event=>{stateInputProps.onBlur?.(event);const selected=canonicalState(event.target.value);event.target.setCustomValidity(selected?'':'Choose a state or union territory from the suggestions');if(selected)onStateChange(selected);}} placeholder="Filled from city, or type to search" />
      <datalist id={`${id}-states`}>{INDIA_STATES.map(([name,code])=><option key={name} value={name} label={`${name} (${code})`}/>)}</datalist>
      {stateError && <span id={`${id}-state-error`} role="alert" className="mt-1 block text-xs font-medium text-red-700">{stateError.message || stateError}</span>}
    </label>
    <p id={`${id}-hint`} className="text-xs font-normal leading-5 text-slate-600 sm:col-span-2">{failed?'City suggestions could not load. Type your city and choose its state.':'Select a city suggestion to fill its state. For a city with multiple matches, choose the correct state. If your town is not listed, type it and choose the state.'} <a href="/data/LOCATION_DATA_LICENSE.txt" target="_blank" rel="noreferrer" className="underline">Location data attribution</a></p>
  </>;
}

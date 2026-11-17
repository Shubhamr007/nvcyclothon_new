import { AddressLocationFields } from "../components/address/AddressLocationFields";
import { useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { getRegistrationFollowup, submitRegistrationFollowup } from "../api/http";

const FIELDS = ['address_line1','address_line2','city','state','postal_code','gender','t_shirt_size','organization_type','organization_name','emergency_contact','guardian_name','guardian_relationship','guardian_email','guardian_phone'];
export function RegistrationDetailsPage() {
  const { token = "" } = useParams();
  const [participant,setParticipant]=useState(null),[form,setForm]=useState({});
  const [error,setError]=useState(''),[loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[done,setDone]=useState(false);
  const savingLock=useRef(false);
  useEffect(()=>{
    let active=true;
    setLoading(true);setError('');setDone(false);setParticipant(null);
    getRegistrationFollowup(token).then(({participant:record})=>{
      if(!active)return;
      setParticipant(record);setForm({...Object.fromEntries(FIELDS.map(key=>[key,record[key] || ''])),media_consent_accepted:Boolean(record.media_consent_accepted)});
    }).catch(failure=>{if(active)setError(failure.message || 'This link could not be loaded. Please try again.');})
      .finally(()=>{if(active)setLoading(false);});
    return()=>{active=false;};
  },[token]);
  const setField=event=>setForm(current=>({...current,[event.target.name]:event.target.type==='checkbox'?event.target.checked:event.target.value}));
  const submit=async event=>{
    event.preventDefault();if(savingLock.current)return;savingLock.current=true;setSaving(true);setError('');
    try{
      const payload={...form,organization_name:form.organization_type==='Individual'?null:form.organization_name};
      for(const key of ['emergency_contact','guardian_name','guardian_email','guardian_phone']) if(participant[key]) delete payload[key];
      if(Number(participant.age)>=18) for(const key of ['guardian_name','guardian_relationship','guardian_email','guardian_phone']) delete payload[key];
      await submitRegistrationFollowup(token,payload);setDone(true);
    }catch(failure){setError(failure.message || 'Unable to save your details. Please try again.');}
    finally{savingLock.current=false;setSaving(false);}
  };
  const inputClass='mt-1.5 min-h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2.5 font-normal text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100 read-only:bg-slate-100 read-only:text-slate-700';
  const field=(name,label,options={})=><label key={name} className="block min-w-0 text-sm font-semibold text-slate-800">{label}{options.locked?' · Locked':''}
    <input className={inputClass} name={name} value={options.value ?? form[name] ?? ''} onChange={options.locked?undefined:setField} readOnly={Boolean(options.locked)} required={!options.locked && options.required!==false} type={options.type || 'text'} maxLength={options.maxLength || 200} inputMode={options.inputMode} pattern={options.pattern} autoComplete={options.autoComplete}/>
  </label>;
  const select=(name,label,choices)=><label className="block min-w-0 text-sm font-semibold text-slate-800">{label}<select name={name} value={form[name] || ''} onChange={setField} required className={inputClass}><option value="">Select an option</option>{choices.map(value=><option key={value} value={value}>{value}</option>)}</select></label>;
  const read=(name,label,value)=>field(name,label,{locked:true,value:String(value ?? 'Not provided')});
  return <main className="min-h-[75vh] bg-slate-100 px-4 py-10 text-slate-900 sm:py-16">
    <section className="mx-auto max-w-3xl rounded-2xl bg-white p-5 shadow-xl sm:p-8">
      <p className="text-xs font-black uppercase tracking-[.16em] text-orange-600">NV Cyclothon 2026</p>
      <h1 className="mt-2 text-2xl font-black sm:text-3xl">Review your registration</h1>
      {loading && <p role="status" className="mt-5 text-sm text-slate-600">Loading your secure review form…</p>}
      {error && <p role="alert" className="mt-5 rounded-lg bg-red-50 p-3 text-sm font-medium text-red-800">{error}</p>}
      {done && <p role="status" className="mt-5 rounded-lg bg-emerald-50 p-4 text-sm font-semibold text-emerald-900">Thank you. Your changes have been saved to your existing registration.</p>}
      {!loading && participant && !done && <>
        <p className="mt-3 text-sm leading-6 text-slate-600">Review registration #{participant.id} and correct the editable details below. Existing names, phone numbers and email addresses are locked. Contact the event team if these need correction.</p>
        <form onSubmit={submit} className="mt-6 space-y-6">
          <fieldset disabled={saving} className="space-y-6 disabled:opacity-70">
          <section><h2 className="mb-3 text-lg font-bold">Participant identity</h2><div className="grid gap-4 sm:grid-cols-2">
            {read('full_name','Full name',participant.full_name)}
            {read('email','Email address',participant.email)}
            {read('phone','Mobile number',participant.phone)}
            {read('age','Age',participant.age)}
            {select('gender','Gender',['Female','Male','Non-binary','Prefer not to say'])}
          </div></section>
          <section><h2 className="mb-3 text-lg font-bold">Postal address</h2><div className="grid gap-4 sm:grid-cols-2">
            {field('address_line1','House / flat, building and street',{autoComplete:'address-line1'})}
            {field('address_line2','Area or landmark (optional)',{required:false,autoComplete:'address-line2'})}
            <AddressLocationFields city={form.city} state={form.state} onCityChange={value=>setForm(current=>({...current,city:value}))} onStateChange={value=>setForm(current=>({...current,state:value}))} />
            {field('postal_code','6-digit PIN code',{maxLength:6,inputMode:'numeric',pattern:'[0-9]{6}',autoComplete:'postal-code'})}
            {field('emergency_contact','Emergency contact mobile',{locked:Boolean(participant.emergency_contact),type:'tel',inputMode:'tel',maxLength:32})}
          </div></section>
          <section><h2 className="mb-3 text-lg font-bold">Ride and affiliation</h2><div className="grid gap-4 sm:grid-cols-2">
            {read('ride_category','Ride category',participant.ride_category)}
            {read('bib_number','Bib number',participant.bib_number || 'Not assigned')}
            {read('registration_fee','Registration fee',participant.registration_fee_paise==null?'Not recorded':`₹${(participant.registration_fee_paise/100).toFixed(2)}`)}
            {read('payment_status','Payment status',participant.payment_status)}
            {read('status','Registration status',participant.status)}
            {select('t_shirt_size','T-shirt size',['XS','S','M','L','XL','XXL','N/A'])}
            {select('organization_type','Affiliation',['Individual','School/College','Corporate','Cycling Club'])}
            {form.organization_type!=='Individual' && field('organization_name','Organization / institute name')}
          </div></section>
          {Number(participant.age)<18 && <section className="rounded-xl border border-sky-200 bg-sky-50 p-4"><h2 className="mb-2 text-lg font-bold">Parent / lawful guardian</h2><p className="mb-4 text-xs leading-5 text-slate-600">Existing guardian identity and contact details are locked. Missing details can be completed. Guardian consent is confirmed by the event team.</p><div className="grid gap-4 sm:grid-cols-2">
            {field('guardian_name','Guardian full name',{locked:Boolean(participant.guardian_name),maxLength:160})}
            {field('guardian_relationship','Relationship to participant',{maxLength:80})}
            {field('guardian_email','Guardian email',{locked:Boolean(participant.guardian_email),type:'email',maxLength:255})}
            {field('guardian_phone','Guardian mobile',{locked:Boolean(participant.guardian_phone),type:'tel',inputMode:'tel',maxLength:32})}
            {read('guardian_consent','Guardian consent',participant.guardian_consent_accepted?'Recorded by event team':'Not recorded')}
          </div></section>}
          <section><h2 className="mb-3 text-lg font-bold">Communication and consent</h2><div className="grid gap-4 sm:grid-cols-2">
            {read('whatsapp_number','WhatsApp number',participant.preferred_whatsapp_number || participant.whatsapp_number || (participant.whatsapp_use_primary?participant.phone:null))}
            {read('whatsapp_opt_in','WhatsApp updates',participant.whatsapp_opt_in?'Opted in':'Not opted in')}
            {read('waiver','Rider waiver',participant.waiver_accepted?'Accepted':'Not recorded')}
            {read('privacy','Privacy notice',participant.privacy_accepted?'Accepted':'Not recorded')}
          </div><label className="mt-4 flex items-start gap-3 text-sm leading-6"><input type="checkbox" name="media_consent_accepted" checked={Boolean(form.media_consent_accepted)} onChange={setField} className="mt-1 h-4 w-4"/>I consent to event photographs and videos being used for event communication (optional).</label></section>
          <p className="text-xs leading-5 text-slate-500">This link can be submitted once. Saving updates registration #{participant.id}; it does not create another registration or change your payment, category or identity.</p>
          <button disabled={saving} className="min-h-12 rounded-lg bg-slate-900 px-5 py-3 text-sm font-bold text-white disabled:opacity-60">{saving?'Saving…':'Confirm and save details'}</button>
          </fieldset>
        </form>
      </>}
    </section>
  </main>;
}
export default RegistrationDetailsPage;

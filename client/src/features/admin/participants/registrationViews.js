export const indiaDay = (now = new Date()) => new Date(new Date(now).getTime()+19800000).toISOString().slice(0,10);
export function inIndiaDay(value,day) {
  if(!value || !/^\d{4}-\d{2}-\d{2}$/.test(day || ''))return false;
  const start=Date.parse(`${day}T00:00:00+05:30`),time=Date.parse(value);
  return Number.isFinite(time)&&time>=start&&time<start+86400000;
}
export function filterRegistrationView(rows,view={}) {
  const day=view.day || indiaDay();
  return [...rows].filter(row=>{
    if(view.kind==='registered_today')return inIndiaDay(row.created_at,day);
    if(view.kind==='confirmed_today')return row.payment_status==='paid'&&['approved','checked_in'].includes(row.status)&&inIndiaDay(row.payment_verified_at,day);
    if(view.kind==='pending')return row.status==='pending';
    return true;
  }).sort((a,b)=>Date.parse(view.kind==='confirmed_today'?b.payment_verified_at:b.created_at)-Date.parse(view.kind==='confirmed_today'?a.payment_verified_at:a.created_at)||Number(b.id)-Number(a.id));
}
export function registrationViewLabel(view) {
  const label={registered_today:'Registered today',confirmed_today:'Confirmed today',pending:'Awaiting payment or review'}[view?.kind];
  return label ? `${label}${view.kind==='pending'?'':` · ${new Date(`${view.day}T12:00:00+05:30`).toLocaleDateString('en-IN',{timeZone:'Asia/Kolkata',day:'numeric',month:'short',year:'numeric'})} · IST`}` : 'All participants';
}

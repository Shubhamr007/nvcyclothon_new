const { ValidationError } = require('../errors');
const REVIEW_FIELDS = ['id','full_name','email','phone','age','city','gender','ride_category','organization_type','organization_name','t_shirt_size','address_line1','address_line2','state','postal_code','emergency_contact','guardian_name','guardian_relationship','guardian_email','guardian_phone','guardian_consent_accepted','media_consent_accepted','whatsapp_use_primary','whatsapp_number','preferred_whatsapp_number','whatsapp_opt_in','waiver_accepted','privacy_accepted','bib_number','registration_fee_paise','status','payment_status','created_at','email_verified_at'];
function registrationReview(record) {
  return Object.fromEntries(REVIEW_FIELDS.map(key=>[key,record[key] ?? null]));
}
function reviewPatch(record, payload) {
  const editable = ['address_line1','address_line2','state','postal_code','city','gender','t_shirt_size','organization_type','organization_name','media_consent_accepted'];
  const patch = Object.fromEntries(editable.filter(key=>payload[key]!==undefined).map(key=>[key,payload[key]]));
  // Existing names and contact numbers/addresses cannot change through this bearer link.
  // Missing legacy guardian/emergency details may be completed once.
  for (const key of ['emergency_contact','guardian_name','guardian_email','guardian_phone']) {
    if(payload[key] === undefined) continue;
    const current=String(record[key] || '').trim(), requested=String(payload[key] || '').trim();
    const {normalizeIndianMobile}=require('./validation');
    const canonical = value => !value ? '' : /phone|contact/.test(key) ? normalizeIndianMobile(value) : key==='guardian_email' ? value.toLowerCase() : value;
    if(current && canonical(current)!==canonical(requested)) throw new ValidationError('Existing names, email addresses and phone numbers are locked. Contact the event team for corrections.','CONTACT_DETAILS_LOCKED');
    patch[key]=current || payload[key] || null;
  }
  if(Number(record.age)<18) {
    if(payload.guardian_relationship!==undefined) patch.guardian_relationship=payload.guardian_relationship;
    for(const key of ['guardian_name','guardian_relationship','guardian_email','guardian_phone']) if(!String(patch[key] ?? record[key] ?? '').trim()) throw new ValidationError('Complete the parent or guardian contact details for this participant.');
  } else {
    for(const key of ['guardian_name','guardian_relationship','guardian_email','guardian_phone']) delete patch[key];
  }
  for (const [key, minimum] of [['address_line1',3],['city',2],['state',2]]) {
    if (String(patch[key] ?? record[key] ?? '').trim().length < minimum) throw new ValidationError('Complete the house / street address, city and state before saving.');
  }
  if (!/^\d{6}$/.test(String(patch.postal_code ?? record.postal_code ?? '').trim())) throw new ValidationError('Enter a valid 6-digit PIN code');
  if (!String(patch.emergency_contact ?? record.emergency_contact ?? '').trim()) throw new ValidationError('Enter an emergency contact mobile number');
  const organization=patch.organization_type ?? record.organization_type ?? 'Individual';
  if(organization!=='Individual' && !String(patch.organization_name ?? record.organization_name ?? '').trim()) throw new ValidationError('Enter your organization or institute name');
  if(organization==='Individual') patch.organization_name=null;
  if(patch.media_consent_accepted!==undefined && patch.media_consent_accepted!==Boolean(record.media_consent_accepted)) patch.media_consent_at=patch.media_consent_accepted?new Date().toISOString():null;
  return patch;
}
module.exports={registrationReview,reviewPatch};

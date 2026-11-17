// CSC-derived state list. Attribution/license: client/public/data/LOCATION_DATA_LICENSE.txt.
const states=require('../data/indiaStates.json');
const key=value=>String(value || '').toLowerCase().replace(/&/g,'and').replace(/[^a-z0-9]/g,'');
const names=new Map(states.flatMap(([name,code])=>[[key(name),name],[key(code),name]]));
for(const [alias,name] of Object.entries({Orissa:'Odisha',Uttaranchal:'Uttarakhand',Pondicherry:'Puducherry','New Delhi':'Delhi','NCT Delhi':'Delhi','Dadra and Nagar Haveli':'Dadra and Nagar Haveli and Daman and Diu','Daman and Diu':'Dadra and Nagar Haveli and Daman and Diu'})) names.set(key(alias),name);
const canonicalIndianState=value=>names.get(key(value)) || '';
module.exports={canonicalIndianState};

async function auditSnapshot(repository,method,args) {
 if(['updateEventBudget','updateRegistrationOperations','updateSiteSettings'].includes(method)) {
  return method==='updateEventBudget'?repository.getFinanceSummary():repository.getSiteSettings();
 }
 if(['changeOwnPassword','updateAdminAccount','revokeAdminSessions'].includes(method))return await repository.getAdminUser(args[0]) || {};
 const definitions={
  updateRegistrationStatus:['cyclothon_registrations','status, checked_in_at'],
  bulkUpdateRegistrationStatus:['cyclothon_registrations','status, checked_in_at'],
  bulkAssignCyclothonBatch:['cyclothon_registrations','batch_name'],assignBibNumbers:['cyclothon_registrations','bib_number'],
  updateGuardianConsent:['cyclothon_registrations','guardian_consent_accepted, guardian_consent_source, guardian_consent_at'],
  updateVolunteerAccount:['volunteer_accounts','active, role'],
  updatePartnerApplicationStatus:['partner_applications','status'],updateVendorApplicationStatus:['vendor_applications','status'],
  updatePartnerDeliverable:['partner_deliverables','status'],moderateCommunityPost:['community_posts','status'],
 };
 const definition=definitions[method];if(!definition)return {};
 const [table,fields]=definition;const ids=Array.isArray(args[0])?args[0]:[args[0]];
 if(repository.pool){const {rows}=await repository.pool.query(`SELECT id, ${fields} FROM ${table} WHERE id = ANY($1::int[]) ORDER BY id FOR UPDATE`,[ids]);return rows;}
 return (repository.tables[table] || []).filter(row=>ids.includes(row.id));
}
module.exports={auditSnapshot};

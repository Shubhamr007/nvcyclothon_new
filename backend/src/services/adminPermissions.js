const {ApiError} = require('../errors');
const ROLE_PERMISSIONS = Object.freeze({
  owner:['*'],
  finance:['overview.read','finance.read','finance.write','finance.export','visitors.read'],
  operations:['overview.read', ...['participants','volunteers','delegations','partners','vendors'].flatMap(name=>[`${name}.read`,`${name}.write`,`${name}.export`]),'jobs.use','media.write'],
  content:['overview.read', ...['community','gallery','members','offers','settings'].flatMap(name=>[`${name}.read`,`${name}.write`]),'media.write'],
  viewer:['overview.read','finance.read','visitors.read'],
});
function permissionsFor(role) { return Object.hasOwn(ROLE_PERMISSIONS,role) ? [...ROLE_PERMISSIONS[role]] : []; }
function hasPermission(session, permission) { return session?.permissions?.includes('*') || session?.permissions?.includes(permission); }
function permissionForRequest(req) {
  const path = req.path.replace(/\/+$/,'') || '/';
  const read = ['GET','HEAD'].includes(req.method);
  if (path === '/me/password' || path === '/me' || path === '/client-errors' || path === '/sync/status' || path === '/events/stream') return 'overview.read';
  if (path === '/analytics') return 'overview.read';
  if (path.startsWith('/accounts') || path.startsWith('/audit-log')) return 'accounts.manage';
  if (path.startsWith('/ai')) return 'ai.use';
  if (path.startsWith('/jobs')) return 'jobs.use';
  if (path === '/visitor-analytics') return 'visitors.read';
  if (path === '/bulk-delete') {
    const modules={registration:'participants',volunteer:'volunteers',delegation:'delegations',partner:'partners',vendor:'vendors',community:'community',gallery:'gallery',member:'members',guest:'members',offer:'offers'};
    return modules[req.body?.entity] ? `${modules[req.body.entity]}.write` : null;
  }
  if (path.startsWith('/event-updates/email')) return 'participants.write';
  if (path === '/profile-images') return 'media.write';
  const modules = [
    ['finance','finance'],['registrations','participants'],['volunteers','volunteers'],['delegations','delegations'],
    ['partner-applications','partners'],['vendor-applications','vendors'],['community','community'],
    ['gallery','gallery'],['organizing-members','members'],['chief-guests','members'],['offers','offers'],['settings','settings'],
  ];
  const item=modules.find(([prefix])=>path===`/${prefix}` || path.startsWith(`/${prefix}/`));
  if (!item) return null;
  const exportRead=read && /\/(export|export-excel|template)(?:\/|$)/.test(path);
  // GET previews issue bibs/documents; they are write operations despite their legacy HTTP method.
  const previewWrite=read && /\/(certificate-preview|rider-pass-preview)$/.test(path);
  return `${item[1]}.${exportRead?'export':read&&!previewWrite?'read':'write'}`;
}
function requirePermission(permission) {
  return (req,_res,next)=>hasPermission(req.adminSession,permission)?next():next(new ApiError(403,'Your account does not have permission for this action.','PERMISSION_DENIED'));
}
function authorizeAdmin(req,_res,next) {
  if (req.path.replace(/\/+$/,'')==='/settings' && !['GET','HEAD'].includes(req.method) && !hasPermission(req.adminSession,'finance.write') && ['event_date','race_categories','early_bird_limit','early_bird_enabled','event_capacity','event_budget'].some(key=>Object.hasOwn(req.body || {},key))) return next(new ApiError(403,'Event dates, pricing and capacity require Finance or Owner access.','PERMISSION_DENIED'));
  const permission=permissionForRequest(req);
  if (hasPermission(req.adminSession,'*') || permission && hasPermission(req.adminSession,permission)) return next();
  next(new ApiError(403,'Your account does not have permission for this action. Contact an event administrator.','PERMISSION_DENIED'));
}
function canReceiveAdminEvent(session,event) {
  if (hasPermission(session,'*')) return true;
  if (['connection','system','sync'].includes(event.type)) return true;
  if (event.type==='jobs') return hasPermission(session,'jobs.use') && event.data?.created_by===session.subject;
  const modules={registrations:'participants',analytics:'overview',finance:'finance',volunteers:'volunteers',partners:'partners',vendors:'vendors',delegations:'delegations',community:'community',settings:'settings',gallery:'gallery',members:'members',offers:'offers'};
  return modules[event.type] && hasPermission(session,`${modules[event.type]}.read`);
}
module.exports={ROLE_PERMISSIONS,permissionsFor,hasPermission,requirePermission,authorizeAdmin,canReceiveAdminEvent};

const crypto = require('crypto');

function safeId(value) {
  return typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(value) ? value : null;
}
function errorFrames(error) {
  return String(error?.stack || '').split('\n').slice(1).flatMap((line) => {
    const match = line.match(/(?:\/|\\)([a-zA-Z0-9_.-]+\.(?:[cm]?js|jsx|tsx)):(\d+):(\d+)/);
    return match ? [{ file:match[1], line:Number(match[2]), column:Number(match[3]) }] : [];
  }).slice(0,8);
}
function errorDiagnostic(error) {
  return {
    error_name: safeId(error?.name) || 'Error',
    cause_code: safeId(error?.code) || undefined,
    stack_frames: errorFrames(error),
  };
}
function writeDiagnostic(logger, level, event, fields = {}) {
  const record = { timestamp:new Date().toISOString(), service:'nvcyclothon-api', pid:process.pid, release:safeId(process.env.APP_RELEASE) || 'unversioned', level, event, ...fields };
  try { (logger[level] || logger.error || (()=>{})).call(logger,JSON.stringify(record)); } catch { /* Logging must never break a request. */ }
}
function requestContext(req,res) {
  return {
    request_id: req.id || res.getHeader('X-Request-ID'), method:req.method,
    route: typeof req.route?.path === 'string' ? `${req.baseUrl || ''}${req.route.path}` : 'unmatched',
    status:res.statusCode,
    duration_ms: req.startedAt ? Math.round(Number(process.hrtime.bigint()-req.startedAt)/1e6) : undefined,
  };
}
function requestDiagnostics(logger) {
  return (req,res,next) => {
    req.id = safeId(req.header('x-request-id')) || crypto.randomUUID();
    req.startedAt = process.hrtime.bigint();
    res.setHeader('X-Request-ID',req.id);
    res.on('finish',()=>{
      if (req.errorLogged) return;
      const context=requestContext(req,res);
      if(res.statusCode>=400) writeDiagnostic(logger,res.statusCode>=500?'error':'warn','http.request_failed',context);
      else if(context.duration_ms>=1000) writeDiagnostic(logger,'warn','http.slow_request',context);
    });
    next();
  };
}
module.exports={safeId,errorFrames,errorDiagnostic,writeDiagnostic,requestContext,requestDiagnostics};

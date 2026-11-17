let transport;
let sent = [];
const recent = new Map();
export function setDiagnosticTransport(send) {
  transport = send;
  return () => { if (transport === send) transport = undefined; };
}
export function reportClientError({ module = 'application', code = 'CLIENT_RENDER_FAILED', error, requestId } = {}) {
  const now = Date.now();
  const frames = String(error?.stack || '').split('\n').slice(1).flatMap((line) => {
    const match = line.match(/\/([a-zA-Z0-9_.-]+\.(?:[cm]?js|jsx|tsx)):(\d+):(\d+)/);
    return match ? [{file:match[1],line:Number(match[2]),column:Number(match[3])}] : [];
  }).slice(0,8);
  const key = JSON.stringify([module,code,error?.name,frames,requestId]);
  if (recent.has(key) && now-recent.get(key).at<60000) return recent.get(key).id;
  const incidentId = globalThis.crypto?.randomUUID?.() || `client-${now.toString(36)}-${Math.random().toString(36).slice(2,10)}`;
  const report = { incident_id:incidentId, module, code, error_name:error?.name || 'Error', request_id:requestId || undefined, stack_frames:frames, release:import.meta.env?.VITE_APP_RELEASE || 'unversioned' };
  if(recent.size>=100) recent.clear();
  recent.set(key,{at:now,id:incidentId});
  sent=sent.filter((time)=>now-time<60000);
  if(sent.length<10) {
    sent.push(now);
    try { console.error(JSON.stringify({event:'client.error',...report})); } catch { /* Recovery must work even if console logging fails. */ }
    try { Promise.resolve(transport?.(report)).catch(()=>{}); } catch { /* No reporting loops or blocking recovery. */ }
  }
  return incidentId;
}

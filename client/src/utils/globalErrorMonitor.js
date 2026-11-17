import { reportClientError } from './clientDiagnostics';

export function installGlobalErrorMonitor(target, notify) {
  const handle = (error, code) => {
    if (error?.name === 'AbortError') return;
    const reference = reportClientError({ module:'application',code,error });
    try { notify?.(`That action could not be completed. Please try again. Support reference: ${reference}`); } catch { /* A notification failure must not create an error loop. */ }
  };
  const runtime = (event) => { if (event.error) handle(event.error,'CLIENT_UNHANDLED_ERROR'); };
  const rejection = (event) => handle(event.reason,'CLIENT_UNHANDLED_REJECTION');
  target.addEventListener('error',runtime);
  target.addEventListener('unhandledrejection',rejection);
  return () => { target.removeEventListener('error',runtime);target.removeEventListener('unhandledrejection',rejection); };
}

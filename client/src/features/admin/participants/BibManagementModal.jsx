import React, { useEffect, useRef, useState } from 'react';
import { Download, Hash, X } from 'lucide-react';
import { generateParticipantBibs, downloadParticipantBibs } from '../../../api/http';

const SERIES = [
  ['10 Km Green Ride', '1001', '1999'], ['30 Km MTB Challenge', '3001', '3999'],
  ['60 Km Road Challenge', '6001', '6999'], ['Kid-o-thon', 'K001', 'K999'],
];

export function BibManagementModal({ riders, selectedIds, accessToken, onClose, onRefresh, onFeedback }) {
  const [scope, setScope] = useState(selectedIds.length ? 'selected' : 'filtered');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const dialogRef = useRef(null);
  const targets = scope === 'selected' ? riders.filter((r) => selectedIds.includes(r.id)) : riders;
  const eligible = targets.filter((r) => r.payment_status === 'paid' && r.status !== 'cancelled');
  const assigned = new Set([...(result?.items || []).map((r) => r.id), ...riders.filter((r) => r.bib_number).map((r) => r.id)]);
  const downloadable = eligible.filter((r) => assigned.has(r.id));

  useEffect(() => {
    const previous = document.activeElement;
    dialogRef.current?.focus();
    return () => previous?.focus();
  }, []);

  async function generate() {
    setBusy(true); setError('');
    try {
      const response = await generateParticipantBibs(accessToken, targets.map((r) => r.id));
      setResult(response);
      onFeedback?.(`Assigned ${response.generated} new bibs; ${response.existing} already assigned; ${response.skipped.length} skipped.`);
      await onRefresh();
    } catch (err) { setError(err.message || 'Unable to generate bibs.'); }
    finally { setBusy(false); }
  }

  async function download() {
    setBusy(true); setError('');
    try {
      const blob = await downloadParticipantBibs(accessToken, downloadable.map((r) => r.id));
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url; link.download = 'nv-cyclothon-bibs.pdf';
      document.body.appendChild(link); link.click(); link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30000);
      await onRefresh();
    } catch (err) { setError(err.message || 'Unable to download bibs.'); }
    finally { setBusy(false); }
  }

  function handleKey(event) {
    if (event.key === 'Escape' && !busy) onClose();
    if (event.key !== 'Tab') return;
    const controls = [...dialogRef.current.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled)')];
    const first = controls[0], last = controls.at(-1);
    if (!first) { event.preventDefault(); return; }
    if (event.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.current)) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && (document.activeElement === last || document.activeElement === dialogRef.current)) { event.preventDefault(); first.focus(); }
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/50 p-4" onClick={() => !busy && onClose()}>
      <section ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="bib-title" tabIndex={-1} onKeyDown={handleKey}
        onClick={(event) => event.stopPropagation()} className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl outline-none">
        <div className="flex items-start justify-between gap-4">
          <div><p className="text-xs font-bold uppercase tracking-widest text-blue-700">Event-day tools</p>
            <h2 id="bib-title" className="mt-1 text-2xl font-bold text-slate-900">Digital race bibs</h2>
            <p className="mt-2 text-sm text-slate-600">Assign a unique category number, then download print-ready bibs with entry QR codes.</p></div>
          <button type="button" disabled={busy} onClick={onClose} aria-label="Close bib generator" className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 disabled:opacity-50"><X size={20} /></button>
        </div>
        <div className="my-5 grid grid-cols-2 gap-3">
          {SERIES.map(([category, first, last]) => <div key={category} className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <p className="text-xs font-semibold text-slate-600">{category}</p>
            <p className="mt-1 font-mono text-xl font-bold text-slate-900">{first} <span className="text-sm font-normal text-slate-500">– {last}</span></p>
            <p className="mt-1 text-xs text-slate-600">{eligible.filter((r) => r.ride_category === category).length} eligible in this selection</p>
          </div>)}
        </div>
        <label htmlFor="bib-scope" className="text-sm font-semibold text-slate-800">Generate for</label>
        <select id="bib-scope" value={scope} disabled={busy} onChange={(e) => { setScope(e.target.value); setResult(null); setError(''); }} className="mt-2 w-full rounded-lg border border-slate-300 bg-white p-2.5 text-sm text-slate-900">
          <option value="selected" disabled={!selectedIds.length}>Selected riders ({riders.filter((r) => selectedIds.includes(r.id)).length})</option>
          <option value="filtered">All riders matching roster filters ({riders.length})</option>
        </select>
        <p className="mt-3 text-sm text-slate-600">{eligible.length} paid, active riders · {targets.length - eligible.length} ineligible riders will be skipped.</p>
        <p className="mt-2 text-xs leading-5 text-slate-500">Existing numbers stay fixed. New numbers follow registration ID order within each category. Cancelled bibs are never reused. Each PDF contains one A5 landscape bib per page.</p>
        {result && <p role="status" className="mt-4 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{result.generated} new bibs assigned · {result.existing} retained · {result.skipped.length} skipped{result.missing_ids.length ? ` · ${result.missing_ids.length} missing` : ''}</p>}
        {error && <p role="alert" className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
        {downloadable.length > 250 && <p className="mt-3 text-xs text-amber-800">Select up to 250 assigned riders for each PDF download.</p>}
        {targets.length > 1000 && <p className="mt-3 text-xs text-amber-800">Select up to 1,000 riders to generate bib numbers at a time.</p>}
        <div className="mt-6 flex flex-wrap justify-end gap-3">
          <button type="button" disabled={busy || !eligible.length || targets.length > 1000} onClick={generate} className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"><Hash size={16} />{busy ? 'Working…' : 'Generate bib numbers'}</button>
          <button type="button" disabled={busy || !downloadable.length || downloadable.length > 250} onClick={download} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"><Download size={16} />Download PDF ({downloadable.length})</button>
        </div>
      </section>
    </div>
  );
}

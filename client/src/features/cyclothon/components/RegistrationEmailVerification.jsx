import { useEffect, useRef, useState } from 'react';
import { request } from '../../../api/http';

export function RegistrationEmailVerification({ email, proof, onVerified }) {
  const [challenge, setChallenge] = useState(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [now, setNow] = useState(Date.now());
  const generation = useRef(0);
  useEffect(() => {
    generation.current++;
    setChallenge(null); setCode(''); setMessage(''); setError(''); setBusy(false);
  }, [email]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const normalized = String(email || '').trim().toLowerCase();
  const verified = proof?.email === normalized && proof.expiresAt > now;
  const wait = Math.max(0, Math.ceil(((challenge?.resendAt || 0) - now) / 1000));
  async function sendCode() {
    const version = generation.current;
    setBusy(true); setError(''); setMessage('');
    try {
      const result = await request('/cyclothon/email-verification/request', {
        method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({email:normalized}),
      });
      if (version !== generation.current) return;
      setChallenge({id:result.challenge_id,resendAt:Date.now()+result.resend_after*1000});
      setCode(''); setNow(Date.now()); setMessage('Code sent. Check your inbox and spam folder. It expires in 10 minutes.');
    } catch (failure) {
      if(version === generation.current) setError(failure.message || 'Could not send your code. Please retry shortly.');
    } finally { if(version === generation.current) setBusy(false); }
  }
  async function verifyCode() {
    const version = generation.current;
    setBusy(true); setError('');
    try {
      const result = await request('/cyclothon/email-verification/verify', {
        method:'POST', headers:{'Content-Type':'application/json'},
        body:JSON.stringify({email:normalized,challenge_id:challenge.id,code}),
      });
      if (version !== generation.current) return;
      onVerified({email:normalized,token:result.verification_token,expiresAt:Date.now()+result.expires_in*1000});
      setCode('');setMessage('Email verified. You can continue to payment.');
    } catch(failure) { if(version === generation.current) setError(failure.message || 'Code verification failed. Please retry.'); }
    finally { if(version === generation.current) setBusy(false); }
  }
  return <div className="rounded-xl border border-[#071313]/20 bg-white/60 p-4 sm:col-span-2">
    <p className="text-sm font-bold">Verify your email before payment</p>
    <p className="mt-1 text-xs leading-5">Your confirmation and rider pass will use this address. Enter the code from your inbox to verify it. If it does not arrive, check the address or resend after one minute.</p>
    {verified ? <p role="status" className="mt-3 font-semibold text-emerald-800">✓ Email verified</p> : <>
      <button type="button" onClick={sendCode} disabled={busy || wait > 0 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)} className="mt-3 min-h-11 rounded-lg bg-[#071313] px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{busy ? 'Please wait…' : wait ? `Resend in ${wait}s` : challenge ? 'Resend code' : 'Send verification code'}</button>
      {challenge && <div className="mt-3 flex flex-wrap items-end gap-2">
        <label htmlFor="registration-email-code" className="min-w-0 flex-1 text-sm font-semibold">6-digit email code
          <input id="registration-email-code" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} onKeyDown={event=>{if(event.key === "Enter"){event.preventDefault();if(!busy && code.length === 6) void verifyCode();}}} value={code} onChange={event=>setCode(event.target.value.replace(/\D/g,''))} aria-describedby="registration-email-verification-status" className="mt-1 block min-h-11 w-full rounded-lg border border-[#071313]/30 bg-white px-3 text-base tracking-widest" />
        </label>
        <button type="button" onClick={verifyCode} disabled={busy || code.length !== 6} className="min-h-11 rounded-lg bg-[#d9ff38] px-4 py-2 font-bold text-[#071313] disabled:opacity-50">Verify code</button>
      </div>}
      {proof?.email === normalized && proof.expiresAt <= now && <p className="mt-2 text-sm text-red-800">Verification expired. Request a new code before payment.</p>}
    </>}
    <p id="registration-email-verification-status" role={error ? 'alert':'status'} className={`mt-2 text-sm ${error ? 'text-red-800':'text-[#071313]/80'}`}>{error || message}</p>
  </div>;
}

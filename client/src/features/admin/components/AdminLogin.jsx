import React, { useState } from "react";
import { Lock, ArrowRight, ShieldCheck, KeyRound } from "lucide-react";
import nvCyclothonLogo from "../../../../assets/NV_Cyclothon_logo.png";
import { AssociationMarks } from "../../../components/AssociationMarks";
import { LoadingIndicator } from "../../../components/LoadingIndicator";
import { Button } from "../../../components/ui/button";

export function AdminLogin({ onLogin, message, loading, sessionNotice = '', onRetrySession }) {
  const [username, setUsername] = useState("");
  const [keyValue, setKey] = useState("");

  const submit = (e) => {
    e?.preventDefault();
    if (keyValue.trim() && !loading) {
      onLogin(keyValue, username.trim());
    }
  };

  return (
    <main className="ops-login relative flex min-h-screen items-center justify-center bg-[#f8fafc] p-4 text-slate-900 overflow-hidden">
      <div className="ops-login-card">
        <div className="ops-login-intro">
          <div className="h-14 w-28 rounded-xl bg-white p-2 border border-slate-200 shadow-2xs flex items-center justify-center">
            <img
              src={nvCyclothonLogo}
              alt="NV Cyclothon"
              className="max-h-full max-w-full object-contain"
            />
          </div>

          <AssociationMarks compact className="mt-4 justify-center" />

          <div className="ops-login-eyebrow">
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>Event operations</span>
          </div>

          <h1 className="mt-3 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            Welcome to the team.
          </h1>
          <p className="mt-1 text-xs text-slate-500">
            Sign in to manage participants, review applications and prepare for event day.
          </p>
        </div>

        <div className="ops-login-form">
          <h2>Sign in</h2>
          <p className="ops-login-help">Use your administrator credentials to continue.</p>
        {sessionNotice && (
          <div role="status" className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            <p>{sessionNotice}</p>
            {onRetrySession && <button type="button" disabled={loading} onClick={onRetrySession}
              className="mt-2 font-semibold underline underline-offset-2 disabled:opacity-50">Retry session restoration</button>}
          </div>
        )}

        <form onSubmit={submit} className="mt-6 space-y-4">
          <label className="block text-sm font-semibold text-slate-700" htmlFor="admin-username">Username
            <input id="admin-username" name="username" autoComplete="username" value={username} onChange={event=>setUsername(event.target.value)} maxLength={120} className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900" />
            <span className="mt-1 block text-xs font-normal text-slate-500">Existing administrators may leave this blank to use the configured account.</span>
          </label>
          <div>
            <label
              htmlFor="admin-password"
              className="block text-[11px] font-semibold uppercase tracking-wider text-slate-700 mb-1"
            >
              Administrator Password
            </label>
            <div className="relative">
              <KeyRound className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                id="admin-password"
                type="password"
                value={keyValue}
                onChange={(e) => setKey(e.target.value)}
                placeholder="Enter password..."
                className="h-11 w-full rounded-xl border border-slate-300 bg-slate-50/70 pl-10 pr-4 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-[#0078d4] focus:ring-1 focus:ring-[#0078d4] focus:outline-none transition"
                autoComplete="current-password"
                autoFocus
              />
            </div>
          </div>

          {message && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700 font-medium">
              {message}
            </div>
          )}

          <Button
            type="submit"
            disabled={loading || !keyValue.trim()}
            className="w-full h-11 bg-[#0078d4] hover:bg-[#005a9e] text-white font-semibold tracking-wide text-xs rounded-xl shadow-sm transition"
          >
            {loading ? (
              <LoadingIndicator label="Authenticating…" className="text-white" inline />
            ) : (
              <span className="flex items-center gap-2">
                Sign in to workspace <ArrowRight className="h-4 w-4" />
              </span>
            )}
          </Button>
        </form>

        <p className="mt-6 text-center text-[10px] text-slate-400 font-mono">
          NV CYCLOTHON 2026 • REWA, MADHYA PRADESH
        </p>
        </div>
      </div>
    </main>
  );
}

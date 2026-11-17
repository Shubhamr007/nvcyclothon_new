import React, { useEffect, useRef, useState } from "react";
import { LogOut, Menu, X, ShieldCheck, Bot, RotateCcw, RefreshCw, ChevronDown } from "lucide-react";
import nvCyclothonLogo from "../../../../assets/NV_Cyclothon_logo.png";
import { AssociationMarks } from "../../../components/AssociationMarks";

const UPDATE_STATUS = {
  connected: { label: "Updates connected", tone: "connected" },
  polling: { label: "Periodic updates", tone: "waiting" },
  syncing: { label: "Updating workspace", tone: "waiting" },
  disconnected: { label: "Updates unavailable", tone: "offline" },
};

export function AdminHeader({ onSignOut, mobileMenuOpen, onToggleMobileMenu, activeTabLabel = "Overview", onOpenAiCoPilot, onResetLayout, syncStatus = "disconnected", onRefresh, user, onChangePassword }) {
  const [accountOpen, setAccountOpen] = useState(false);
  const account = useRef(null);
  const accountButton = useRef(null);
  const status = UPDATE_STATUS[syncStatus] || UPDATE_STATUS.disconnected;
  useEffect(() => {
    if (!accountOpen) return;
    const pointer = (event) => { if (!account.current?.contains(event.target)) setAccountOpen(false); };
    const keyboard = (event) => { if (event.key === "Escape") { setAccountOpen(false); accountButton.current?.focus(); } };
    document.addEventListener("pointerdown", pointer);
    document.addEventListener("keydown", keyboard);
    return () => { document.removeEventListener("pointerdown", pointer); document.removeEventListener("keydown", keyboard); };
  }, [accountOpen]);
  return (
    <header className="ops-header">
      <div className="ops-header-identity">
        <button type="button" onClick={onToggleMobileMenu} className="ops-icon-button ops-mobile-menu" aria-label={mobileMenuOpen ? "Close navigation" : "Open navigation"} aria-expanded={mobileMenuOpen} aria-controls="ops-navigation">{mobileMenuOpen ? <X size={19} /> : <Menu size={19} />}</button>
        <a href="#/admin" className="ops-brand" aria-label="NV Cyclothon event operations"><img src={nvCyclothonLogo} alt="NV Cyclothon" /><span><strong>NV Cyclothon</strong><small>Event operations</small></span></a>
        <div className="ops-header-associations"><AssociationMarks compact /></div>
        <span className="ops-view-context">{activeTabLabel}</span>
      </div>
      <div className="ops-header-actions">
        <span className={`ops-update-status is-${status.tone}`} role="status"><i aria-hidden="true" />{status.label}</span>
        <button type="button" onClick={onRefresh} disabled={syncStatus === "syncing"} className="ops-icon-button" aria-label="Refresh workspace" title="Refresh workspace"><RefreshCw size={17} className={syncStatus === "syncing" ? "animate-spin" : ""} /></button>
        {onOpenAiCoPilot && <button type="button" onClick={onOpenAiCoPilot} className="ops-assistant-button" aria-label="Open event assistant" title="Open event assistant (⌘K)"><Bot size={18} /><span>Ask assistant</span><kbd>⌘K</kbd></button>}
        <div ref={account} className="ops-account">
          <button ref={accountButton} type="button" onClick={() => setAccountOpen((value) => !value)} className="ops-account-trigger" aria-label="Administrator account controls" aria-expanded={accountOpen} aria-controls="ops-account-panel"><span>{(user?.username || "AD").slice(0,2).toUpperCase()}</span><ChevronDown size={14} /></button>
          {accountOpen && <div id="ops-account-panel" className="ops-account-panel" role="group" aria-label="Account controls"><div><ShieldCheck size={17} /><span><strong>{user?.username || "Administrator"}</strong><small>{user?.role || ""} · NV Cyclothon</small></span></div>{onChangePassword && <button type="button" onClick={()=>{setAccountOpen(false);onChangePassword();}}><ShieldCheck size={16}/>Change password</button>}{onResetLayout && <button type="button" onClick={() => { setAccountOpen(false); onResetLayout(); }}><RotateCcw size={16} />Reset workspace layout</button>}<button type="button" className="ops-signout" onClick={() => { setAccountOpen(false); onSignOut(); }}><LogOut size={16} />Sign out</button></div>}
        </div>
      </div>
    </header>
  );
}

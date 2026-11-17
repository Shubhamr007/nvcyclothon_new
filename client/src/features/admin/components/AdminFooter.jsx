import React from "react";
import { AssociationMarks } from "../../../components/AssociationMarks";
import { AiStatusIndicator } from "../ai/AiStatusIndicator";

export function AdminFooter({ syncStatus = "disconnected", showAi = true }) {
  const status = syncStatus === "connected" ? "Updates connected" : syncStatus === "syncing" ? "Updating workspace" : syncStatus === "polling" ? "Periodic updates" : "Updates unavailable";
  return (
    <footer className="ops-footer">
      <div className="ops-footer-brand"><span>© 2026 NV Cyclothon</span><AssociationMarks compact /></div>
      <div className="ops-footer-status">{showAi && <AiStatusIndicator />}<span>{status}</span></div>
    </footer>
  );
}

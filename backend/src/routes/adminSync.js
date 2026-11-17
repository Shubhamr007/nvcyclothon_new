const {runAuditedMutation} = require("../services/adminAudit");
const {canReceiveAdminEvent} = require("../services/adminPermissions");
const express = require("express");
const { adminEvents } = require("../services/adminEvents");

function wrapRepositoryForSync(repository) {
  if (!repository || typeof repository !== "object") return repository;

  return new Proxy(repository, {
    get(target, prop, receiver) {
      if (prop === "__adminAuditTarget") return target;
      const orig = Reflect.get(target, prop, target);
      if (typeof orig !== "function") return orig;

      return async function (...args) {
        const result = await runAuditedMutation(target,prop,args,()=>orig.apply(target,args));

        try {
          if (prop === "bulkUpdateRegistrationStatus" || prop === "updateRegistrationStatus" || prop === "updateGuardianConsent") {
            adminEvents.publish({ type: "registrations", action: "updated" });
            adminEvents.publish({ type: "analytics", action: "updated" });
          } else if (prop === "assignBibNumbers" && result.generated > 0) {
            adminEvents.publish({ type: "registrations", action: "bibs_assigned", data: { generated: result.generated } });
          } else if (prop === "bulkAssignCyclothonBatch") {
            adminEvents.publish({ type: "registrations", action: "batch_updated" });
          } else if (prop === "updateEventBudget") {
            adminEvents.publish({ type: "finance", action: "budget_updated" });
          } else if (prop === "updateSiteSettings") {
            adminEvents.publish({ type: "settings", action: "updated" });
          } else if (prop === "deleteAdminRecords") {
            const entity = args[0];
            adminEvents.publish({ type: entity || "records", action: "deleted" });
            adminEvents.publish({ type: "analytics", action: "updated" });
          } else if (prop === "createVolunteerAccount" || prop === "updateVolunteerAccount") {
            adminEvents.publish({ type: "volunteers", action: "updated" });
          } else if (prop === "moderateCommunityPost" || prop === "deleteCommunityPost") {
            adminEvents.publish({ type: "community", action: "updated" });
          }
        } catch (error) {
          console.error("[Sync Proxy Error]", error?.message);
        }

        return result;
      };
    },
  });
}

function createAdminSyncRouter({ repository }) {
  const router = express.Router();

  // SSE Stream for Real-Time Invalidations & Multi-Screen Broadcasts
  router.get("/events/stream", (req, res) => {
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      "Connection": "keep-alive",
      "X-Accel-Buffering": "no",
    });

    // Initial connection handshake
    const initialPayload = {
      serverId: adminEvents.serverId,
      type: "connection",
      action: "connected",
      revision: adminEvents.getRevision(),
      timestamp: Date.now(),
    };
    res.write(`data: ${JSON.stringify(initialPayload)}\n\n`);

    const unsubscribe = adminEvents.subscribe((event) => {
      if (event.type==='accounts' && event.id===req.adminSession.subject) {
        res.write(`data: ${JSON.stringify({type:'session',action:'ended'})}\n\n`);
        res.end(); return;
      }
      if (!canReceiveAdminEvent(req.adminSession,event)) return;
      try {
        res.write(`data: ${JSON.stringify(event)}\n\n`);
      } catch (_) {}
    });

    const pingInterval = setInterval(async () => {
      try {
        const expired = req.adminSession?.exp * 1000 <= Date.now();
        const currentSession = req.adminSession?.sid ? await repository.getAdminBrowserSession(req.adminSession.sid) : null;
        const revoked = req.adminSession?.sid && !currentSession?.active;
        if (expired || revoked) { clearInterval(pingInterval); unsubscribe(); res.end(); return; }
        res.write(": ping\n\n");
      } catch (_) { clearInterval(pingInterval); unsubscribe(); res.end(); }
    }, 25000);

    res.once("close", () => {
      clearInterval(pingInterval);
      unsubscribe();
    });
  });

  // Revision metadata lives in memory; authentication still validates the session.
  router.get("/sync/status", (_req, res) => {
    res.json(adminEvents.getSyncStatus());
  });

  return router;
}

module.exports = {
  createAdminSyncRouter,
  wrapRepositoryForSync,
};

import {ChangePasswordPanel} from "../features/admin/components/ChangePasswordPanel";
import {can,canOpenTab} from "../features/admin/permissions";
import {RoleOverview,ReadOnlyFinance} from "../features/admin/components/RoleWorkspace";
import { confirmLeaveAdminDrafts } from "../features/admin/hooks/useUnsavedChanges";
import "../features/admin/adminWorkspace.css";
import { setDiagnosticTransport } from "../utils/clientDiagnostics";
import React, { useEffect, useState, useCallback, useRef, Suspense } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { adminRequest, createAdminSession, refreshAdminSession, logoutAdminSession } from "../api/http";
import { refreshDomains } from "../features/admin/hooks/refreshDomains";
import { sessionRecoveryMessage } from "../features/admin/sessionRecovery";
import { LoadingScreen } from "../components/LoadingIndicator";
import {
  AdminHeader, AdminSidebar, AdminFooter, AdminLogin,
  TabErrorBoundary, TabLoadingFallback, NAVIGATION_GROUPS,
  LayoutResizeDivider, useAdminLayout, LAYOUT_CONSTRAINTS,
  useAdminSync, WorkspaceUnavailable, JobProgressCenter,
} from "../features/admin";
import { AdminAiCoPilotDrawer } from "../features/admin/ai";
import { useAppDispatch, useAppSelector } from "../store/hooks";
import {
  setAdminSession, clearAccessToken, setFeedbackMessage, setAuthLoading,
} from "../store/slices/authSlice";

// Lazy-loaded Admin Tabs for high-performance bundle code-splitting
import {
  OverviewTab, FinanceTab, AnalyticsTab, ParticipantsTab,
  VolunteersTab, DelegationsTab, PartnersTab, VendorsTab,
  CommunityTab, GalleryManager, OffersTab, MembersTab, SettingsTab, AccessTab,
} from "../features/admin/tabs/lazyTabs";

export function AdminPage() {
  const prefersReducedMotion = useReducedMotion();
  const [participantView,setParticipantView]=useState(null);
  const [contentElement, setContentElement] = useState(null);
  useEffect(() => {
    if (!contentElement) return;
    const observer = new ResizeObserver(([entry]) => {
      // Measure the space left after the sidebar and assistant, not the viewport.
      contentElement.dataset.compact = String(entry.contentRect.width < 900);
      contentElement.dataset.narrow = String(entry.contentRect.width < 560);
    });
    observer.observe(contentElement);
    return () => observer.disconnect();
  }, [contentElement]);
  const dispatch = useAppDispatch();
  const { accessToken, accessTokenExpiresAt, message, loading, user } = useAppSelector((state) => state.auth);
  useEffect(()=>setParticipantView(null),[user?.username]);
  const tokenRef = useRef(accessToken);
  tokenRef.current = accessToken;
  useEffect(() => {
    if (!accessToken) return;
    return setDiagnosticTransport((report) => adminRequest('/client-errors', accessToken, {
      method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(report), timeoutMs:5000,
    }));
  }, [accessToken]);
  useEffect(()=>{
    const ended=(event)=>{if(event.detail?.token===tokenRef.current){dispatch(clearAccessToken());setData({});setCoPilotOpen(false);setPasswordOpen(false);}};
    window.addEventListener('nv:admin-session-ended',ended);
    return ()=>window.removeEventListener('nv:admin-session-ended',ended);
  },[dispatch]);
  const [restoring, setRestoring] = useState(true);
  const [restoreError, setRestoreError] = useState('');
  const [restoreAttempt, setRestoreAttempt] = useState(0);
  const [tab, setTab] = useState("overview");
  const [data, setData] = useState({});
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [coPilotOpen, setCoPilotOpen] = useState(false);
  const [coPilotPrompt, setCoPilotPrompt] = useState("");
  useEffect(()=>{if(user && !canOpenTab(user,tab))setTab('overview');},[user,tab]);
  useEffect(()=>{if(!accessToken){setPasswordOpen(false);setCoPilotOpen(false);setTab('overview');}},[accessToken]);

  const {
    sidebarWidth, aiWidth, updateSidebarWidth,
    commitSidebarWidth, updateAiWidth, commitAiWidth, resetLayout,
  } = useAdminLayout();
  const setMessage = useCallback((msg) => dispatch(setFeedbackMessage(msg)), [dispatch]);
  const setLoading = (val) => dispatch(setAuthLoading(val));

  const handleRidersLoaded = useCallback((registrations) => {
    setData((prev) => ({ ...prev, registrations }));
  }, []);

  const load = useCallback(async (event) => {
    if (!accessToken) return;
    const domains = refreshDomains(event);
    if (!domains.analytics && !domains.registrations) return;
    setLoading(true);
    setMessage("");

    try {
      const [analytics, registrations] = await Promise.all([
        domains.analytics ? adminRequest("/analytics", accessToken) : null,
        domains.registrations && can(user,"participants.read") ? adminRequest("/registrations", accessToken) : null,
      ]);
      if (tokenRef.current !== accessToken) return;
      setData((prev) => ({ ...prev, ...(analytics ? { analytics } : {}), ...(registrations ? { registrations } : {}) }));
    } catch (error) {
      setMessage(error.message);
      if (error.status === 401 && tokenRef.current === accessToken) {
        try {
          const session = await refreshAdminSession();
          if (tokenRef.current === accessToken) dispatch(setAdminSession(session));
        } catch (refreshError) {
          if (refreshError.status === 401 && tokenRef.current === accessToken) {
            dispatch(clearAccessToken()); setData({});
          }
        }
      }
    } finally {
      setLoading(false);
    }
  }, [accessToken, dispatch, user]);

  const { syncStatus, triggerRefresh, lastSyncedAt, lastEvent } = useAdminSync({
    accessToken,
    onSync: load,
    enabled: Boolean(accessToken),
  });

  const hasSnapshot = Boolean(data.analytics);
  useEffect(() => {
    if (accessToken && !hasSnapshot) void load();
  }, [accessToken, load, hasSnapshot]);

  useEffect(() => {
    let active = true;
    setRestoring(true); setRestoreError('');
    refreshAdminSession().then((session) => {
      if (active && tokenRef.current === accessToken) dispatch(setAdminSession(session));
    }).catch((error) => {
      if (active) setRestoreError(sessionRecoveryMessage(error));
    }).finally(() => { if (active) setRestoring(false); });
    return () => { active = false; };
  }, [dispatch, restoreAttempt]);

  useEffect(() => {
    if (!accessToken || !accessTokenExpiresAt) return undefined;
    let active = true, timer;
    const renew = async () => {
      try {
        const session = await refreshAdminSession();
        if (active && tokenRef.current === accessToken) dispatch(setAdminSession(session));
      } catch (error) {
        if (!active) return;
        if (error.status === 401 || error.status === 403) {
          dispatch(clearAccessToken()); setData({});
        } else {
          setMessage('Connection interrupted. Retrying your session…');
          timer = window.setTimeout(renew, 10000);
        }
      }
    };
    timer = window.setTimeout(renew, Math.max(0, accessTokenExpiresAt - Date.now() - 60000));
    const onVisible = () => {
      if (document.visibilityState === 'visible' && Date.now() >= accessTokenExpiresAt - 60000) {
        window.clearTimeout(timer); void renew();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => { active = false; window.clearTimeout(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [accessToken, accessTokenExpiresAt, dispatch]);

  const signOut = async () => {
    if (!confirmLeaveAdminDrafts()) return;
    try {
      await logoutAdminSession();
      dispatch(clearAccessToken()); setData({}); setCoPilotOpen(false);
    } catch { setMessage('Unable to sign out while offline. Reconnect and try again.'); }
  };

  const login = async (adminKey, username) => {
    setLoading(true);
    setMessage("");
    try {
      const session = await createAdminSession(adminKey, username);
      setRestoreError('');
      dispatch(setAdminSession(session));
    } catch (error) {
      setMessage(error.message);
    } finally {
      setLoading(false);
    }
  };

  if (restoring && !accessToken) return <LoadingScreen label="Restoring your session…" />;
  if (!accessToken) {
    return <AdminLogin onLogin={login} message={message} loading={loading}
      sessionNotice={restoreError} onRetrySession={() => setRestoreAttempt((n) => n + 1)} />;
  }

  if (!data.analytics && loading) {
    return <LoadingScreen label="Loading admin workspace…" />;
  }

  const navigateTab = (nextTab,context={}) => {
    if (!canOpenTab(user,nextTab)) { setMessage("Your account cannot open that section."); return; }
    if((nextTab!==tab || nextTab==='riders')&&!confirmLeaveAdminDrafts())return;
    if(nextTab==='riders')setParticipantView({kind:'all',...context,requestId:Date.now()});
    setTab(nextTab);
  };

  const activeTabLabel =
    NAVIGATION_GROUPS.flatMap((g) => g.items).find((i) => i.id === tab)?.label || "Overview";

  const pendingRidersCount=Number(data.analytics?.registrations_by_status?.pending || 0);
  const badges = { riders: pendingRidersCount };

  if (!data.analytics) {
    return <WorkspaceUnavailable message={message} onRetry={() => void load()} />;
  }

  return (
    <div className="admin-workspace ops-workspace h-screen h-[100dvh] w-screen overflow-hidden flex flex-col bg-[#f8fafc] text-slate-900 selection:bg-[#0078d4] selection:text-white transition-colors">
      {/* 1. FIXED TOP HEADER */}
      <AdminHeader
        onSignOut={signOut}
        mobileMenuOpen={mobileMenuOpen}
        onToggleMobileMenu={() => setMobileMenuOpen((prev) => !prev)}
        activeTabLabel={activeTabLabel}
        user={user}
        onChangePassword={()=>{if(confirmLeaveAdminDrafts())setPasswordOpen(true);}}
        onOpenAiCoPilot={can(user,"ai.use") ? () => setCoPilotOpen(true) : undefined}
        onResetLayout={resetLayout}
        syncStatus={syncStatus}
        onRefresh={triggerRefresh}
      />

      {/* 2. BODY ROW */}
      <div className="flex-1 flex w-full min-h-0 overflow-hidden relative">
        {/* FIXED LEFT SIDEBAR */}
        <AdminSidebar
          currentTab={tab}
          onSelectTab={navigateTab}
          mobileOpen={mobileMenuOpen}
          onCloseMobile={() => setMobileMenuOpen(false)}
          badges={badges}
          width={sidebarWidth}
        />

        {/* RESIZE DIVIDER: SIDEBAR */}
        <LayoutResizeDivider
          panel="sidebar"
          currentWidth={sidebarWidth}
          minWidth={LAYOUT_CONSTRAINTS.sidebar.min}
          maxWidth={LAYOUT_CONSTRAINTS.sidebar.max}
          onResize={updateSidebarWidth}
          onResizeEnd={commitSidebarWidth}
          onReset={() => commitSidebarWidth(LAYOUT_CONSTRAINTS.sidebar.default)}
          label="Sidebar Navigation Width"
          className="hidden lg:flex"
        />

        {/* Overlay root retained for forms and detail drawers. */}
        <div id="admin-slideover-root" className="absolute inset-0 z-40 pointer-events-none" />

        {/* SCROLLABLE WORKSPACE */}
        <main ref={setContentElement} className="ops-main flex-1 min-w-0 h-full overflow-y-auto p-4 sm:p-6 lg:p-8 bg-[#f4f6f8] transition-colors">
          <div className="mx-auto max-w-[1520px] w-full space-y-6 pb-6">
            {message && (
              <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-4 shadow-xs text-xs font-semibold text-slate-800">
                <div className="flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-[#0078d4] shrink-0" />
                  <span>{message}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setMessage("")}
                  className="text-slate-400 hover:text-slate-900 font-bold transition-colors ml-4 shrink-0"
                >
                  Dismiss
                </button>
              </div>
            )}

            <AnimatePresence mode="sync" initial={false}>
              <motion.div
                key={tab}
                initial={prefersReducedMotion ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.1, ease: "easeOut" }}
              >
                <TabErrorBoundary tabKey={tab} onRetry={load}>
                  <Suspense fallback={<TabLoadingFallback label={`Loading ${activeTabLabel}...`} />}>
                    {/* COMMAND CENTER */}
                    {tab === "overview" && !can(user,"*") && <RoleOverview analytics={data.analytics} onNavigate={navigateTab} />}
                    {tab === "overview" && can(user,"*") && (
                      <OverviewTab
                        analytics={data.analytics}
                        riders={data.registrations}
                        lastEvent={lastEvent}
                        onNavigate={navigateTab}
                        onRefresh={triggerRefresh}
                        lastSyncedAt={lastSyncedAt}
                      />
                    )}
                    {tab === "finance" && !can(user,"finance.write") && <ReadOnlyFinance />}
                    {tab === "finance" && can(user,"finance.write") && (
                      <FinanceTab
                        riders={data.registrations}
                        analytics={data.analytics}
                        onTriggerAiPrompt={can(user,"ai.use") ? (p) => {
                          setCoPilotPrompt(p);
                          setCoPilotOpen(true);
                        } : undefined}
                      />
                    )}
                    {tab === "visitors" && <AnalyticsTab />}

                    {/* RIDER OPERATIONS */}
                    {tab === "riders" && (
                      <ParticipantsTab
                        navigation={participantView}
                        riders={data.registrations}
                        onLoaded={handleRidersLoaded}
                        refresh={load}
                      />
                    )}
                    {tab === "volunteers" && <VolunteersTab onFeedback={setMessage} />}
                    {tab === "delegations" && <DelegationsTab onFeedback={setMessage} />}

                    {/* COMMERCIAL & COMMUNITY */}
                    {tab === "partners" && <PartnersTab onFeedback={setMessage} />}
                    {tab === "vendors" && <VendorsTab onFeedback={setMessage} />}
                    {tab === "community" && <CommunityTab onFeedback={setMessage} />}

                    {/* EVENT CONTENT */}
                    {tab === "gallery" && <GalleryManager onFeedback={setMessage} />}
                    {tab === "offers" && <OffersTab onFeedback={setMessage} />}
                    {tab === "members" && <MembersTab onFeedback={setMessage} />}

                    {/* SYSTEM */}
                    {tab === "settings" && <SettingsTab onFeedback={setMessage} />}
                    {tab === "access" && can(user,"accounts.manage") && <AccessTab />}
                  </Suspense>
                </TabErrorBoundary>
              </motion.div>
            </AnimatePresence>
          </div>
        </main>

        {/* RESIZE DIVIDER: AI ASSISTANT PANEL */}
        {coPilotOpen && (
          <LayoutResizeDivider
            panel="ai"
            currentWidth={aiWidth}
            minWidth={LAYOUT_CONSTRAINTS.aiPanel.min}
            maxWidth={LAYOUT_CONSTRAINTS.aiPanel.max}
            onResize={updateAiWidth}
            onResizeEnd={commitAiWidth}
            onReset={() => commitAiWidth(LAYOUT_CONSTRAINTS.aiPanel.default)}
            label="AI Assistant Panel Width"
            className="ops-ai-divider hidden lg:flex"
          />
        )}

        {/* Docked AI workspace: takes layout space with custom resizable width */}
        {can(user,"ai.use") && <AdminAiCoPilotDrawer
          isOpen={coPilotOpen}
          onClose={() => {
            setCoPilotOpen(false);
            setCoPilotPrompt("");
          }}
          initialPrompt={coPilotPrompt}
          customWidth={aiWidth}
          onResetWidth={() => commitAiWidth(LAYOUT_CONSTRAINTS.aiPanel.default)}
          isCustomWidth={aiWidth !== LAYOUT_CONSTRAINTS.aiPanel.default}
        />}
      </div>

      {/* 3. ENTERPRISE FOOTER */}
      <AdminFooter syncStatus={syncStatus} showAi={can(user,"ai.use")} />

      {passwordOpen && <ChangePasswordPanel accessToken={accessToken} onClose={()=>setPasswordOpen(false)} onChanged={()=>{setPasswordOpen(false);dispatch(clearAccessToken());setData({});setCoPilotOpen(false);setMessage('Password changed. Sign in again with your new password.');}}/>}
      {/* 4. DURABLE BACKGROUND JOB CENTER */}
      {can(user,"jobs.use") && <JobProgressCenter accessToken={accessToken} syncStatus={syncStatus} />}
    </div>
  );
}

export default AdminPage;

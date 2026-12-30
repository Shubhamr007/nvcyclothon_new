import {filterRegistrationView,registrationViewLabel,indiaDay} from "./registrationViews";
import React, { useState, useEffect, useMemo, useCallback } from "react";
import { useDebouncedValue } from "../../../components/useDebouncedValue";
import { ParticipantDirectoryToolbar } from "./ParticipantDirectoryToolbar";
import { ParticipantFinanceSummaryStrip } from "./ParticipantFinanceSummaryStrip";
import { ParticipantBulkActionBar } from "./ParticipantBulkActionBar";
import { ParticipantDirectoryTable } from "./ParticipantDirectoryTable";
import { ParticipantQrModal } from "./ParticipantQrModal";
import { useAppDispatch, useAppSelector } from "../../../store/hooks";
import {
  calculateCertificateCounts,
  extractUniqueRoutes,
  filterDirectoryRiders,
  paginateDirectoryRiders,
} from "./directoryUtils";
import {
  setDirectorySearchText,
  setDirectoryCertificateFilter,
  setDirectoryRouteFilter,
  setDirectoryStatusFilter,
  setDirectoryPage,
  setDirectoryPageSize,
  setDirectorySelectedIds,
  toggleDirectorySelectId,
  clearDirectorySelectedIds,
  setDirectoryQrModalRider,
} from "../../../store/slices/participantsSlice";
import { useParticipantDirectoryActions } from "./useParticipantDirectoryActions";
import { ParticipantExpandedDetails } from "./ParticipantExpandedDetails";

export function ParticipantDirectoryView({
  navigation,
  riders = [],
  adminKey: propAdminKey,
  refresh,
  onFeedback,
}) {
  const dispatch = useAppDispatch();
  const reduxKey = useAppSelector((state) => state.auth?.accessToken);
  const adminKey = propAdminKey || reduxKey;
  const [activeRiderId, setActiveRiderId] = useState(null);
  const activeRider = riders.find((rider) => rider.id === activeRiderId) || null;

  const {
    selectedIds,
    busy,
    batchProgress,
    searchText,
    certificateFilter,
    routeFilter,
    statusFilter,
    page,
    pageSize,
    qrModalRider,
    copiedId,
  } = useAppSelector((state) => state.participants.directory);

  const [certificateFile, setCertificateFile] = useState(null);
  const [paymentFilter, setPaymentFilter] = useState("all");
  const [registrationView,setRegistrationView]=useState({kind:'all',day:indiaDay()});
  useEffect(()=>{
    if(!navigation)return;
    setRegistrationView({kind:navigation.kind || 'all',day:navigation.day || indiaDay()});
    setPaymentFilter('all');
    dispatch(setDirectorySearchText(''));dispatch(setDirectoryRouteFilter('all'));
    dispatch(setDirectoryStatusFilter('all'));dispatch(setDirectoryCertificateFilter('all'));
    dispatch(clearDirectorySelectedIds());dispatch(setDirectoryPage(1));
    setActiveRiderId(navigation.participantId || null);
  },[navigation,dispatch]);


  const debouncedSearchText = useDebouncedValue(searchText.trim().toLowerCase(), 250);

  // Delivery Counts
  const certificateCounts = useMemo(() => calculateCertificateCounts(riders), [riders]);

  // Unique Routes
  const uniqueRoutes = useMemo(() => extractUniqueRoutes(riders), [riders]);

  // Filtering Directory
  const filteredRiders = useMemo(() => {
    return filterDirectoryRiders(filterRegistrationView(riders,registrationView), {
      certificateFilter,
      routeFilter,
      statusFilter,
      paymentFilter,
      searchText: debouncedSearchText,
    });
  }, [riders, registrationView, certificateFilter, routeFilter, statusFilter, paymentFilter, debouncedSearchText]);

  // Pagination
  const {
    paginated: paginatedRiders,
    totalPages,
    currentPage,
  } = useMemo(() => {
    return paginateDirectoryRiders(filteredRiders, page, pageSize);
  }, [filteredRiders, page, pageSize]);

  // Selection Sets
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const checkedInSelected = useMemo(
    () => riders.filter((r) => selectedSet.has(r.id) && r.status === "checked_in"),
    [riders, selectedSet]
  );
  const riderPassSelected = useMemo(
    () =>
      riders.filter(
        (r) =>
          selectedSet.has(r.id) &&
          r.payment_status === "paid" &&
          r.status !== "cancelled"
      ),
    [riders, selectedSet]
  );

  const allVisibleSelected =
    paginatedRiders.length > 0 &&
    paginatedRiders.every((r) => selectedSet.has(r.id));

  const toggleSelect = useCallback(
    (id) => {
      dispatch(toggleDirectorySelectId(id));
    },
    [dispatch]
  );

  const toggleSelectPage = useCallback(() => {
    const pageIds = paginatedRiders.map((r) => r.id);
    if (allVisibleSelected) {
      dispatch(
        setDirectorySelectedIds(selectedIds.filter((id) => !pageIds.includes(id)))
      );
    } else {
      dispatch(
        setDirectorySelectedIds(Array.from(new Set([...selectedIds, ...pageIds])))
      );
    }
  }, [allVisibleSelected, paginatedRiders, selectedIds, dispatch]);

  const clearSelection = useCallback(() => {
    dispatch(clearDirectorySelectedIds());
  }, [dispatch]);

  const openDetails = useCallback((id) => setActiveRiderId(id), []);

  const {
    copyToClipboard,
    deleteSelected,
    changeStatus,
    saveGuardianConsent,
    sendFollowupLink,
    bulkSetStatus,
    generateRiderPasses,
    previewRiderPass,
    generateCertificates,
    previewCertificate,
    sendUploadedCertificates,
  } = useParticipantDirectoryActions({
    adminKey,
    selectedIds,
    riderPassSelected,
    checkedInSelected,
    certificateFile,
    setCertificateFile,
    refresh,
    onFeedback,
  });

  return (
    <div className="space-y-5">
      {/* 1. TOP LIVE FINANCIAL & REVENUE SUMMARY STRIP */}
      <ParticipantFinanceSummaryStrip riders={riders} />

      {/* 2. FILTER & SEARCH TOOLBAR CARD */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50 p-4">
        <div><p className="text-sm font-bold text-blue-950">{registrationViewLabel(registrationView)}</p><p className="mt-1 text-xs text-blue-900">{filteredRiders.length} matching participants · newest first. Payment status is shown separately.</p></div>
        <div className="flex flex-wrap gap-2">
          <select aria-label="Registration period" value={registrationView.kind} className="min-h-10 rounded-lg border border-blue-300 bg-white px-3 text-sm" onChange={event=>{setRegistrationView({kind:event.target.value,day:indiaDay()});dispatch(setDirectoryPage(1));dispatch(clearDirectorySelectedIds());}}>
            <option value="all">All participants</option><option value="registered_today">Registered today (IST)</option><option value="confirmed_today">Confirmed today (IST)</option><option value="pending">Awaiting payment or review</option>
          </select>
          {registrationView.kind!=='all'&&<button type="button" className="min-h-10 rounded-lg border border-blue-300 bg-white px-3 text-sm font-semibold" onClick={()=>{setRegistrationView({kind:'all',day:indiaDay()});dispatch(setDirectoryPage(1));dispatch(clearDirectorySelectedIds());}}>Clear period filter</button>}
        </div>
      </div>
      <ParticipantDirectoryToolbar
        searchText={searchText}
        onSearchTextChange={(val) => dispatch(setDirectorySearchText(val))}
        onSearchChange={(val) => dispatch(setDirectorySearchText(val))}
        certificateFilter={certificateFilter}
        onCertificateChange={(val) => dispatch(setDirectoryCertificateFilter(val))}
        onCertificateFilterChange={(val) => dispatch(setDirectoryCertificateFilter(val))}
        certificateCounts={certificateCounts}
        routeFilter={routeFilter}
        onRouteChange={(val) => dispatch(setDirectoryRouteFilter(val))}
        routes={uniqueRoutes}
        uniqueRoutes={uniqueRoutes}
        statusFilter={statusFilter}
        onStatusChange={(val) => dispatch(setDirectoryStatusFilter(val))}
        paymentFilter={paymentFilter}
        onPaymentChange={(value) => {
          setPaymentFilter(value);
          dispatch(setDirectoryPage(1));
        }}
        totalCount={riders.length}
        approvedCount={riders.filter((r) => r.status === "approved").length}
        checkedInCount={riders.filter((r) => r.status === "checked_in").length}
        selectedCount={selectedIds.length}
        busy={busy}
        onDeleteSelected={deleteSelected}
      />

      {/* BULK ACTION BAR */}
      <ParticipantBulkActionBar
        selectedCount={selectedIds.length}
        busy={busy}
        batchProgress={batchProgress}
        certificateFile={certificateFile}
        onCertificateFileChange={setCertificateFile}
        riderPassSelectedCount={riderPassSelected.length}
        checkedInSelectedCount={checkedInSelected.length}
        onBulkStatus={bulkSetStatus}
        onGeneratePasses={() => generateRiderPasses()}
        onPreviewPass={() => previewRiderPass()}
        onGenerateCertificates={() => generateCertificates()}
        onPreviewCertificate={() => previewCertificate()}
        onSendUploadedCertificates={sendUploadedCertificates}
        onDeleteSelected={deleteSelected}
        onClearSelection={clearSelection}
      />

      {/* DIRECTORY TABLE & PAGINATION */}
      <ParticipantDirectoryTable
        paginatedRiders={paginatedRiders}
        selectedSet={selectedSet}
        allVisibleSelected={allVisibleSelected}
        copiedId={copiedId}
        onToggleSelectPage={toggleSelectPage}
        onToggleSelect={toggleSelect}
        onOpenDetails={openDetails}
        onCopyId={copyToClipboard}
        onChangeStatus={changeStatus}
        currentPage={currentPage}
        pageSize={pageSize}
        totalPages={totalPages}
        totalItems={filteredRiders.length}
        onPageChange={(p) => dispatch(setDirectoryPage(p))}
        onPageSizeChange={(sz) => dispatch(setDirectoryPageSize(sz))}
      />

      {activeRider && (
        <ParticipantExpandedDetails
          key={activeRider.id}
          rider={activeRider}
          onClose={() => setActiveRiderId(null)}
          onSaveGuardianConsent={saveGuardianConsent}
          onSendFollowupLink={sendFollowupLink}
          onShowQr={(r) => dispatch(setDirectoryQrModalRider(r))}
          copyToClipboard={copyToClipboard}
          copiedId={copiedId}
          previewRiderPass={previewRiderPass}
          generateRiderPasses={(ids) => generateRiderPasses(ids)}
          previewCertificate={previewCertificate}
          generateCertificates={(ids) => generateCertificates(ids)}
          busy={busy}
        />
      )}

      {/* QR MODAL LIGHTBOX */}
      <ParticipantQrModal
        rider={qrModalRider}
        onClose={() => dispatch(setDirectoryQrModalRider(null))}
      />
    </div>
  );
}

export default ParticipantDirectoryView;

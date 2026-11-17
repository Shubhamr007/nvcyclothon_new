import React, { memo, useMemo } from "react";
import { ParticipantDirectoryRow } from "./ParticipantDirectoryRow";
import { TablePagination } from "../components/TablePagination";

export const ParticipantDirectoryTable = memo(function ParticipantDirectoryTable({
  paginatedRiders = [],
  allVisibleSelected = false,
  onToggleSelectPage,
  selectedSet,
  copiedId,
  onToggleSelect,
  onOpenDetails,
  onCopyId,
  onCopyText,
  onChangeStatus,
  currentPage,
  page,
  totalPages = 1,
  pageSize = 20,
  totalItems = 0,
  onPageChange,
  onPageSizeChange,
}) {
  const activePage = currentPage || page || 1;
  const handleCopy = onCopyId || onCopyText;

  const safeSelectedSet = useMemo(() => {
    if (!selectedSet) return new Set();
    return selectedSet instanceof Set ? selectedSet : new Set(selectedSet);
  }, [selectedSet]);

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
      <div className="overflow-x-auto" role="region" aria-label="Participant directory, scroll horizontally for more columns" tabIndex={0}>
        <table className="min-w-[760px] w-full text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 text-slate-900 font-bold">
            <tr>
              <th className="p-3.5 w-10 text-center">
                <input
                  type="checkbox"
                  checked={allVisibleSelected}
                  onChange={onToggleSelectPage}
                  className="accent-[#0078d4] h-4 w-4 rounded cursor-pointer"
                  aria-label="Select all on this page"
                />
              </th>
              <th className="p-3.5 w-10 text-center">
                <span className="sr-only">View participant details</span>
              </th>
              <th className="p-3.5 font-bold text-slate-900 text-xs">Rider ID & Name</th>
              <th className="p-3.5 font-bold text-slate-900 text-xs">Contact</th>
              <th className="p-3.5 font-bold text-slate-900 text-xs">Route & Payment</th>
              <th className="p-3.5 font-bold text-slate-900 text-xs">Status / Check-in</th>
              <th className="p-3.5 font-bold text-slate-900 text-xs text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {paginatedRiders.length === 0 ? (
              <tr>
                <td colSpan={7} className="p-12 text-center text-xs text-slate-500">
                  No participants matched the active search or filters.
                </td>
              </tr>
            ) : (
              paginatedRiders.map((rider) => (
                <ParticipantDirectoryRow
                  key={rider.id}
                  rider={rider}
                  isChecked={safeSelectedSet.has(rider.id)}
                  copiedId={copiedId}
                  onToggleSelect={onToggleSelect}
                  onOpenDetails={onOpenDetails}
                  onCopyId={handleCopy}
                  onChangeStatus={onChangeStatus}
                />
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* PAGINATION FOOTER */}
      <TablePagination
        currentPage={activePage}
        totalPages={totalPages}
        pageSize={pageSize}
        totalItems={totalItems}
        onPageChange={onPageChange}
        onPageSizeChange={onPageSizeChange}
        itemLabel="participants"
      />
    </div>
  );
});

export default ParticipantDirectoryTable;

import { useEffect, useId } from 'react';
const drafts = new Set();
export function confirmLeaveAdminDrafts() {
  return !drafts.size || window.confirm('You have unsaved changes. Leave this page and discard them?');
}
export function useUnsavedChanges(dirty) {
  const id = useId();
  useEffect(() => {
    if (!dirty) return;
    drafts.add(id);
    const warn = (event) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload',warn);
    return () => { drafts.delete(id); window.removeEventListener('beforeunload',warn); };
  },[dirty,id]);
}

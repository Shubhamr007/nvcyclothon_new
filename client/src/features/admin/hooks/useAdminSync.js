import { useEffect, useRef, useState, useCallback } from 'react';
import { createAuthenticatedEventStream } from '../../../api/eventStream';
import { apiUrl, adminRequest } from '../../../api/http';
import { createAdminSyncController } from './adminSyncController';

export function useAdminSync({ accessToken, onSync, enabled = true }) {
  const [syncStatus, setSyncStatus] = useState('disconnected');
  const [lastSyncedAt, setLastSyncedAt] = useState(Date.now());
  const [lastEvent, setLastEvent] = useState(null);
  const onSyncRef = useRef(onSync);
  const controllerRef = useRef(null);
  const cursorRef = useRef({});
  onSyncRef.current = onSync;

  useEffect(() => {
    if (!enabled || !accessToken) { cursorRef.current = {}; setSyncStatus('disconnected'); return; }
    const controller = createAdminSyncController({
      cursor: cursorRef.current,
      connect: () => createAuthenticatedEventStream(apiUrl('/admin/events/stream'), accessToken),
      readStatus: () => adminRequest('/sync/status', accessToken),
      refresh: (event) => onSyncRef.current?.(event),
      broadcast: (event) => window.dispatchEvent(new CustomEvent('nv:admin-sync', { detail: event })),
      onStatus: setSyncStatus,
      onSynced: (event) => { setLastSyncedAt(Date.now()); setLastEvent(event); },
      isVisible: () => document.visibilityState !== 'hidden',
      subscribeVisibility: (callback) => {
        document.addEventListener('visibilitychange', callback);
        return () => document.removeEventListener('visibilitychange', callback);
      },
    });
    controllerRef.current = controller;
    controller.start();
    return () => { controller.stop(); if (controllerRef.current === controller) controllerRef.current = null; };
  }, [accessToken, enabled]);

  const triggerRefresh = useCallback(() => controllerRef.current?.refreshNow() || Promise.resolve(), []);
  return { syncStatus, lastSyncedAt, lastEvent, triggerRefresh };
}

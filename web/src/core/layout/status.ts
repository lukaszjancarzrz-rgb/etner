import { useSyncExternalStore } from 'react';
import { bus } from '../api.js';
import { outbox, uploadProgress } from '../outbox.js';
import { sync } from '../sync.js';

export const useOnline = () =>
  useSyncExternalStore((f) => { addEventListener('online', f); addEventListener('offline', f); return () => { removeEventListener('online', f); removeEventListener('offline', f); }; }, () => navigator.onLine);

export const useQueued = () =>
  useSyncExternalStore((f) => { bus.addEventListener('outbox', f); return () => bus.removeEventListener('outbox', f); }, () => outbox.pending());

/** Zapisy odrzucone przez serwer, zachowane w telefonie. */
export const useOdrzucone = () =>
  useSyncExternalStore((f) => { bus.addEventListener('outbox-odrzucone', f); return () => bus.removeEventListener('outbox-odrzucone', f); }, () => outbox.odrzucone());

/** Postęp wysyłania zdjęć bieżącego zapisu (null = nic nie idzie). */
export const useUploadProgress = () =>
  useSyncExternalStore((f) => { bus.addEventListener('outbox-upload', f); return () => bus.removeEventListener('outbox-upload', f); }, uploadProgress);

const desk = typeof matchMedia === 'function' ? matchMedia('(min-width: 1100px)') : undefined;
/** Komputer (≥1100 px, jak breakpoint `desk`). */
export const useDesk = () =>
  useSyncExternalStore((f) => { desk?.addEventListener('change', f); return () => desk?.removeEventListener('change', f); }, () => !!desk?.matches);

/** Pierwsza synchronizacja tej sesji za nami (albo nieudana bez sieci). */
export const useSynced = () =>
  useSyncExternalStore((f) => { bus.addEventListener('synced', f); return () => bus.removeEventListener('synced', f); }, () => sync.tried);

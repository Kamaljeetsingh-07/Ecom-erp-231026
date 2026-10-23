'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { ContentAutosave, type SaveStatus } from './content-autosave';
import { toast } from '@/hooks/use-toast';

// Both image text editors share this cooldown so concurrent saves stay quiet.
let lastSavedToastAt = 0;

export function useContentAutosave<T>(key: string, save: (value: T) => Promise<void>) {
  const [status, setStatus] = useState<SaveStatus>('idle');
  const [backup, setBackup] = useState(true);
  const saveRef = useRef(save);
  saveRef.current = save;
  // The owning editor is keyed by user/company/SKU/platform and open session.
  const controller = useMemo(() => {
    let hasChanges = false;
    return new ContentAutosave<T>(key, (value) => saveRef.current(value), {
    getItem: (name) => window.localStorage.getItem(name),
    setItem: (name, value) => window.localStorage.setItem(name, value),
    removeItem: (name) => window.localStorage.removeItem(name),
    }, (next, available) => {
      setStatus(next);
      setBackup(available);
      if (next === 'pending') hasChanges = true;
      if (next === 'saved' && hasChanges) {
        hasChanges = false;
        const now = Date.now();
        if (now - lastSavedToastAt >= 4000) {
          lastSavedToastAt = now;
          toast({
            title: 'Saved',
            className: 'ml-auto w-auto min-w-[120px] max-w-[180px] px-3 py-2 pr-8',
            duration: 1800,
            type: 'background',
          });
        }
      }
    });
  }, [key]);

  useEffect(() => {
    controller.activate();
    const flush = () => { void controller.flush(); };
    const hidden = () => { if (document.visibilityState === 'hidden') flush(); };
    const leaving = (event: BeforeUnloadEvent) => {
      if (controller.hasPending()) {
        flush();
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('online', flush);
    window.addEventListener('pagehide', flush);
    window.addEventListener('beforeunload', leaving);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      window.removeEventListener('online', flush);
      window.removeEventListener('pagehide', flush);
      window.removeEventListener('beforeunload', leaving);
      document.removeEventListener('visibilitychange', hidden);
      controller.dispose();
    };
  }, [controller]);

  const message = status === 'error'
    ? `Save failed — retrying. ${backup ? 'Draft backed up on this browser.' : 'Keep this tab open; browser backup unavailable.'}`
    : status === 'saving' ? 'Saving…'
    : status === 'pending' ? (backup ? 'Unsaved changes · draft backed up' : 'Unsaved changes · browser backup unavailable')
    : status === 'saved' ? 'All changes saved' : 'Autosave enabled · 300 ms';
  return { controller, status, message };
}

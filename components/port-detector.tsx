"use client";

import { useEffect, useState } from 'react';

export default function PortDetector() {
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;

    const timeoutFetch = async (url: string, ms = 1200) => {
      try {
        const controller = new AbortController();
        const id = setTimeout(() => controller.abort(), ms);
        const res = await fetch(url, { signal: controller.signal });
        clearTimeout(id);
        return res.ok ? res : null;
      } catch {
        return null;
      }
    };

    (async () => {
      // First try same-origin
      const same = await timeoutFetch('/api/db');
      if (same) return; // all good

      // Probe common nearby ports
      const ports = [3000];
      for (const p of ports) {
        // skip current origin port to avoid duplicate
        if (window.location.port === String(p)) continue;
        const url = `${window.location.protocol}//${window.location.hostname}:${p}/api/db`;
        const res = await timeoutFetch(url);
        if (res) {
          if (!mounted) return;
          setMessage(`Dev server reachable at ${window.location.hostname}:${p} — open http://${window.location.hostname}:${p}`);
          return;
        }
      }

      if (!mounted) return;
      setMessage('API not reachable on this origin. If you started the dev server on a different port, open that URL (check terminal).');
    })();

    return () => {
      mounted = false;
    };
  }, []);

  if (!message) return null;

  return (
    <div style={{ padding: '8px 12px', background: '#fff3c4', border: '1px solid #f5e1a8', borderRadius: 6, color: '#423000', fontSize: 13 }}>
      {message}
    </div>
  );
}

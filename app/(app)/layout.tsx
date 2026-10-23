'use client';

import { useEffect } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { useApp } from '@/lib/app-context';
import { AppShell } from '@/components/app-shell';
import { Boxes } from 'lucide-react';
import { canModule, MODULES, moduleForPath } from '@/lib/module-permissions';
import type { UserRole } from '@/lib/supabase';
import PortDetector from '@/components/port-detector';

export default function AuthenticatedLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { session, loading } = useApp();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (!loading && !session) router.replace('/');
  }, [session, loading, router]);

  useEffect(() => {
    if (!session) return;
    const feature = moduleForPath(pathname);
    const first = MODULES.find((item) => canModule(session, item.id));
    if (feature && !canModule(session, feature) && first && pathname !== first.path) router.replace(first.path);
  }, [session, pathname, router]);

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-3">
          <div className="flex h-12 w-12 animate-pulse items-center justify-center rounded-xl bg-primary/10">
            <Boxes className="h-6 w-6 text-primary" />
          </div>
          <p className="text-sm text-muted-foreground">Loading workspace…</p>
          <div className="mt-3">
            <PortDetector />
          </div>
        </div>
      </div>
    );
  }

  if (!session) return null;

  const feature = moduleForPath(pathname);
  if (feature && !canModule(session, feature)) return <AppShell><div className="rounded-xl border bg-card p-8"><h1 className="text-lg font-semibold">Access not assigned</h1><p className="mt-2 text-sm text-muted-foreground">Ask your administrator to enable this feature for your company.</p></div></AppShell>;
  return <AppShell>{children}</AppShell>;
}

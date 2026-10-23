import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** Compact, consistent summaries for catalog, finance and operations screens. */
export function ErpMetric({ label, value, icon, detail, tone = 'primary' }: {
  label: string; value: string | number; icon?: ReactNode; detail?: string;
  tone?: 'primary' | 'success' | 'warning';
}) {
  return <section className="erp-metric min-w-0 rounded-md border bg-card px-3 py-2.5" aria-label={label}>
    <div className="flex items-center justify-between gap-2">
      <p className="text-[11px] font-medium leading-4 text-muted-foreground">{label}</p>
      {icon && <span className={cn('shrink-0 [&>svg]:h-4 [&>svg]:w-4', tone === 'success' ? 'text-success' : tone === 'warning' ? 'text-warning' : 'text-primary')}>{icon}</span>}
    </div>
    <p className="mt-1 break-words text-xl font-semibold leading-7 tracking-tight tabular-nums" title={String(value)}>{value}</p>
    {detail && <p className="mt-0.5 text-[11px] text-muted-foreground">{detail}</p>}
  </section>;
}

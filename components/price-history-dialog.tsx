'use client';

import { useEffect, useState } from 'react';
import { supabase, type PriceHistory, type Sku } from '@/lib/supabase';
import { formatCurrency, formatDate } from '@/lib/hooks';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';

type Props = {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  sku: Sku | null;
};

export function PriceHistoryDialog({ open, onOpenChange, sku }: Props) {
  const [history, setHistory] = useState<PriceHistory[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!sku || !open) return;
    setLoading(true);
    (async () => {
      const { data } = await supabase
        .from('price_history')
        .select('*')
        .eq('sku_id', sku.id)
        .order('effective_from', { ascending: false });
      setHistory((data as PriceHistory[]) || []);
      setLoading(false);
    })();
  }, [sku, open]);

  if (!sku) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[80vh]">
        <DialogHeader>
          <DialogTitle>Price History — {sku.sku_code}</DialogTitle>
        </DialogHeader>
        <div className="flex items-center gap-4 rounded-lg border bg-muted/30 p-4">
          <div>
            <p className="text-xs text-muted-foreground">Current MRP</p>
            <p className="text-lg font-semibold">{formatCurrency(sku.current_mrp)}</p>
          </div>
          <div className="h-8 w-px bg-border" />
          <div>
            <p className="text-xs text-muted-foreground">Current Selling Price</p>
            <p className="text-lg font-semibold">{formatCurrency(sku.current_selling_price)}</p>
          </div>
          <div className="h-8 w-px bg-border" />
          <div>
            <p className="text-xs text-muted-foreground">Description</p>
            <p className="text-sm font-medium">{sku.description ?? '—'}</p>
          </div>
        </div>

        <ScrollArea className="max-h-[400px] rounded-lg border">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-muted/80 backdrop-blur">
              <tr>
                <th className="px-4 py-2.5 text-left font-semibold">Price Type</th>
                <th className="px-4 py-2.5 text-right font-semibold">Value</th>
                <th className="px-4 py-2.5 text-left font-semibold">Effective From</th>
                <th className="px-4 py-2.5 text-left font-semibold">Effective To</th>
                <th className="px-4 py-2.5 text-left font-semibold">Status</th>
                <th className="px-4 py-2.5 text-left font-semibold">Changed By</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={6} className="px-4 py-8 text-center text-muted-foreground">Loading…</td></tr>
              ) : history.length === 0 ? (
                <tr><td colSpan={6} className="px-4 py-8 text-center text-muted-foreground">No price history recorded.</td></tr>
              ) : (
                history.map((h) => (
                  <tr key={h.id} className="border-t hover:bg-muted/40">
                    <td className="px-4 py-2.5 font-medium">{h.price_type}</td>
                    <td className="px-4 py-2.5 text-right font-mono">{formatCurrency(h.price_value)}</td>
                    <td className="px-4 py-2.5">{formatDate(h.effective_from)}</td>
                    <td className="px-4 py-2.5">{h.effective_to ? formatDate(h.effective_to) : '—'}</td>
                    <td className="px-4 py-2.5">
                      {h.effective_to === null ? (
                        <Badge className="bg-success/10 text-success border-success/20">Active</Badge>
                      ) : (
                        <Badge variant="outline" className="text-muted-foreground">Superseded</Badge>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-muted-foreground">{h.changed_by ?? '—'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </ScrollArea>
      </DialogContent>
    </Dialog>
  );
}

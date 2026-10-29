'use client';

import { useEffect, useState, useCallback } from 'react';
import { supabase } from './supabase';

export function useLookupData() {
  const [productTypes, setProductTypes] = useState<string[]>([]);
  const [productSeries, setProductSeries] = useState<string[]>([]);
  const [productSegments, setProductSegments] = useState<string[]>([]);

  useEffect(() => {
    (async () => {
      const [t, s, seg] = await Promise.all([
        supabase.from('product_types').select('name').order('name'),
        supabase.from('product_series').select('name').order('name'),
        supabase.from('product_segments').select('name').order('name'),
      ]);
      setProductTypes((t.data?.map((r: { name: string }) => r.name) as string[]) || []);
      setProductSeries((s.data?.map((r: { name: string }) => r.name) as string[]) || []);
      setProductSegments((seg.data?.map((r: { name: string }) => r.name) as string[]) || []);
    })();
  }, []);

  return { productTypes, productSeries, productSegments };
}

export function useSkus(companyId: string | null, includeDisabled = false) {
  const [skus, setSkus] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);

  const refresh = useCallback(() => setRefreshKey((k) => k + 1), []);

  useEffect(() => {
    if (!companyId) return;
    setLoading(true);
    (async () => {
      let request = supabase
        .from('skus')
        .select('*')
        .eq('company_id', companyId);
      if (!includeDisabled) request = request.eq('is_enabled', true);
      const { data, error } = await request.order('sku_code');
      if (!error) setSkus(data || []);
      setLoading(false);
    })();
  }, [companyId, refreshKey]);

  return { skus, loading, refresh };
}

export function formatCurrency(val: number | null | undefined): string {
  if (val == null) return '—';
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(val);
}

export function formatDate(val: string | null | undefined): string {
  if (!val) return '—';
  return new Date(val).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

import { supabase } from './supabase';

const writes = new Map<string, Promise<unknown>>();
const recordIds = new Map<string, string>();

export async function saveContentRecord(
  table: 'cms_content' | 'images', companyId: string, skuId: string, platform: string,
  values: Record<string, unknown>,
) {
  const key = `${table}:${companyId}:${skuId}:${platform}`;
  const previous = writes.get(key) ?? Promise.resolve();
  const next = previous.catch(() => {}).then(() => persist(table, companyId, skuId, platform, values));
  writes.set(key, next);
  try { return await next; }
  finally { if (writes.get(key) === next) writes.delete(key); }
}

async function persist(
  table: 'cms_content' | 'images', companyId: string, skuId: string, platform: string,
  values: Record<string, unknown>,
) {
  const key = `${table}:${companyId}:${skuId}:${platform}`;
  // Re-read on retries too: the previous insert may have committed even if its response was lost.
  let existing = recordIds.has(key) ? { id: recordIds.get(key)! } : null;
  if (!existing) {
    const { data, error: readError } = await supabase.from(table).select('id')
      .eq('company_id', companyId).eq('sku_id', skuId).eq('platform', platform).keepalive().maybeSingle();
    if (readError) throw new Error(readError.message);
    existing = data;
  }
  const query = existing
    ? table === 'cms_content'
      ? supabase.from(table).update(values).eq('company_id', companyId).eq('sku_id', skuId).eq('platform', platform)
      : supabase.from(table).update(values).eq('id', existing.id).eq('company_id', companyId)
    : supabase.from(table).insert({ ...values, company_id: companyId, sku_id: skuId, platform });
  try {
    const { data, error } = await query.keepalive().single();
    if (error) throw new Error(error.message);
    recordIds.set(key, data.id);
    return { id: data.id, action: existing ? 'UPDATE' : 'INSERT', record: data };
  } catch (error) {
    recordIds.delete(key);
    throw error;
  }
}

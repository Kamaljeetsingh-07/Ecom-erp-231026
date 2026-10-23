'use client';
import { canModule } from '@/lib/module-permissions';

import { useEffect, useState } from 'react';
import { Loader2, Plus, Save, Trash2 } from 'lucide-react';
import { useApp } from '@/lib/app-context';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from '@/hooks/use-toast';
import {
  createDefaultAmazonFeeConfig,
  type ClosingFeeTier,
  type ReferralFeeRule,
  type WeightFeeRule,
} from '@/lib/pricing-calculator';

const numberValue = (value: string) => Number(value);

/** Admin-owned pricing policy. The calculator only reads this saved company policy. */
export function PricingPolicyForm() {
  const { currentCompanyId, currentRole, session } = useApp();
  const isAdmin = canModule(session, 'pricing_policy', 'edit');
  const [amazonDiscount, setAmazonDiscount] = useState(50);
  const [amazonMargin, setAmazonMargin] = useState(20);
  const [amazonPacking, setAmazonPacking] = useState(6);
  const [amazonReturn, setAmazonReturn] = useState(18.9);
  const [amazonMarketing, setAmazonMarketing] = useState(14.5);
  const [flipkartDiscount, setFlipkartDiscount] = useState(50);
  const [flipkartMargin, setFlipkartMargin] = useState(25);
  const [referralMinimumOrderValue, setReferralMinimumOrderValue] = useState(1000);
  const [referralDefaultPercent, setReferralDefaultPercent] = useState(12);
  const [referralRules, setReferralRules] = useState<ReferralFeeRule[]>(() => createDefaultAmazonFeeConfig().referralRules);
  const [closingFeeTiers, setClosingFeeTiers] = useState<ClosingFeeTier[]>(() => createDefaultAmazonFeeConfig().closingFeeTiers);
  const [weightFeeRules, setWeightFeeRules] = useState<WeightFeeRule[]>(() => createDefaultAmazonFeeConfig().weightFeeRules);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    async function loadPolicy() {
      if (!currentCompanyId) return;
      setLoading(true);
      const defaults = createDefaultAmazonFeeConfig();
      setAmazonDiscount(50); setAmazonMargin(20); setAmazonPacking(6); setAmazonReturn(18.9); setAmazonMarketing(14.5);
      setFlipkartDiscount(50); setFlipkartMargin(25);
      setReferralMinimumOrderValue(defaults.referralMinimumOrderValue);
      setReferralDefaultPercent(defaults.referralDefaultPercent);
      setReferralRules(defaults.referralRules); setClosingFeeTiers(defaults.closingFeeTiers); setWeightFeeRules(defaults.weightFeeRules);
      try {
        const response = await fetch(`/api/pricing-config?company_id=${currentCompanyId}`);
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Policy could not be loaded');
        const config = result.data;
        if (!config) return;
        if (config.amazonDiscount !== undefined) setAmazonDiscount(config.amazonDiscount);
        if (config.amazonMargin !== undefined) setAmazonMargin(config.amazonMargin);
        if (config.amazonPacking !== undefined) setAmazonPacking(config.amazonPacking);
        if (config.amazonReturn !== undefined) setAmazonReturn(config.amazonReturn);
        if (config.amazonMarketing !== undefined) setAmazonMarketing(config.amazonMarketing);
        if (config.flipkartDiscount !== undefined) setFlipkartDiscount(config.flipkartDiscount);
        if (config.flipkartMargin !== undefined) setFlipkartMargin(config.flipkartMargin);
        if (config.referralMinimumOrderValue !== undefined) setReferralMinimumOrderValue(config.referralMinimumOrderValue);
        if (config.referralDefaultPercent !== undefined) setReferralDefaultPercent(config.referralDefaultPercent);
        if (Array.isArray(config.referralRules)) setReferralRules(config.referralRules);
        if (Array.isArray(config.closingFeeTiers)) setClosingFeeTiers(config.closingFeeTiers);
        if (Array.isArray(config.weightFeeRules)) setWeightFeeRules(config.weightFeeRules);
      } catch (error: any) {
        toast({ title: 'Could not load policy', description: error.message, variant: 'destructive' });
      } finally {
        setLoading(false);
      }
    }
    loadPolicy();
  }, [currentCompanyId]);

  const savePolicy = async () => {
    if (!currentCompanyId || !isAdmin) return;
    setSaving(true);
    try {
      const config = { amazonDiscount, amazonMargin, amazonPacking, amazonReturn, amazonMarketing, flipkartDiscount, flipkartMargin, referralMinimumOrderValue, referralDefaultPercent, referralRules, closingFeeTiers, weightFeeRules };
      const response = await fetch('/api/pricing-config', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ company_id: currentCompanyId, config }) });
      const result = await response.json();
      if (!response.ok || result.error) throw new Error(result.error || 'Policy could not be saved');
      toast({ title: 'Pricing policy saved', description: 'The calculator will now use these company rules.' });
    } catch (error: any) {
      toast({ title: 'Could not save policy', description: error.message, variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  const updateReferral = (index: number, patch: Partial<ReferralFeeRule>) => setReferralRules((rules) => rules.map((rule, i) => i === index ? { ...rule, ...patch } : rule));
  const updateClosing = (index: number, patch: Partial<ClosingFeeTier>) => setClosingFeeTiers((tiers) => tiers.map((tier, i) => i === index ? { ...tier, ...patch } : tier));
  const updateWeight = (index: number, patch: Partial<WeightFeeRule>) => setWeightFeeRules((rules) => rules.map((rule, i) => i === index ? { ...rule, ...patch } : rule));

  if (!isAdmin) return <div className="rounded-md border bg-card p-6 text-sm text-muted-foreground">Only an admin can view and change the saved pricing policy.</div>;
  if (loading) return <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading pricing policy…</div>;

  return <div className="space-y-4">
    <div className="flex flex-col gap-2 border-b pb-3 sm:flex-row sm:items-center sm:justify-between">
      <div><h1 className="text-xl font-bold">Pricing Policy</h1><p className="text-xs text-muted-foreground">Saved company rules used by the Pricing Calculator. Changes do not alter historical orders.</p></div>
      <Button size="sm" className="h-8 text-xs" onClick={savePolicy} disabled={saving}>{saving ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Save className="mr-1.5 h-3.5 w-3.5" />}Save Policy</Button>
    </div>

    <section className="rounded-md border bg-card p-3"><h2 className="mb-3 text-sm font-semibold">Marketplace cost drivers</h2><div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      {[["Amazon purchase discount %", amazonDiscount, setAmazonDiscount], ["Amazon margin %", amazonMargin, setAmazonMargin], ["Packing %", amazonPacking, setAmazonPacking], ["Return loss %", amazonReturn, setAmazonReturn], ["Marketing %", amazonMarketing, setAmazonMarketing], ["Flipkart purchase discount %", flipkartDiscount, setFlipkartDiscount], ["Flipkart margin %", flipkartMargin, setFlipkartMargin]].map(([label, value, setValue]) => <label key={String(label)}><span className="text-[11px] text-muted-foreground">{String(label)}</span><Input type="number" min="0" max="100" step="0.1" className="mt-1 h-8 text-xs font-mono" value={Number(value)} onChange={(e) => (setValue as (value: number) => void)(numberValue(e.target.value))} /></label>)}
    </div></section>

    <section className="rounded-md border bg-card p-3 space-y-3"><div className="flex flex-wrap items-end gap-2"><div><h2 className="text-sm font-semibold">Amazon referral fees</h2><p className="text-[11px] text-muted-foreground">First matching category is applied.</p></div><label className="ml-auto w-36"><span className="text-[11px] text-muted-foreground">No fee up to ₹</span><Input type="number" min="0" className="mt-1 h-8 text-xs" value={referralMinimumOrderValue} onChange={(e) => setReferralMinimumOrderValue(numberValue(e.target.value))} /></label><label className="w-28"><span className="text-[11px] text-muted-foreground">Default %</span><Input type="number" min="0" max="100" step="0.1" className="mt-1 h-8 text-xs" value={referralDefaultPercent} onChange={(e) => setReferralDefaultPercent(numberValue(e.target.value))} /></label><Button type="button" variant="outline" size="sm" className="h-8 text-xs" onClick={() => setReferralRules((rules) => [...rules, { name: 'New category', keywords: '', percent: referralDefaultPercent }])}><Plus className="mr-1 h-3 w-3" />Add</Button></div>
      <div className="overflow-x-auto rounded border"><table className="min-w-[760px] w-full text-[11px]"><thead className="bg-muted/50 text-muted-foreground"><tr><th className="p-1.5 text-left">Rule</th><th className="p-1.5 text-left">Product-type keywords (comma separated)</th><th className="p-1.5">%</th><th className="p-1.5">Min ₹</th><th className="p-1.5">Max ₹</th><th /></tr></thead><tbody>{referralRules.map((rule, index) => <tr key={`${rule.name}-${index}`} className="border-t"><td className="p-1"><Input className="h-7 text-[11px]" value={rule.name} onChange={(e) => updateReferral(index, { name: e.target.value })} /></td><td className="p-1"><Input className="h-7 text-[11px]" value={rule.keywords} onChange={(e) => updateReferral(index, { keywords: e.target.value })} /></td><td className="p-1"><Input type="number" min="0" max="100" step="0.1" className="h-7 text-[11px]" value={rule.percent} onChange={(e) => updateReferral(index, { percent: numberValue(e.target.value) })} /></td><td className="p-1"><Input type="number" min="0" className="h-7 text-[11px]" value={rule.minAmount ?? ''} onChange={(e) => updateReferral(index, { minAmount: e.target.value === '' ? undefined : numberValue(e.target.value) })} /></td><td className="p-1"><Input type="number" min="0" className="h-7 text-[11px]" value={rule.maxAmount ?? ''} onChange={(e) => updateReferral(index, { maxAmount: e.target.value === '' ? null : numberValue(e.target.value) })} /></td><td className="p-1"><Button type="button" variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => setReferralRules((rules) => rules.filter((_, i) => i !== index))} aria-label={`Remove ${rule.name}`}><Trash2 className="h-3.5 w-3.5" /></Button></td></tr>)}</tbody></table></div>
    </section>

    <section className="rounded-md border bg-card p-3 space-y-3"><div className="flex items-center"><div><h2 className="text-sm font-semibold">Closing fee slabs</h2><p className="text-[11px] text-muted-foreground">First upper limit that includes the order value is used.</p></div><Button type="button" variant="outline" size="sm" className="ml-auto h-8 text-xs" onClick={() => setClosingFeeTiers((tiers) => [...tiers, { upTo: null, fee: 0 }])}><Plus className="mr-1 h-3 w-3" />Add slab</Button></div><div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">{closingFeeTiers.map((tier, index) => <div key={index} className="flex items-end gap-1 rounded border p-2"><label className="flex-1"><span className="text-[10px] text-muted-foreground">Up to ₹ (blank = no limit)</span><Input type="number" min="0" className="mt-1 h-7 text-xs" value={tier.upTo ?? ''} onChange={(e) => updateClosing(index, { upTo: e.target.value === '' ? null : numberValue(e.target.value) })} /></label><label className="w-20"><span className="text-[10px] text-muted-foreground">Fee ₹</span><Input type="number" min="0" className="mt-1 h-7 text-xs" value={tier.fee} onChange={(e) => updateClosing(index, { fee: numberValue(e.target.value) })} /></label><Button type="button" variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => setClosingFeeTiers((tiers) => tiers.filter((_, i) => i !== index))} aria-label="Remove closing slab"><Trash2 className="h-3.5 w-3.5" /></Button></div>)}</div></section>

    <section className="rounded-md border bg-card p-3 space-y-3"><div className="flex items-center"><div><h2 className="text-sm font-semibold">Weight handling slabs</h2><p className="text-[11px] text-muted-foreground">Extra fee is charged for every started extra-weight unit. Set it to zero for a flat fee.</p></div><Button type="button" variant="outline" size="sm" className="ml-auto h-8 text-xs" onClick={() => setWeightFeeRules((rules) => [...rules, { upTo: null, baseFee: 0, includedWeightKg: 0, additionalUnitKg: 1, additionalFee: 0 }])}><Plus className="mr-1 h-3 w-3" />Add slab</Button></div><div className="overflow-x-auto rounded border"><table className="min-w-[720px] w-full text-[11px]"><thead className="bg-muted/50 text-muted-foreground"><tr><th className="p-1.5">Up to kg</th><th className="p-1.5">Base ₹</th><th className="p-1.5">Included kg</th><th className="p-1.5">Extra unit kg</th><th className="p-1.5">Extra ₹</th><th /></tr></thead><tbody>{weightFeeRules.map((rule, index) => <tr key={index} className="border-t">{[[rule.upTo ?? '', (v: string) => updateWeight(index, { upTo: v === '' ? null : numberValue(v) })], [rule.baseFee, (v: string) => updateWeight(index, { baseFee: numberValue(v) })], [rule.includedWeightKg, (v: string) => updateWeight(index, { includedWeightKg: numberValue(v) })], [rule.additionalUnitKg, (v: string) => updateWeight(index, { additionalUnitKg: numberValue(v) })], [rule.additionalFee, (v: string) => updateWeight(index, { additionalFee: numberValue(v) })]].map(([value, onChange], column) => <td key={column} className="p-1"><Input type="number" min={column === 3 ? '0.001' : '0'} step="0.05" className="h-7 text-[11px]" value={Number(value) || ''} onChange={(e) => (onChange as (value: string) => void)(e.target.value)} /></td>)}<td className="p-1"><Button type="button" variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => setWeightFeeRules((rules) => rules.filter((_, i) => i !== index))} aria-label="Remove weight slab"><Trash2 className="h-3.5 w-3.5" /></Button></td></tr>)}</tbody></table></div></section>
  </div>;
}

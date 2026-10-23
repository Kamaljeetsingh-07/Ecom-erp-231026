'use client';

import { useState, useEffect } from 'react';
import { supabase, type Sku } from '@/lib/supabase';
import { useLookupData } from '@/lib/hooks';
import { useApp } from '@/lib/app-context';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { toast } from '@/hooks/use-toast';
import { priceChanged, priceValue } from '@/lib/sku-activity';

type Props = {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  sku?: Sku | null;
  onSaved: () => void;
};

export function SkuFormDialog({ open, onOpenChange, sku, onSaved }: Props) {
  const { currentCompanyId, session } = useApp();
  const { productTypes, productSeries, productSegments } = useLookupData();
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    amazon_status: 'unknown',
    flipkart_status: 'unknown',
    sku_code: '',
    prayag_code: '',
    description: '',
    color: '',
    product_type: '',
    sub_type: '',
    product_series: '',
    product_segment: '',
    current_mrp: '',
    current_selling_price: '',
  });

  useEffect(() => {
    if (sku) {
      setForm({
        amazon_status: sku.amazon_status || 'unknown',
        flipkart_status: sku.flipkart_status || 'unknown',
        sku_code: sku.sku_code,
        prayag_code: sku.prayag_code ?? '',
        description: sku.description ?? '',
        color: sku.color ?? '',
        product_type: sku.product_type ?? '',
        sub_type: sku.sub_type ?? '',
        product_series: sku.product_series ?? '',
        product_segment: sku.product_segment ?? '',
        current_mrp: sku.current_mrp?.toString() ?? '',
        current_selling_price: sku.current_selling_price?.toString() ?? '',
      });
    } else {
      setForm({
        amazon_status: 'unknown',
        flipkart_status: 'unknown',
        sku_code: '',
        prayag_code: '',
        description: '',
        color: '',
        product_type: '',
        sub_type: '',
        product_series: '',
        product_segment: '',
        current_mrp: '',
        current_selling_price: '',
      });
    }
  }, [sku, open]);

  const handleSave = async () => {
    if (!currentCompanyId || !form.sku_code.trim()) {
      toast({ title: 'SKU Code is required', variant: 'destructive' });
      return;
    }
    setSaving(true);
    const payload = {
      amazon_status: form.amazon_status,
      flipkart_status: form.flipkart_status,
      company_id: currentCompanyId,
      sku_code: form.sku_code.trim(),
      prayag_code: form.prayag_code.trim() || null,
      description: form.description.trim() || null,
      color: form.color.trim() || null,
      product_type: form.product_type || null,
      sub_type: form.sub_type.trim() || null,
      product_series: form.product_series || null,
      product_segment: form.product_segment || null,
      current_mrp: form.current_mrp ? parseFloat(form.current_mrp) : null,
      current_selling_price: form.current_selling_price ? parseFloat(form.current_selling_price) : null,
      updated_at: new Date().toISOString(),
    };

    try {
      if (sku) {
        // Update existing SKU
        const { error } = await supabase.from('skus').update(payload).eq('id', sku.id);
        if (error) throw error;

        // If MRP or SP changed, record price history
        await recordPriceHistory(sku, payload);

        // Audit log
        await supabase.from('audit_log').insert({
          company_id: currentCompanyId,
          table_name: 'skus',
          record_id: sku.id,
          action: 'UPDATE',
          changed_by: session?.fullName ?? 'unknown',
        });

        toast({ title: 'SKU updated successfully' });
      } else {
        // Insert new SKU
        const { data, error } = await supabase
          .from('skus')
          .insert({ ...payload, created_by: session?.fullName })
          .select()
          .single();
        if (error) throw error;

        // Record initial price history
        if (data && payload.current_mrp) {
          await supabase.from('price_history').insert({
            sku_id: data.id,
            company_id: currentCompanyId,
            price_type: 'MRP',
            price_value: payload.current_mrp,
            effective_from: new Date().toISOString().slice(0, 10),
            effective_to: null,
            changed_by: session?.fullName,
          });
        }
        if (data && payload.current_selling_price) {
          await supabase.from('price_history').insert({
            sku_id: data.id,
            company_id: currentCompanyId,
            price_type: 'Selling Price',
            price_value: payload.current_selling_price,
            effective_from: new Date().toISOString().slice(0, 10),
            effective_to: null,
            changed_by: session?.fullName,
          });
        }

        await supabase.from('audit_log').insert({
          company_id: currentCompanyId,
          table_name: 'skus',
          record_id: data.id,
          action: 'INSERT',
          changed_by: session?.fullName,
        });

        toast({ title: 'SKU created successfully' });
      }
      onSaved();
      onOpenChange(false);
    } catch (err: any) {
      toast({
        title: sku ? 'Failed to update SKU' : 'Failed to create SKU',
        description: err.message,
        variant: 'destructive',
      });
    } finally {
      setSaving(false);
    }
  };

  const recordPriceHistory = async (existing: Sku, payload: Record<string, any>) => {
    const today = new Date().toISOString().slice(0, 10);
    const newMrp = priceValue(payload.current_mrp);
    const newSp = priceValue(payload.current_selling_price);

    if (newMrp != null && priceChanged(existing.current_mrp, newMrp)) {
      // Close old MRP record
      await supabase
        .from('price_history')
        .update({ effective_to: today })
        .eq('sku_id', existing.id)
        .eq('price_type', 'MRP')
        .is('effective_to', null);
      // Insert new
      await supabase.from('price_history').insert({
        sku_id: existing.id,
        company_id: currentCompanyId!,
        price_type: 'MRP',
        price_value: newMrp,
        effective_from: today,
        effective_to: null,
        changed_by: session?.fullName,
      });
    }
    if (newSp != null && priceChanged(existing.current_selling_price, newSp)) {
      await supabase
        .from('price_history')
        .update({ effective_to: today })
        .eq('sku_id', existing.id)
        .eq('price_type', 'Selling Price')
        .is('effective_to', null);
      await supabase.from('price_history').insert({
        sku_id: existing.id,
        company_id: currentCompanyId!,
        price_type: 'Selling Price',
        price_value: newSp,
        effective_from: today,
        effective_to: null,
        changed_by: session?.fullName,
      });
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto scrollbar-thin">
        <DialogHeader>
          <DialogTitle>{sku ? 'Edit SKU' : 'Add New SKU'}</DialogTitle>
        </DialogHeader>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 py-2">
          {(['amazon_status', 'flipkart_status'] as const).map(key => <div key={key} className="space-y-1.5">
            <Label htmlFor={key}>{key === 'amazon_status' ? 'Amazon' : 'Flipkart'} listing status</Label>
            <Select value={form[key]} onValueChange={value => setForm({ ...form, [key]: value })}>
              <SelectTrigger id={key}><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="unknown">Not verified</SelectItem><SelectItem value="active">Active</SelectItem><SelectItem value="inactive">Inactive</SelectItem></SelectContent>
            </Select>
          </div>)}
          <p className="sm:col-span-2 text-xs text-muted-foreground">Manually maintained marketplace status. Update after checking the listing.</p>
          <div className="space-y-1.5">
            <Label>SKU Code <span className="text-destructive">*</span></Label>
            <Input
              value={form.sku_code}
              onChange={(e) => setForm({ ...form, sku_code: e.target.value })}
              placeholder="e.g. TSH-001"
              disabled={!!sku}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Prayag Code</Label>
            <Input
              value={form.prayag_code}
              onChange={(e) => setForm({ ...form, prayag_code: e.target.value })}
              placeholder="e.g. PRY-TS-001"
            />
          </div>
          <div className="sm:col-span-2 space-y-1.5">
            <Label>Description</Label>
            <Textarea
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Product description"
              rows={2}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Color</Label>
            <Input
              value={form.color}
              onChange={(e) => setForm({ ...form, color: e.target.value })}
              placeholder="e.g. Navy Blue"
            />
          </div>
          <div className="space-y-1.5">
            <Label>Product Type</Label>
            <Select
              value={form.product_type}
              onValueChange={(v) => setForm({ ...form, product_type: v })}
            >
              <SelectTrigger>
                <SelectValue placeholder="Select type" />
              </SelectTrigger>
              <SelectContent>
                {productTypes.map((t) => (
                  <SelectItem key={t} value={t}>{t}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Sub Type</Label>
            <Input
              value={form.sub_type}
              onChange={(e) => setForm({ ...form, sub_type: e.target.value })}
              placeholder="e.g. Single Lever, Pillar Cock"
            />
          </div>
          <div className="space-y-1.5">
            <Label>Product Series</Label>
            <Select
              value={form.product_series}
              onValueChange={(v) => setForm({ ...form, product_series: v })}
            >
              <SelectTrigger>
                <SelectValue placeholder="Select series" />
              </SelectTrigger>
              <SelectContent>
                {productSeries.map((s) => (
                  <SelectItem key={s} value={s}>{s}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Product Segment</Label>
            <Select
              value={form.product_segment}
              onValueChange={(v) => setForm({ ...form, product_segment: v })}
            >
              <SelectTrigger>
                <SelectValue placeholder="Select segment" />
              </SelectTrigger>
              <SelectContent>
                {productSegments.map((s) => (
                  <SelectItem key={s} value={s}>{s}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>MRP (Current)</Label>
            <Input
              type="number"
              value={form.current_mrp}
              onChange={(e) => setForm({ ...form, current_mrp: e.target.value })}
              placeholder="0.00"
            />
          </div>
          <div className="space-y-1.5">
            <Label>Selling Price (Current)</Label>
            <Input
              type="number"
              value={form.current_selling_price}
              onChange={(e) => setForm({ ...form, current_selling_price: e.target.value })}
              placeholder="0.00"
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={handleSave} disabled={saving}>
            {saving ? 'Saving…' : sku ? 'Update SKU' : 'Create SKU'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

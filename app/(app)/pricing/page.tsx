'use client';
import { canModule } from '@/lib/module-permissions';

import { useState, useMemo, useRef, useEffect } from 'react';
import Papa from 'papaparse';
import {
  Download,
  Search,
  ShoppingCart,
  ShoppingBag,
  Upload,
  Loader2,
  SlidersHorizontal,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Save,
  Plus,
  Trash2,
} from 'lucide-react';
import { useApp } from '@/lib/app-context';
import { useSkus } from '@/lib/hooks';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { supabase } from '@/lib/supabase';
import { toast } from '@/hooks/use-toast';
import {
  computeAmazonRow,
  computeFlipkartRow,
  createDefaultAmazonFeeConfig,
  type FlipkartPricingData,
  type ReferralFeeRule,
  type ClosingFeeTier,
  type SkuPricingData,
  type WeightFeeRule,
} from '@/lib/pricing-calculator';

export default function PricingPage() {
  const { currentCompanyId, currentRole, session } = useApp();
  const { skus, loading, refresh } = useSkus(currentCompanyId);

  const isAdmin = canModule(session, 'pricing', 'edit');

  const [activeMarketplace, setActiveMarketplace] = useState<string>('amazon');
  const [search, setSearch] = useState('');

  // 🎛️ Amazon Overhead Multipliers
  const [globalDiscount, setGlobalDiscount] = useState<number>(50);
  const [marginPercent, setMarginPercent] = useState<number>(20);
  const [packingPercent, setPackingPercent] = useState<number>(6);
  const [returnPercent, setReturnPercent] = useState<number>(18.9);
  const [marketingPercent, setMarketingPercent] = useState<number>(14.5);
  const [referralMinimumOrderValue, setReferralMinimumOrderValue] = useState<number>(1000);
  const [referralDefaultPercent, setReferralDefaultPercent] = useState<number>(12);
  const [referralRules, setReferralRules] = useState<ReferralFeeRule[]>(() => createDefaultAmazonFeeConfig().referralRules);
  const [closingFeeTiers, setClosingFeeTiers] = useState<ClosingFeeTier[]>(() => createDefaultAmazonFeeConfig().closingFeeTiers);
  const [weightFeeRules, setWeightFeeRules] = useState<WeightFeeRule[]>(() => createDefaultAmazonFeeConfig().weightFeeRules);

  // 🎛️ Flipkart Multipliers
  const [flipkartDiscount, setFlipkartDiscount] = useState<number>(50);
  const [flipkartMargin, setFlipkartMargin] = useState<number>(25);

  const [isSavingConfig, setIsSavingConfig] = useState(false);

  useEffect(() => {
    async function loadConfig() {
      if (!currentCompanyId) return;
      // Do not momentarily show the previous company's policy while this one loads.
      setGlobalDiscount(50);
      setMarginPercent(20);
      setPackingPercent(6);
      setReturnPercent(18.9);
      setMarketingPercent(14.5);
      setFlipkartDiscount(50);
      setFlipkartMargin(25);
      const feeDefaults = createDefaultAmazonFeeConfig();
      setReferralMinimumOrderValue(feeDefaults.referralMinimumOrderValue);
      setReferralDefaultPercent(feeDefaults.referralDefaultPercent);
      setReferralRules(feeDefaults.referralRules);
      setClosingFeeTiers(feeDefaults.closingFeeTiers);
      setWeightFeeRules(feeDefaults.weightFeeRules);
      try {
        const res = await fetch(`/api/pricing-config?company_id=${currentCompanyId}`);
        const result = await res.json();

        if (result.data) {
          const config = result.data;
          if (config.amazonDiscount !== undefined) setGlobalDiscount(config.amazonDiscount);
          if (config.amazonMargin !== undefined) setMarginPercent(config.amazonMargin);
          if (config.amazonPacking !== undefined) setPackingPercent(config.amazonPacking);
          if (config.amazonReturn !== undefined) setReturnPercent(config.amazonReturn);
          if (config.amazonMarketing !== undefined) setMarketingPercent(config.amazonMarketing);
          if (config.referralMinimumOrderValue !== undefined) setReferralMinimumOrderValue(config.referralMinimumOrderValue);
          if (config.referralDefaultPercent !== undefined) setReferralDefaultPercent(config.referralDefaultPercent);
          if (Array.isArray(config.referralRules)) setReferralRules(config.referralRules);
          if (Array.isArray(config.closingFeeTiers)) setClosingFeeTiers(config.closingFeeTiers);
          if (Array.isArray(config.weightFeeRules)) setWeightFeeRules(config.weightFeeRules);
          if (config.flipkartDiscount !== undefined) setFlipkartDiscount(config.flipkartDiscount);
          if (config.flipkartMargin !== undefined) setFlipkartMargin(config.flipkartMargin);
        }
      } catch (err) {
        console.error('Failed to load pricing config:', err);
      }
    }
    loadConfig();
  }, [currentCompanyId]);

  const handleSaveConfig = async () => {
    if (!currentCompanyId || !isAdmin) return;
    setIsSavingConfig(true);
    try {
      const config = {
        amazonDiscount: globalDiscount,
        amazonMargin: marginPercent,
        amazonPacking: packingPercent,
        amazonReturn: returnPercent,
        amazonMarketing: marketingPercent,
        referralMinimumOrderValue,
        referralDefaultPercent,
        referralRules,
        closingFeeTiers,
        weightFeeRules,
        flipkartDiscount: flipkartDiscount,
        flipkartMargin: flipkartMargin,
      };

      const res = await fetch('/api/pricing-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company_id: currentCompanyId, config }),
      });

      const result = await res.json();
      if (!res.ok || result.error) {
        throw new Error(result.error || 'Failed to save');
      }

      toast({ title: 'Success', description: 'Pricing policy saved successfully.' });
    } catch (err: any) {
      toast({ title: 'Error', description: err.message || 'Failed to save configuration', variant: 'destructive' });
    } finally {
      setIsSavingConfig(false);
    }
  };

  const updateReferralRule = (index: number, patch: Partial<ReferralFeeRule>) => {
    setReferralRules((rules) => rules.map((rule, ruleIndex) => ruleIndex === index ? { ...rule, ...patch } : rule));
  };

  const updateClosingTier = (index: number, patch: Partial<ClosingFeeTier>) => {
    setClosingFeeTiers((tiers) => tiers.map((tier, tierIndex) => tierIndex === index ? { ...tier, ...patch } : tier));
  };

  const updateWeightRule = (index: number, patch: Partial<WeightFeeRule>) => {
    setWeightFeeRules((rules) => rules.map((rule, ruleIndex) => ruleIndex === index ? { ...rule, ...patch } : rule));
  };

  // 📄 Pagination States
  const [pageSize, setPageSize] = useState<string>('50');
  const [currentPage, setCurrentPage] = useState<number>(1);

  const [isImporting, setIsImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // 🧮 1. Amazon Calculation Engine
  const computedAmazonRows = useMemo<SkuPricingData[]>(() => {
    if (!skus) return [];

    return skus.map((item) => computeAmazonRow(item, globalDiscount, {
      marginPercent,
      packingPercent,
      returnPercent,
      marketingPercent,
      referralMinimumOrderValue,
      referralDefaultPercent,
      referralRules,
      closingFeeTiers,
      weightFeeRules,
    }));
  }, [skus, globalDiscount, marginPercent, packingPercent, returnPercent, marketingPercent, referralMinimumOrderValue, referralDefaultPercent, referralRules, closingFeeTiers, weightFeeRules]);

  // 🧮 2. Flipkart Calculation Engine
  const computedFlipkartRows = useMemo<FlipkartPricingData[]>(() => {
    if (!skus) return [];
    return skus.map((item) => computeFlipkartRow(item, flipkartDiscount, flipkartMargin));
  }, [skus, flipkartDiscount, flipkartMargin]);

  // Filtered Rows for Amazon
  const filteredAmazonRows = useMemo(() => {
    if (!search.trim()) return computedAmazonRows;
    const q = search.toLowerCase();
    return computedAmazonRows.filter(
      (r) =>
        r.sku_code.toLowerCase().includes(q) ||
        r.prayag_code.toLowerCase().includes(q) ||
        r.product_type.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q)
    );
  }, [computedAmazonRows, search]);

  // Filtered Rows for Flipkart
  const filteredFlipkartRows = useMemo(() => {
    if (!search.trim()) return computedFlipkartRows;
    const q = search.toLowerCase();
    return computedFlipkartRows.filter(
      (r) =>
        r.sku_code.toLowerCase().includes(q) ||
        r.prayag_code.toLowerCase().includes(q) ||
        r.product_type.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q)
    );
  }, [computedFlipkartRows, search]);

  // Pagination Variables
  const activeFilteredRows = activeMarketplace === 'amazon' ? filteredAmazonRows : filteredFlipkartRows;
  const totalItems = activeFilteredRows.length;
  const numericPageSize = pageSize === 'all' ? totalItems || 1 : Number(pageSize);
  const totalPages = Math.ceil(totalItems / numericPageSize) || 1;

  const paginatedAmazonRows = useMemo(() => {
    if (pageSize === 'all') return filteredAmazonRows;
    const start = (currentPage - 1) * numericPageSize;
    return filteredAmazonRows.slice(start, start + numericPageSize);
  }, [filteredAmazonRows, currentPage, numericPageSize, pageSize]);

  const paginatedFlipkartRows = useMemo(() => {
    if (pageSize === 'all') return filteredFlipkartRows;
    const start = (currentPage - 1) * numericPageSize;
    return filteredFlipkartRows.slice(start, start + numericPageSize);
  }, [filteredFlipkartRows, currentPage, numericPageSize, pageSize]);

  const handlePageSizeChange = (val: string) => {
    setPageSize(val);
    setCurrentPage(1);
  };

  // Database Inline Save
  const handleCellBlur = async (rowId: string, field: 'prayag_mrp' | 'weight_kg', value: number) => {
    if (!currentCompanyId) return;
    try {
      const { error } = await supabase
        .from('skus')
        .update({
          [field]: value,
          updated_at: new Date().toISOString(),
        })
        .eq('id', rowId);

      if (error) throw error;
      toast({ title: 'Saved', description: `Updated ${field} successfully.` });
      refresh();
    } catch (err: any) {
      toast({ title: 'Save Failed', description: err.message, variant: 'destructive' });
    }
  };

  // CSV Template Download
  const handleDownloadTemplate = () => {
    const headers = ['sku_code', 'prayag_code', 'product_type', 'prayag_mrp', 'weight_kg'];
    const sample = [
      ['SKU1001', 'PRY-121', 'Bib Cock', '218.00', '0.500'],
      ['SKU1002', 'PRY-152', 'Ball Cock', '476.00', '1.200'],
      ['SKU1003', 'PRY-BEA101', 'Health Faucet', '990.00', '0.850'],
    ];

    const csvContent =
      'data:text/csv;charset=utf-8,' +
      [headers.join(','), ...sample.map((r) => r.map((c) => `"${c}"`).join(','))].join('\n');

    const link = document.createElement('a');
    link.href = encodeURI(csvContent);
    link.download = 'pricing_master_template.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Bulk CSV Upload
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !currentCompanyId) return;

    setIsImporting(true);

    Papa.parse<Record<string, any>>(file, {
      header: true,
      skipEmptyLines: true,
      transformHeader: (h) => h.trim().toLowerCase().replace(/\s+/g, '_'),
      complete: async (results) => {
        try {
          const valid = results.data.filter((r) => r.sku_code && String(r.sku_code).trim() !== '');
          if (!valid.length) {
            toast({ title: 'Invalid CSV', description: 'No valid rows found.', variant: 'destructive' });
            setIsImporting(false);
            return;
          }

          let updated = 0;
          for (const row of valid) {
            const skuCode = String(row.sku_code).trim();
            const prayagMrp = row.prayag_mrp ? Number(row.prayag_mrp) : undefined;
            const weightKg = row.weight_kg ? Number(row.weight_kg) : undefined;

            const { data: existingList } = await supabase
              .from('skus')
              .select('id')
              .eq('company_id', currentCompanyId)
              .eq('sku_code', skuCode);

            const existing = Array.isArray(existingList) && existingList.length > 0 ? existingList[0] : null;

            if (existing && existing.id) {
              const payload: Record<string, any> = { updated_at: new Date().toISOString() };
              if (prayagMrp !== undefined) payload.prayag_mrp = prayagMrp;
              if (weightKg !== undefined) payload.weight_kg = weightKg;

              await supabase.from('skus').update(payload).eq('id', existing.id);
              updated++;
            }
          }

          toast({
            title: 'Import Successful',
            description: `Updated MRP & Weights for ${updated} SKUs.`,
          });
          refresh();
        } catch (err: any) {
          toast({ title: 'Import Failed', description: err.message, variant: 'destructive' });
        } finally {
          setIsImporting(false);
          if (fileInputRef.current) fileInputRef.current.value = '';
        }
      },
    });
  };

  

  // Export CSV
  const handleExportFullCsv = () => {
  if (activeMarketplace === 'amazon') {
    if (!filteredAmazonRows.length) return;

    const headers = [
      'SKU Code', 'Prayag Code', 'Type', 'Color', 'Prayag MRP', 'Purchase Cost',
      'Weight (Kg)', 'Referral Fees', 'Closing Fees', 'Weight Fees',
      `Margin (${marginPercent}%)`, `Packing in ₹`, `Return (${returnPercent}%)`,
      `Marketing (${marketingPercent}%)`, 'Total Cost',
      'GST on Purchase', 'GST on Margin', 'GST on Packing', 'GST on Return', 'GST on Marketing',
      'GST on Referral Fee', 'GST on Closing Fee', 'GST on Weight Fee', 'Input GST',
      'Landing', 'Selling Price'
    ];

    const rows = filteredAmazonRows.map((r) => [
      `"${r.sku_code}"`,
      `"${r.prayag_code}"`,
      `"${r.product_type}"`,
      `"${r.color}"`,
      r.prayag_mrp,
      r.purchaseCost,
      r.weight_kg,
      r.referralFees,
      r.closingFees,
      r.weightFees,
      r.margin,
      r.packing,
      r.returnCost,
      r.marketingCost,
      r.purchaseCostPlusMargin,
      r.gstPurchaseCost,
      r.gstMargin,
      r.gstPacking,
      r.gstReturn,
      r.gstMarketing,
      r.gstReferral,
      r.gstClosing,
      r.gstWeight,
      r.totalInputGst,
      r.sumOfBoth,
      r.roundedSellingPrice
    ]);

    const csvContent = [
      headers.join(','),
      ...rows.map((row) => row.join(','))
    ].join('\n');

    // UTF-8 BOM - Excel ke liye important
    const blob = new Blob(
      ['\uFEFF' + csvContent],
      { type: 'text/csv;charset=utf-8;' }
    );

    const url = URL.createObjectURL(blob);

    const link = document.createElement('a');
    link.href = url;
    link.download = `amazon_pricing_ledger_${new Date().toISOString().slice(0, 10)}.csv`;

    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    URL.revokeObjectURL(url);

  } else {
    if (!filteredFlipkartRows.length) return;

    const headers = [
      'SKU Code', 'Prayag Code', 'Type', 'Color', 'Prayag MRP', 'Purchase Cost',
      'GST on Purchase', 'Landed Cost (Cost+GST)',
      `Margin (${flipkartMargin}%)`,
      'Total Cost with Margin',
      'Final Selling Price'
    ];

    const rows = filteredFlipkartRows.map((r) => [
      `"${r.sku_code}"`,
      `"${r.prayag_code}"`,
      `"${r.product_type}"`,
      `"${r.color}"`,
      r.prayag_mrp,
      r.purchaseCost,
      r.gstPurchase,
      r.landedCost,
      r.marginAmount,
      r.totalCostWithMargin,
      r.roundedSellingPrice
    ]);

    const csvContent = [
      headers.join(','),
      ...rows.map((row) => row.join(','))
    ].join('\n');

    // UTF-8 BOM
    const blob = new Blob(
      ['\uFEFF' + csvContent],
      { type: 'text/csv;charset=utf-8;' }
    );

    const url = URL.createObjectURL(blob);

    const link = document.createElement('a');
    link.href = url;
    link.download = `flipkart_pricing_ledger_${new Date().toISOString().slice(0, 10)}.csv`;

    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    URL.revokeObjectURL(url);
  }
};

  return (
    <div className="space-y-3 font-sans text-foreground">
      {/* Hidden File Input */}
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleFileUpload}
        accept=".csv"
        className="hidden"
      />

      {/* Top Header */}
      <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between border-b pb-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Marketplace Pricing Master</h1>
          <p className="text-xs text-muted-foreground">
            Multi-marketplace pricing calculator for Amazon (tiered fees & GST) and Flipkart (landed markup).
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Button variant="outline" size="sm" className="h-8 text-xs" onClick={handleDownloadTemplate}>
            <Download className="mr-1.5 h-3.5 w-3.5" />
            Template
          </Button>

          {isAdmin && (
            <Button
              variant="outline"
              size="sm"
              className="h-8 text-xs"
              onClick={() => fileInputRef.current?.click()}
              disabled={isImporting}
            >
              {isImporting ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Upload className="mr-1.5 h-3.5 w-3.5" />}
              Import Master CSV
            </Button>
          )}

          <Button size="sm" className="h-8 text-xs" onClick={handleExportFullCsv}>
            <Download className="mr-1.5 h-3.5 w-3.5" />
            Export {activeMarketplace === 'amazon' ? 'Amazon' : 'Flipkart'} CSV
          </Button>
        </div>
      </div>

      {/* Corporate Overheads Configuration Bar */}
      {false && <div className="border rounded-md bg-muted/20 p-2.5">
        <div className="flex items-center justify-between border-b pb-2 mb-2">
          <div className="flex items-center gap-2 text-xs font-semibold">
            <SlidersHorizontal className="h-3.5 w-3.5 text-muted-foreground" />
            <span>
              {activeMarketplace === 'amazon'
                ? 'Amazon Overheads & Margin Drivers (Applied on Purchase Cost)'
                : 'Flipkart Markup Drivers (Applied on Landed Cost: Purchase + GST)'}
            </span>
          </div>
          {!isAdmin && (
            <span className="text-[11px] text-muted-foreground italic">Admin-Managed Policy</span>
          )}
          {isAdmin && (
            <Button
              variant="outline"
              size="sm"
              className="h-7 text-xs gap-1.5"
              onClick={handleSaveConfig}
              disabled={isSavingConfig}
            >
              {isSavingConfig ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              Save Policy
            </Button>
          )}
        </div>

        {activeMarketplace === 'amazon' ? (
          <>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
            <div>
              <span className="text-[11px] text-muted-foreground">Purchase Discount %</span>
              <Input
                type="number"
                disabled={!isAdmin}
                className="h-7 text-xs font-mono mt-1"
                value={globalDiscount}
                onChange={(e) => setGlobalDiscount(Number(e.target.value))}
              />
            </div>
            <div>
              <span className="text-[11px] text-muted-foreground">Margin %</span>
              <Input
                type="number"
                disabled={!isAdmin}
                className="h-7 text-xs font-mono mt-1"
                value={marginPercent}
                onChange={(e) => setMarginPercent(Number(e.target.value))}
              />
            </div>
            <div>
              <span className="text-[11px] text-muted-foreground">Packing In ₹</span>
              <Input
                type="number"
                disabled={!isAdmin}
                className="h-7 text-xs font-mono mt-1"
                value={packingPercent}
                onChange={(e) => setPackingPercent(Number(e.target.value))}
              />
            </div>
            <div>
              <span className="text-[11px] text-muted-foreground">Return Loss %</span>
              <Input
                type="number"
                step="0.1"
                disabled={!isAdmin}
                className="h-7 text-xs font-mono mt-1"
                value={returnPercent}
                onChange={(e) => setReturnPercent(Number(e.target.value))}
              />
            </div>
            <div>
              <span className="text-[11px] text-muted-foreground">Marketing %</span>
              <Input
                type="number"
                step="0.1"
                disabled={!isAdmin}
                className="h-7 text-xs font-mono mt-1"
                value={marketingPercent}
                onChange={(e) => setMarketingPercent(Number(e.target.value))}
              />
            </div>
          </div>

          <details className="mt-3 rounded border bg-background/60" open={isAdmin}>
            <summary className="cursor-pointer px-3 py-2 text-xs font-semibold">
              Amazon fee rules — referral, closing & weight handling
            </summary>
            <div className="space-y-4 border-t p-3 text-xs">
              <section className="space-y-2">
                <div className="flex flex-wrap items-end gap-2">
                  <strong className="mr-auto">Referral fee rules</strong>
                  <label className="w-36">
                    <span className="text-[11px] text-muted-foreground">No fee up to ₹</span>
                    <Input type="number" min="0" disabled={!isAdmin} className="mt-1 h-7 text-xs font-mono" value={referralMinimumOrderValue} onChange={(e) => setReferralMinimumOrderValue(Number(e.target.value))} />
                  </label>
                  <label className="w-32">
                    <span className="text-[11px] text-muted-foreground">Default %</span>
                    <Input type="number" min="0" step="0.1" disabled={!isAdmin} className="mt-1 h-7 text-xs font-mono" value={referralDefaultPercent} onChange={(e) => setReferralDefaultPercent(Number(e.target.value))} />
                  </label>
                  {isAdmin && <Button type="button" variant="outline" size="sm" className="h-7 text-[11px]" onClick={() => setReferralRules((rules) => [...rules, { name: 'New category', keywords: '', percent: referralDefaultPercent }])}><Plus className="mr-1 h-3 w-3" />Add rule</Button>}
                </div>
                <div className="overflow-x-auto rounded border">
                  <table className="min-w-[780px] w-full text-[11px]">
                    <thead className="bg-muted/50 text-muted-foreground"><tr><th className="p-1.5 text-left">Rule name</th><th className="p-1.5 text-left">Match product type (comma separated)</th><th className="p-1.5 text-right">%</th><th className="p-1.5 text-right">Min ₹</th><th className="p-1.5 text-right">Max ₹</th>{isAdmin && <th className="w-9" />}</tr></thead>
                    <tbody>{referralRules.map((rule, index) => <tr key={`${rule.name}-${index}`} className="border-t">
                      <td className="p-1"><Input disabled={!isAdmin} className="h-7 text-[11px]" value={rule.name} onChange={(e) => updateReferralRule(index, { name: e.target.value })} /></td>
                      <td className="p-1"><Input disabled={!isAdmin} className="h-7 text-[11px]" value={rule.keywords} onChange={(e) => updateReferralRule(index, { keywords: e.target.value })} /></td>
                      <td className="p-1"><Input type="number" min="0" step="0.1" disabled={!isAdmin} className="h-7 text-[11px] text-right" value={rule.percent} onChange={(e) => updateReferralRule(index, { percent: Number(e.target.value) })} /></td>
                      <td className="p-1"><Input type="number" min="0" disabled={!isAdmin} className="h-7 text-[11px] text-right" value={rule.minAmount ?? ''} onChange={(e) => updateReferralRule(index, { minAmount: e.target.value === '' ? undefined : Number(e.target.value) })} /></td>
                      <td className="p-1"><Input type="number" min="0" disabled={!isAdmin} className="h-7 text-[11px] text-right" value={rule.maxAmount ?? ''} onChange={(e) => updateReferralRule(index, { maxAmount: e.target.value === '' ? null : Number(e.target.value) })} /></td>
                      {isAdmin && <td className="p-1"><Button type="button" variant="ghost" size="icon" className="h-7 w-7 text-destructive" aria-label={`Remove ${rule.name}`} onClick={() => setReferralRules((rules) => rules.filter((_, ruleIndex) => ruleIndex !== index))}><Trash2 className="h-3.5 w-3.5" /></Button></td>}
                    </tr>)}</tbody>
                  </table>
                </div>
                <p className="text-[11px] text-muted-foreground">Rules are checked top-to-bottom. If none match, Default % is used; leave Min/Max blank when there is no limit.</p>
              </section>

              <section className="space-y-2">
                <div className="flex items-center gap-2"><strong className="mr-auto">Closing fee slabs</strong>{isAdmin && <Button type="button" variant="outline" size="sm" className="h-7 text-[11px]" onClick={() => setClosingFeeTiers((tiers) => [...tiers, { upTo: null, fee: 0 }])}><Plus className="mr-1 h-3 w-3" />Add slab</Button>}</div>
                <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-4">{closingFeeTiers.map((tier, index) => <div key={index} className="flex items-end gap-1 rounded border p-1.5">
                  <label className="min-w-0 flex-1"><span className="text-[10px] text-muted-foreground">Up to order value ₹ (blank = no limit)</span><Input type="number" min="0" disabled={!isAdmin} className="mt-1 h-7 text-[11px]" value={tier.upTo ?? ''} onChange={(e) => updateClosingTier(index, { upTo: e.target.value === '' ? null : Number(e.target.value) })} /></label>
                  <label className="w-20"><span className="text-[10px] text-muted-foreground">Fee ₹</span><Input type="number" min="0" disabled={!isAdmin} className="mt-1 h-7 text-[11px]" value={tier.fee} onChange={(e) => updateClosingTier(index, { fee: Number(e.target.value) })} /></label>
                  {isAdmin && <Button type="button" variant="ghost" size="icon" className="h-7 w-7 text-destructive" aria-label="Remove closing slab" onClick={() => setClosingFeeTiers((tiers) => tiers.filter((_, tierIndex) => tierIndex !== index))}><Trash2 className="h-3.5 w-3.5" /></Button>}
                </div>)}</div>
              </section>

              <section className="space-y-2">
                <div className="flex items-center gap-2"><strong className="mr-auto">Weight handling slabs</strong>{isAdmin && <Button type="button" variant="outline" size="sm" className="h-7 text-[11px]" onClick={() => setWeightFeeRules((rules) => [...rules, { upTo: null, baseFee: 0, includedWeightKg: 0, additionalUnitKg: 1, additionalFee: 0 }])}><Plus className="mr-1 h-3 w-3" />Add slab</Button>}</div>
                <div className="overflow-x-auto rounded border"><table className="min-w-[760px] w-full text-[11px]"><thead className="bg-muted/50 text-muted-foreground"><tr><th className="p-1.5 text-right">Up to kg</th><th className="p-1.5 text-right">Base fee ₹</th><th className="p-1.5 text-right">Included kg</th><th className="p-1.5 text-right">Each extra kg</th><th className="p-1.5 text-right">Extra fee ₹</th>{isAdmin && <th className="w-9" />}</tr></thead><tbody>{weightFeeRules.map((rule, index) => <tr key={index} className="border-t">
                  <td className="p-1"><Input type="number" min="0" step="0.05" disabled={!isAdmin} className="h-7 text-[11px] text-right" value={rule.upTo ?? ''} onChange={(e) => updateWeightRule(index, { upTo: e.target.value === '' ? null : Number(e.target.value) })} /></td>
                  <td className="p-1"><Input type="number" min="0" disabled={!isAdmin} className="h-7 text-[11px] text-right" value={rule.baseFee} onChange={(e) => updateWeightRule(index, { baseFee: Number(e.target.value) })} /></td>
                  <td className="p-1"><Input type="number" min="0" step="0.05" disabled={!isAdmin} className="h-7 text-[11px] text-right" value={rule.includedWeightKg} onChange={(e) => updateWeightRule(index, { includedWeightKg: Number(e.target.value) })} /></td>
                  <td className="p-1"><Input type="number" min="0.01" step="0.05" disabled={!isAdmin} className="h-7 text-[11px] text-right" value={rule.additionalUnitKg} onChange={(e) => updateWeightRule(index, { additionalUnitKg: Number(e.target.value) })} /></td>
                  <td className="p-1"><Input type="number" min="0" disabled={!isAdmin} className="h-7 text-[11px] text-right" value={rule.additionalFee} onChange={(e) => updateWeightRule(index, { additionalFee: Number(e.target.value) })} /></td>
                  {isAdmin && <td className="p-1"><Button type="button" variant="ghost" size="icon" className="h-7 w-7 text-destructive" aria-label="Remove weight slab" onClick={() => setWeightFeeRules((rules) => rules.filter((_, ruleIndex) => ruleIndex !== index))}><Trash2 className="h-3.5 w-3.5" /></Button></td>}
                </tr>)}</tbody></table></div>
                <p className="text-[11px] text-muted-foreground">For a flat slab, keep Extra fee ₹ at 0. For stepped pricing, the extra fee is charged for every started extra-weight unit.</p>
              </section>
            </div>
          </details>
          </>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <span className="text-[11px] text-muted-foreground">Purchase Discount %</span>
              <Input
                type="number"
                disabled={!isAdmin}
                className="h-7 text-xs font-mono mt-1"
                value={flipkartDiscount}
                onChange={(e) => setFlipkartDiscount(Number(e.target.value))}
              />
            </div>
            <div>
              <span className="text-[11px] text-muted-foreground">Flipkart Margin % (on Landed Cost)</span>
              <Input
                type="number"
                disabled={!isAdmin}
                className="h-7 text-xs font-mono mt-1"
                value={flipkartMargin}
                onChange={(e) => setFlipkartMargin(Number(e.target.value))}
              />
            </div>
          </div>
        )}
      </div>}

      {/* Tabs & Controls */}
      <Tabs
        value={activeMarketplace}
        onValueChange={(v) => {
          setActiveMarketplace(v);
          setCurrentPage(1);
        }}
        className="space-y-2.5"
      >
        {/* Top Control Bar: Tabs on Left, Rows per page & Search on Right */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 rounded-lg border bg-card p-3 shadow-sm">
          <TabsList className="grid h-9 w-full grid-cols-2 sm:w-[260px]">
            <TabsTrigger value="amazon" className="text-xs gap-1.5 py-1">
              <ShoppingCart className="h-3.5 w-3.5" />
              Amazon
            </TabsTrigger>
            <TabsTrigger value="flipkart" className="text-xs gap-1.5 py-1">
              <ShoppingBag className="h-3.5 w-3.5" />
              Flipkart
            </TabsTrigger>
          </TabsList>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
            {/* 📄 Rows per page selector on Left of Search */}
            <div className="flex items-center gap-1.5 whitespace-nowrap text-xs text-muted-foreground">
              <span>Show:</span>
              <Select value={pageSize} onValueChange={handlePageSizeChange}>
                <SelectTrigger className="h-8 w-[72px] text-xs">
                  <SelectValue placeholder="50" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="25">25</SelectItem>
                  <SelectItem value="50">50</SelectItem>
                  <SelectItem value="100">100</SelectItem>
                  <SelectItem value="all">All</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* 🔍 Search Input */}
            <div className="relative w-full sm:w-64">
              <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                placeholder="Search SKU, Type, Code..."
                className="pl-8 h-8 text-xs"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setCurrentPage(1);
                }}
              />
            </div>
          </div>
        </div>

        {/* 1. Amazon Standard Table */}
        <TabsContent value="amazon" className="m-0 space-y-2">
          <div className="border rounded-md bg-card overflow-hidden">
            <div className="max-h-[70vh] overflow-auto">
              {loading ? (
                <div className="p-12 text-center text-xs text-muted-foreground">Loading Amazon pricing...</div>
              ) : (
                <table className="min-w-[2300px] w-full text-[11px] text-left border-collapse">
                  <thead>
                    <tr className="sticky top-0 z-30 bg-muted/90 border-b text-[10px] font-bold text-muted-foreground uppercase tracking-wider backdrop-blur">
                      <th colSpan={6} className="py-1.5 px-2.5 border-r text-center">Item Master</th>
                      <th colSpan={9} className="py-1.5 px-2.5 border-r text-center">Cost Breakdown</th>
                      <th colSpan={9} className="py-1.5 px-2.5 border-r text-center">GST Breakdown</th>
                      <th colSpan={2} className="py-1.5 px-2.5 text-center">Settlement & Pricing</th>
                    </tr>

                    <tr className="sticky top-7 z-20 bg-muted/95 border-b text-[10px] text-muted-foreground font-semibold uppercase tracking-tight whitespace-nowrap backdrop-blur">
                      <th className="py-2 px-2.5 border-r sticky left-0 z-30 bg-muted/95">SKU Code</th>
                      <th className="py-2 px-2">Prayag Code</th>
                      <th className="py-2 px-2">Category / Type</th>
                      <th className="py-2 px-1.5">Color</th>
                      <th className="py-2 px-2 text-right">Prayag MRP</th>
                      <th className="py-2 px-2 text-right border-r">Weight (Kg)</th>

                      <th className="py-2 px-2.5 text-right font-bold text-foreground">Purchase Cost</th>
                      <th className="py-2 px-2 text-right">Referral Fee</th>
                      <th className="py-2 px-2 text-right">Closing</th>
                      <th className="py-2 px-2 text-right">Weight Fee</th>
                      <th className="py-2 px-2 text-right">Margin ({marginPercent}%)</th>
                      <th className="py-2 px-2 text-right">Packing in ₹</th>
                      <th className="py-2 px-2 text-right">Return ({returnPercent}%)</th>
                      <th className="py-2 px-2 text-right">Marketing ({marketingPercent}%)</th>
                      <th className="py-2 px-2.5 text-right border-r font-bold text-foreground">Total Cost</th>

                      <th className="py-2 px-2 text-right text-muted-foreground">GST Purch</th>
                      <th className="py-2 px-2 text-right text-muted-foreground">GST Marg</th>
                      <th className="py-2 px-2 text-right text-muted-foreground">GST Pack</th>
                      <th className="py-2 px-2 text-right text-muted-foreground">GST Ret</th>
                      <th className="py-2 px-2 text-right text-muted-foreground">GST Mkt</th>
                      <th className="py-2 px-2 text-right text-muted-foreground">GST Ref</th>
                      <th className="py-2 px-2 text-right text-muted-foreground">GST Clos</th>
                      <th className="py-2 px-2 text-right text-muted-foreground">GST Wgt</th>
                      <th className="py-2 px-2.5 text-right border-r font-bold text-foreground">Input GST</th>

                      <th className="py-2 px-2.5 text-right font-medium">Landing Cost</th>
                      <th className="py-2 px-2.5 text-right font-bold text-foreground">Selling Price</th>
                    </tr>
                  </thead>

                  <tbody className="divide-y font-mono text-[11px]">
                    {paginatedAmazonRows.map((row) => (
                      <tr key={row.id} className="odd:bg-background even:bg-muted/20 hover:bg-primary/5 transition-colors whitespace-nowrap">
                        <td className="py-1.5 px-2.5 font-sans font-medium text-foreground border-r sticky left-0 z-10 bg-inherit">{row.sku_code}</td>
                        <td className="py-1.5 px-2 font-sans text-muted-foreground">{row.prayag_code}</td>
                        <td className="py-1.5 px-2 font-sans">{row.product_type}</td>
                        <td className="py-1.5 px-1.5 font-sans text-muted-foreground">{row.color}</td>

                        <td className="py-1 px-2 text-right">
                          {row.prayag_mrp}
                        </td>

                        <td className="py-1 px-2 text-right border-r">
                            {row.weight_kg}
                        </td>

                        <td className="py-1.5 px-2.5 text-right font-bold text-foreground">{row.purchaseCost.toFixed(2)}</td>
                        <td className="py-1.5 px-2 text-right">{row.referralFees.toFixed(2)}</td>
                        <td className="py-1.5 px-2 text-right">{row.closingFees.toFixed(2)}</td>
                        <td className="py-1.5 px-2 text-right">{row.weightFees.toFixed(2)}</td>
                        <td className="py-1.5 px-2 text-right">{row.margin.toFixed(2)}</td>
                        <td className="py-1.5 px-2 text-right">{row.packing.toFixed(2)}</td>
                        <td className="py-1.5 px-2 text-right">{row.returnCost.toFixed(2)}</td>
                        <td className="py-1.5 px-2 text-right">{row.marketingCost.toFixed(2)}</td>

                        <td className="py-1.5 px-2.5 text-right font-bold border-r text-foreground">{row.purchaseCostPlusMargin.toFixed(2)}</td>

                        <td className="py-1.5 px-2 text-right text-muted-foreground">{row.gstPurchaseCost.toFixed(2)}</td>
                        <td className="py-1.5 px-2 text-right text-muted-foreground">{row.gstMargin.toFixed(2)}</td>
                        <td className="py-1.5 px-2 text-right text-muted-foreground">{row.gstPacking.toFixed(2)}</td>
                        <td className="py-1.5 px-2 text-right text-muted-foreground">{row.gstReturn.toFixed(2)}</td>
                        <td className="py-1.5 px-2 text-right text-muted-foreground">{row.gstMarketing.toFixed(2)}</td>
                        <td className="py-1.5 px-2 text-right text-muted-foreground">{row.gstReferral.toFixed(2)}</td>
                        <td className="py-1.5 px-2 text-right text-muted-foreground">{row.gstClosing.toFixed(2)}</td>
                        <td className="py-1.5 px-2 text-right text-muted-foreground">{row.gstWeight.toFixed(2)}</td>

                        <td className="py-1.5 px-2.5 text-right font-bold border-r text-foreground">{row.totalInputGst.toFixed(2)}</td>
                        <td className="py-1.5 px-2.5 text-right font-semibold">{row.sumOfBoth.toFixed(2)}</td>
                        <td className="py-1.5 px-2.5 text-right font-bold text-foreground">₹{row.roundedSellingPrice}</td>
                      </tr>
                    ))}
                    {!paginatedAmazonRows.length && <tr><td colSpan={26} className="p-10 text-center font-sans text-sm text-muted-foreground">{search ? 'No pricing rows match your search.' : 'No SKU pricing data available.'}</td></tr>}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </TabsContent>

        {/* 2. Flipkart Clean Ledger Table */}
        <TabsContent value="flipkart" className="m-0 space-y-2">
          <div className="border rounded-md bg-card overflow-hidden">
            <div className="max-h-[70vh] overflow-auto">
              {loading ? (
                <div className="p-12 text-center text-xs text-muted-foreground">Loading Flipkart pricing...</div>
              ) : (
                <table className="min-w-[1100px] w-full text-[11px] text-left border-collapse">
                  <thead>
                    <tr className="sticky top-0 z-30 bg-muted/90 border-b text-[10px] font-bold text-muted-foreground uppercase tracking-wider backdrop-blur">
                      <th colSpan={4} className="py-1.5 px-2.5 border-r text-center">Product Master</th>
                      <th colSpan={4} className="py-1.5 px-2.5 border-r text-center">Purchase & Landed Cost (with GST)</th>
                      <th colSpan={3} className="py-1.5 px-2.5 text-center">Flipkart Margin & Selling Price</th>
                    </tr>

                    <tr className="sticky top-7 z-20 bg-muted/95 border-b text-[10px] text-muted-foreground font-semibold uppercase tracking-tight whitespace-nowrap backdrop-blur">
                      <th className="py-2 px-2.5 border-r sticky left-0 z-30 bg-muted/95">SKU Code</th>
                      <th className="py-2 px-2 ">Prayag Code</th>
                      <th className="py-2 px-2">Category / Type</th>
                      <th className="py-2 px-2 border-r">Color</th>

                      <th className="py-2 px-2.5 text-right">Prayag MRP</th>
                      <th className="py-2 px-2.5 text-right font-bold text-foreground">Purchase Cost ({100 - flipkartDiscount}%)</th>
                      <th className="py-2 px-2.5 text-right text-muted-foreground">GST (18%)</th>
                      <th className="py-2 px-2.5 text-right border-r font-bold text-foreground">Landed Cost (Cost+GST)</th>

                      <th className="py-2 px-2.5 text-right font-medium">Margin ({flipkartMargin}%)</th>
                      <th className="py-2 px-2.5 text-right font-semibold">Total with Margin</th>
                      <th className="py-2 px-3 text-right font-bold text-foreground">Final Selling Price</th>
                    </tr>
                  </thead>

                  <tbody className="divide-y font-mono text-[11px]">
                    {paginatedFlipkartRows.map((row) => (
                      <tr key={row.id} className="odd:bg-background even:bg-muted/20 hover:bg-primary/5 transition-colors whitespace-nowrap">
                        <td className="py-1.5 px-2.5 font-sans font-medium text-foreground border-r sticky left-0 z-10 bg-inherit">{row.sku_code}</td>
                        <td className="py-1.5 px-2 font-sans text-muted-foreground">{row.prayag_code}</td>
                        <td className="py-1.5 px-2 font-sans">{row.product_type}</td>
                        <td className="py-1.5 px-2 font-sans text-muted-foreground border-r">{row.color}</td>

                        <td className="py-1 px-2.5 text-right">
                          <Input
                            type="number"
                            defaultValue={row.prayag_mrp}
                            className="h-6 w-20 text-[11px] text-right font-mono p-1 ml-auto"
                            onBlur={(e) => handleCellBlur(row.id, 'prayag_mrp', Number(e.target.value))}
                          />
                        </td>

                        <td className="py-1.5 px-2.5 text-right font-bold text-foreground">{(row.purchaseCost ?? 0).toFixed(2)}</td>
                        <td className="py-1.5 px-2.5 text-right text-muted-foreground">{(row.gstPurchase ?? 0).toFixed(2)}</td>
                        <td className="py-1.5 px-2.5 text-right font-bold border-r text-foreground">{(row.landedCost ?? 0).toFixed(2)}</td>

                        <td className="py-1.5 px-2.5 text-right font-medium">{(row.marginAmount ?? 0).toFixed(2)}</td>
                        <td className="py-1.5 px-2.5 text-right font-semibold">{(row.totalCostWithMargin ?? 0).toFixed(2)}</td>
                        <td className="py-1.5 px-3 text-right font-bold text-foreground">₹{row.roundedSellingPrice}</td>
                      </tr>
                    ))}
                    {!paginatedFlipkartRows.length && <tr><td colSpan={11} className="p-10 text-center font-sans text-sm text-muted-foreground">{search ? 'No pricing rows match your search.' : 'No SKU pricing data available.'}</td></tr>}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </TabsContent>

        {/* 📄 Bottom Navigation Bar */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 py-2 px-1 text-xs text-muted-foreground">
          <span>
            Showing {totalItems === 0 ? 0 : (currentPage - 1) * numericPageSize + 1} to{' '}
            {pageSize === 'all' ? totalItems : Math.min(currentPage * numericPageSize, totalItems)} of {totalItems} entries
          </span>

          {pageSize !== 'all' && totalPages > 1 && (
            <div className="flex items-center gap-1">
              <Button
                variant="outline"
                size="icon"
                className="h-7 w-7"
                onClick={() => setCurrentPage(1)}
                disabled={currentPage === 1}
                title="First Page"
              >
                <ChevronsLeft className="h-3.5 w-3.5" />
              </Button>
              <Button
                variant="outline"
                size="icon"
                className="h-7 w-7"
                onClick={() => setCurrentPage((p) => Math.max(p - 1, 1))}
                disabled={currentPage === 1}
                title="Previous Page"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </Button>

              <span className="px-2 font-medium">
                Page {currentPage} of {totalPages}
              </span>

              <Button
                variant="outline"
                size="icon"
                className="h-7 w-7"
                onClick={() => setCurrentPage((p) => Math.min(p + 1, totalPages))}
                disabled={currentPage === totalPages}
                title="Next Page"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </Button>
              <Button
                variant="outline"
                size="icon"
                className="h-7 w-7"
                onClick={() => setCurrentPage(totalPages)}
                disabled={currentPage === totalPages}
                title="Last Page"
              >
                <ChevronsRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          )}
        </div>
      </Tabs>
    </div>
  );
}

'use client';
import { ErpMetric } from '@/components/erp-metric';
import { canModule } from '@/lib/module-permissions';
import { priceChanged } from '@/lib/sku-activity';

import { useState, useMemo, useRef } from 'react';
import Papa from 'papaparse';
import { Plus, History, Pencil, Trash2, Package, IndianRupee, Tag, Layers, Upload, Download, Loader2, Power } from 'lucide-react';
import { useApp } from '@/lib/app-context';
import { useSkus, formatCurrency } from '@/lib/hooks';
import { DataGrid, TextCellEditor, type GridColumn } from '@/components/data-grid';
import { SkuFormDialog } from '@/components/sku-form-dialog';
import { SkuStatusImportDialog } from '@/components/sku-status-import-dialog';
import { PriceHistoryDialog } from '@/components/price-history-dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { supabase, type Sku } from '@/lib/supabase';
import { toast } from '@/hooks/use-toast';
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel, AlertDialogAction } from '@/components/ui/alert-dialog';

export default function SkusPage() {
  const { currentCompanyId, currentRole, session } = useApp();
  const isAdmin = canModule(session, 'skus', 'edit');
  const { skus, loading, refresh } = useSkus(currentCompanyId, isAdmin);
  const [globalFilter, setGlobalFilter] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [statusImportOpen, setStatusImportOpen] = useState(false);
  const [editingSku, setEditingSku] = useState<Sku | null>(null);
  const [historySku, setHistorySku] = useState<Sku | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [deletingSku, setDeletingSku] = useState<Sku | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [changingSkuId, setChangingSkuId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const canDelete = canModule(session, 'skus', 'delete');

  const handleToggleSku = async (sku: Sku) => {
    if (!isAdmin || !currentCompanyId || changingSkuId) return;
    setChangingSkuId(sku.id);
    const isEnabled = skuEnabled(sku);
    const { error } = await supabase.from('skus').update({ is_enabled: !isEnabled, updated_at: new Date().toISOString() })
      .eq('id', sku.id).eq('company_id', currentCompanyId);
    setChangingSkuId(null);
    if (error) {
      toast({ title: 'Could not update SKU status', description: error.message, variant: 'destructive' });
      return;
    }
    toast({ title: `${sku.sku_code} ${isEnabled ? 'disabled' : 'enabled'}` });
    refresh();
  };

  const handleDeleteSku = async () => {
    if (!canDelete || !deletingSku || isDeleting || deletingSku.company_id !== currentCompanyId) return;
    setIsDeleting(true);
    try {
      const { error } = await supabase.from('skus').delete().eq('id', deletingSku.id).eq('company_id', currentCompanyId);
      if (error) throw error;
      toast({ title: `SKU ${deletingSku.sku_code} deleted` });
      setDeletingSku(null);
      refresh();
    } catch (error: any) {
      toast({ title: 'Could not delete SKU', description: error.message, variant: 'destructive' });
    } finally { setIsDeleting(false); }
  };

  // 📄 1. Full Master Template Downloader
  const handleDownloadFullTemplate = () => {
    const headers = [
      'sku_code',
      'prayag_code',
      'description',
      'color',
      'product_type',
      'sub_type',
      'product_series',
      'product_segment',
      'current_mrp',
      'current_selling_price', 'amazon_status', 'flipkart_status',
    ];

    const sampleRows = [
      ['SKU1001', 'PRY-CP-01', 'Swan Neck Tap with Casted Spout', 'Chrome', 'Faucet', 'Single Lever', 'Fusion', 'Premium', '1850.00', '1499.00', 'active', 'inactive'],
      ['SKU1002', 'PRY-CP-02', 'Pillar Cock High Flow', 'Chrome', 'Faucet', 'Pillar Cock', 'Fusion', 'Premium', '1250.00', '999.00', 'unknown', 'active'],
    ];

    const csvContent =
      'data:text/csv;charset=utf-8,' +
      [headers.join(','), ...sampleRows.map((r) => r.map((val) => `"${val}"`).join(','))].join('\n');

    const link = document.createElement('a');
    link.href = encodeURI(csvContent);
    link.download = 'sku_full_master_template.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // 📄 2. Price Update Only Template Downloader
  const handleDownloadPriceOnlyTemplate = () => {
    const headers = ['sku_code', 'current_mrp', 'current_selling_price'];
    const sampleRows = [
      ['SKU1001', '1950.00', '1599.00'],
      ['SKU1002', '1350.00', '1050.00'],
    ];

    const csvContent =
      'data:text/csv;charset=utf-8,' +
      [headers.join(','), ...sampleRows.map((r) => r.map((val) => `"${val}"`).join(','))].join('\n');

    const link = document.createElement('a');
    link.href = encodeURI(csvContent);
    link.download = 'sku_price_update_template.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // 📥 Bulk CSV Import / Price Update Handler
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
          const parseNumeric = (val: any) => {
            if (val === undefined || val === null || String(val).trim() === '') return undefined;
            const clean = String(val).replace(/[^0-9.-]+/g, '');
            const num = parseFloat(clean);
            return isNaN(num) ? undefined : num;
          };

          const validRows = results.data.filter(
            (row) => row.sku_code && String(row.sku_code).trim() !== ''
          );

          if (validRows.length === 0) {
            toast({
              title: 'Invalid CSV',
              description: 'No valid rows with sku_code found.',
              variant: 'destructive',
            });
            setIsImporting(false);
            return;
          }

          for (const row of validRows) for (const key of ['amazon_status', 'flipkart_status']) {
            if (row[key] == null || String(row[key]).trim() === '') continue;
            row[key] = String(row[key]).trim().toLowerCase();
            if (!['active', 'inactive', 'unknown'].includes(row[key])) throw new Error('Invalid listing status for ' + row.sku_code + ': use active, inactive or unknown.');
          }
          let updatedCount = 0;
          let insertedCount = 0;
          const today = new Date().toISOString().slice(0, 10);

          for (const row of validRows) {
            const skuCode = String(row.sku_code).trim();
            const mrp = parseNumeric(row.current_mrp);
            const sp = parseNumeric(row.current_selling_price);

            // 1. Check existing SKU
            const { data: existingRows } = await supabase
              .from('skus')
              .select('*')
              .eq('company_id', currentCompanyId)
              .eq('sku_code', skuCode);

            const existing = Array.isArray(existingRows) && existingRows.length > 0 ? existingRows[0] : null;

            if (existing && existing.id) {
              // 🔥 PARTIAL UPDATE: Sirf wahi fields update hongi jo CSV me di gayi hain
              const updatePayload: Record<string, any> = {
                updated_at: new Date().toISOString(),
              };

              if (row.prayag_code !== undefined && String(row.prayag_code).trim() !== '') {
                updatePayload.prayag_code = String(row.prayag_code).trim();
              }
              if (row.description !== undefined && String(row.description).trim() !== '') {
                updatePayload.description = String(row.description).trim();
              }
              if (row.color !== undefined && String(row.color).trim() !== '') {
                updatePayload.color = String(row.color).trim();
              }
              if (row.product_type !== undefined && String(row.product_type).trim() !== '') {
                updatePayload.product_type = String(row.product_type).trim();
              }
              if (row.sub_type !== undefined && String(row.sub_type).trim() !== '') {
                updatePayload.sub_type = String(row.sub_type).trim();
              }
              if (row.product_series !== undefined && String(row.product_series).trim() !== '') {
                updatePayload.product_series = String(row.product_series).trim();
              }
              if (row.product_segment !== undefined && String(row.product_segment).trim() !== '') {
                updatePayload.product_segment = String(row.product_segment).trim();
              }
              for (const key of ['amazon_status', 'flipkart_status']) if (row[key]) updatePayload[key] = row[key];
              if (mrp !== undefined) {
                updatePayload.current_mrp = mrp;
              }
              if (sp !== undefined) {
                updatePayload.current_selling_price = sp;
              }

              const { error: updateErr } = await supabase
                .from('skus')
                .update(updatePayload)
                .eq('id', existing.id);

              if (!updateErr) {
                updatedCount++;

                // 📈 Agar MRP change hua hai toh Price History log karein
                if (mrp !== undefined && priceChanged(existing.current_mrp, mrp)) {
                  await supabase
                    .from('price_history')
                    .update({ effective_to: today })
                    .eq('sku_id', existing.id)
                    .eq('price_type', 'MRP');

                  await supabase.from('price_history').insert({
                    sku_id: existing.id,
                    company_id: currentCompanyId,
                    price_type: 'MRP',
                    price_value: mrp,
                    effective_from: today,
                    effective_to: null,
                    changed_by: session?.fullName ?? 'Bulk Price Update',
                  });
                }

                // 📈 Agar Selling Price change hua hai toh Price History log karein
                if (sp !== undefined && priceChanged(existing.current_selling_price, sp)) {
                  await supabase
                    .from('price_history')
                    .update({ effective_to: today })
                    .eq('sku_id', existing.id)
                    .eq('price_type', 'Selling Price');

                  await supabase.from('price_history').insert({
                    sku_id: existing.id,
                    company_id: currentCompanyId,
                    price_type: 'Selling Price',
                    price_value: sp,
                    effective_from: today,
                    effective_to: null,
                    changed_by: session?.fullName ?? 'Bulk Price Update',
                  });
                }
              }
            } else {
              // Naya SKU Insert karein
              const insertPayload = {
                company_id: currentCompanyId,
                sku_code: skuCode,
                amazon_status: row.amazon_status || 'unknown',
                flipkart_status: row.flipkart_status || 'unknown',
                prayag_code: row.prayag_code ? String(row.prayag_code).trim() : null,
                description: row.description ? String(row.description).trim() : null,
                color: row.color ? String(row.color).trim() : null,
                product_type: row.product_type ? String(row.product_type).trim() : null,
                sub_type: row.sub_type ? String(row.sub_type).trim() : null,
                product_series: row.product_series ? String(row.product_series).trim() : null,
                product_segment: row.product_segment ? String(row.product_segment).trim() : null,
                current_mrp: mrp ?? null,
                current_selling_price: sp ?? null,
                created_by: session?.fullName ?? 'Bulk Import',
                updated_at: new Date().toISOString(),
              };

              const { data: inserted, error: insertErr } = await supabase
                .from('skus')
                .insert(insertPayload)
                .select()
                .single();

              if (!insertErr && inserted) {
                insertedCount++;
                if (mrp) {
                  await supabase.from('price_history').insert({
                    sku_id: inserted.id,
                    company_id: currentCompanyId,
                    price_type: 'MRP',
                    price_value: mrp,
                    effective_from: today,
                    effective_to: null,
                    changed_by: session?.fullName ?? 'Bulk Import',
                  });
                }
              }
            }
          }

          toast({
            title: 'Import Completed',
            description: `Updated: ${updatedCount} SKUs, Added: ${insertedCount} new SKUs.`,
          });

          refresh();
        } catch (err: any) {
          toast({
            title: 'Import Failed',
            description: err.message || 'Something went wrong',
            variant: 'destructive',
          });
        } finally {
          setIsImporting(false);
          if (fileInputRef.current) fileInputRef.current.value = '';
        }
      },
      error: (err) => {
        toast({ title: 'CSV Read Error', description: err.message, variant: 'destructive' });
        setIsImporting(false);
        if (fileInputRef.current) fileInputRef.current.value = '';
      },
    });
  };

  const handleCellEdit = async (rowId: string, columnId: string, value: string) => {
    if (!currentCompanyId) return;
    const field = columnId as keyof Sku;
    const updatePayload: Record<string, unknown> = { [field]: value || null, updated_at: new Date().toISOString() };
    const { error } = await supabase.from('skus').update(updatePayload).eq('id', rowId);
    if (error) {
      toast({ title: 'Update failed', description: error.message, variant: 'destructive' });
    } else {
      toast({ title: 'Cell updated' });
      refresh();
    }
  };

  const columns = useMemo<GridColumn<Sku>[]>(() => {
    const base: GridColumn<Sku>[] = [
      {
        id: 'sku_code',
        header: 'SKU Code',
        accessorKey: 'sku_code',
        frozen: true,
        size: 130,
        editable: false,
        editor: (row, val, onSave) => (
          <TextCellEditor value={val} onSave={onSave} onCancel={() => {}} />
        ),
        cell: (row) => <span className="flex items-center gap-2"><span className="font-mono font-medium text-primary">{row.sku_code}</span>{!skuEnabled(row) && <Badge variant="outline" className="text-amber-700">Disabled</Badge>}</span>,
      },
      { id: 'prayag_code', header: 'Prayag Code', accessorKey: 'prayag_code', size: 130, editable: false,
        editor: (row, val, onSave) => <TextCellEditor value={val} onSave={onSave} onCancel={() => {}} /> },
      { id: 'description', header: 'Description', accessorKey: 'description', size: 220, editable: false,
        editor: (row, val, onSave) => <TextCellEditor value={val} onSave={onSave} onCancel={() => {}} /> },
      { id: 'color', header: 'Color', accessorKey: 'color', size: 100, editable: false,
        editor: (row, val, onSave) => <TextCellEditor value={val} onSave={onSave} onCancel={() => {}} /> },
      { id: 'product_type', header: 'Type', accessorKey: 'product_type', size: 110, editable: false,
        editor: (row, val, onSave) => <TextCellEditor value={val} onSave={onSave} onCancel={() => {}} /> },
      { id: 'sub_type', header: 'Sub Type', accessorKey: 'sub_type', size: 110, editable: false,
        editor: (row, val, onSave) => <TextCellEditor value={val} onSave={onSave} onCancel={() => {}} /> },
      { id: 'product_series', header: 'Series', accessorKey: 'product_series', size: 110, editable: false,
        editor: (row, val, onSave) => <TextCellEditor value={val} onSave={onSave} onCancel={() => {}} /> },
      { id: 'product_segment', header: 'Segment', accessorKey: 'product_segment', size: 100, editable: false,
        editor: (row, val, onSave) => <TextCellEditor value={val} onSave={onSave} onCancel={() => {}} /> },
      {
        id: 'current_mrp',
        header: 'MRP',
        accessorKey: 'current_mrp',
        size: 110,
        editable: false,
        editor: (row, val, onSave) => <TextCellEditor value={val} onSave={onSave} onCancel={() => {}} />,
        cell: (row) => <span className="font-mono">{formatCurrency(row.current_mrp)}</span>,
      },
      {
        id: 'current_selling_price',
        header: 'Selling Price',
        accessorKey: 'current_selling_price',
        size: 120,
        editable: false,
        editor: (row, val, onSave) => <TextCellEditor value={val} onSave={onSave} onCancel={() => {}} />,
        cell: (row) => <span className="font-mono font-medium">{formatCurrency(row.current_selling_price)}</span>,
      },
      {
        id: 'discount',
        header: 'Discount',
        size: 90,
        accessorFn: (row) => {
          if (!row.current_mrp || !row.current_selling_price) return 0;
          return ((row.current_mrp - row.current_selling_price) / row.current_mrp) * 100;
        },
        cell: (row) => {
          if (!row.current_mrp || !row.current_selling_price) return '—';
          const m = ((row.current_mrp - row.current_selling_price) / row.current_mrp) * 100;
          return <Badge variant="outline" className="font-mono">{m.toFixed(0)}%</Badge>;
        },
        exportValue: (row) => {
          if (!row.current_mrp || !row.current_selling_price) return '';
          const m = ((row.current_mrp - row.current_selling_price) / row.current_mrp) * 100;
          return `${m.toFixed(0)}%`; 
        },
      },
    ];
    for (const key of ['amazon_status', 'flipkart_status'] as const) base.push({
      id: key, header: key === 'amazon_status' ? 'Amazon status' : 'Flipkart status',
      accessorFn: row => row[key] || 'unknown', size: 135,
      cell: row => <Badge variant={row[key] === 'active' ? 'default' : 'outline'}>{row[key] === 'active' ? 'Active' : row[key] === 'inactive' ? 'Inactive' : 'Not verified'}</Badge>,
      exportValue: row => row[key] || 'unknown',
    });
    return base;
  }, [isAdmin]);

  const stats = useMemo(() => {
    const types = new Set();
    let withPrice = 0;
    let mrpSum = 0;
    let amazonActive = 0;
    let flipkartActive = 0;

    for (const sku of skus) {
      if (sku.amazon_status === 'active') amazonActive++;
      if (sku.flipkart_status === 'active') flipkartActive++;
      const mrp = Number(sku.current_mrp);
      const sellingPrice = Number(sku.current_selling_price);

      if (!isNaN(mrp) && !isNaN(sellingPrice)) {
        withPrice++;
      }

      mrpSum += isNaN(mrp) ? 0 : mrp;

      if (sku.product_type) {
        types.add(sku.product_type);
      }
    }

    return {
      total: skus.length,
      amazonActive,
      flipkartActive,
      withPrice,
      avgMrp: skus.length
        ? Number((mrpSum / skus.length).toFixed(2))
        : 0,
      types: types.size,
    };
  }, [skus]);

  return (
    <div className="space-y-5">
      {/* Hidden File Input */}
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleFileUpload}
        accept=".csv"
        className="hidden"
      />

      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">SKU Management</h1>
          <p className="text-sm text-muted-foreground">
            Master data for all SKUs. {isAdmin ? 'You can add, edit, and manage pricing.' : 'Read-only view.'}
          </p>
        </div>
        {isAdmin && (
          <div className="flex flex-wrap items-center justify-end gap-2">
            {canModule(session, 'skus', 'import') && <Button variant="outline" size="sm" onClick={() => setStatusImportOpen(true)}><Upload className="mr-1.5 h-4 w-4" />Import Status Excel</Button>}
            <Button
              variant="outline"
              size="sm"
              onClick={handleDownloadPriceOnlyTemplate}
              title="Download template with only SKU Code, MRP and Selling Price"
            >
              <Download className="mr-1.5 h-4 w-4" />
              Price Template
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={handleDownloadFullTemplate}
              title="Download full CSV template with all SKU fields"
            >
              <Download className="mr-1.5 h-4 w-4" />
              Full Template
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => fileInputRef.current?.click()}
              disabled={isImporting}
            >
              {isImporting ? (
                <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
              ) : (
                <Upload className="mr-1.5 h-4 w-4" />
              )}
              Import / Update CSV
            </Button>
            <Button
              size="sm"
              onClick={() => { setEditingSku(null); setFormOpen(true); }}
            >
              <Plus className="mr-1.5 h-4 w-4" />
              Add SKU
            </Button>
          </div>
        )}
      </div>

      {/* KPI cards */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-3 2xl:grid-cols-6">
        <StatCard icon={Package} label="Total SKUs" value={stats.total.toString()} accent="primary" />
        <StatCard icon={Tag} label="Product Types" value={stats.types.toString()} accent="warning" />
        <StatCard icon={IndianRupee} label="Avg. MRP" value={formatCurrency(stats.avgMrp)} accent="success" />
        <StatCard icon={Layers} label="With Pricing" value={`${stats.withPrice}/${stats.total}`} accent="primary" />
        <StatCard icon={Package} label="Amazon Active SKUs" value={stats.amazonActive.toString()} accent="success" />
        <StatCard icon={Package} label="Flipkart Active SKUs" value={stats.flipkartActive.toString()} accent="success" />
      </div>

      {/* Grid */}
      <Card>
        <CardContent className="p-4">
          {loading ? (
            <div className="flex h-64 items-center justify-center text-muted-foreground">Loading SKUs…</div>
          ) : (
            <DataGrid
              data={skus}
              columns={columns}
              getRowId={(row) => row.id}
              globalFilter={globalFilter}
              onGlobalFilterChange={setGlobalFilter}
              onCellEdit={isAdmin ? handleCellEdit : undefined}
              exportFilename={`skus_master_${new Date().toISOString().slice(0, 10)}.csv`}
              rowActions={(row) => (
                <div className="flex items-center gap-1">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    onClick={(e) => { e.stopPropagation(); setHistorySku(row); setHistoryOpen(true); }}
                    title="View price history"
                  >
                    <History className="h-3.5 w-3.5" />
                  </Button>
                  {isAdmin && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className={`h-7 w-7 ${skuEnabled(row) ? 'text-muted-foreground' : 'text-amber-600'}`}
                      disabled={changingSkuId !== null}
                      onClick={(e) => { e.stopPropagation(); void handleToggleSku(row); }}
                      title={skuEnabled(row) ? 'Disable SKU' : 'Enable SKU'}
                      aria-label={`${skuEnabled(row) ? 'Disable' : 'Enable'} SKU ${row.sku_code}`}
                    >
                      <Power className="h-3.5 w-3.5" />
                    </Button>
                  )}
                  {isAdmin && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7"
                      onClick={(e) => { e.stopPropagation(); setEditingSku(row); setFormOpen(true); }}
                      title="Edit SKU"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                  )}
                  {canDelete && (
                    <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive hover:text-destructive"
                      disabled={isDeleting} title="Delete SKU" aria-label={`Delete SKU ${row.sku_code}`}
                      onClick={(event) => { event.stopPropagation(); setDeletingSku(row); }}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              )}
            />
          )}
        </CardContent>
      </Card>

      <AlertDialog open={!!deletingSku && deletingSku.company_id === currentCompanyId && canDelete} onOpenChange={(open) => { if (!open && !isDeleting) setDeletingSku(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete SKU {deletingSku?.sku_code}?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently deletes the SKU and its linked price history, content and image records. This cannot be undone. SKUs used by other documents may be blocked from deletion.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" disabled={isDeleting}
              onClick={(event) => { event.preventDefault(); void handleDeleteSku(); }}>
              {isDeleting ? 'Deleting…' : 'Delete SKU'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {currentCompanyId && canModule(session, 'skus', 'import') && <SkuStatusImportDialog open={statusImportOpen} onOpenChange={setStatusImportOpen} companyId={currentCompanyId} onSaved={refresh} />}
      <SkuFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        sku={editingSku}
        onSaved={refresh}
      />
      <PriceHistoryDialog
        open={historyOpen}
        onOpenChange={setHistoryOpen}
        sku={historySku}
      />
    </div>
  );
}

function StatCard({
  icon: Icon,
  label,
  value,
  accent,
}: {
  icon: typeof Package;
  label: string;
  value: string;
  accent: 'primary' | 'success' | 'warning';
}) {
  return <ErpMetric label={label} value={value} icon={<Icon />} tone={accent} />;
}

function skuEnabled(sku: Sku) {
  return sku.is_enabled !== false && Number(sku.is_enabled) !== 0;
}

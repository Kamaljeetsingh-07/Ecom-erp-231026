'use client';

import { ChangeEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Calculator, FileSpreadsheet, RefreshCcw, Save, Upload } from 'lucide-react';
import * as XLSX from 'xlsx';
import { useApp } from '@/lib/app-context';
import { canModule } from '@/lib/module-permissions';
import { toast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { DataGrid, type GridColumn } from '@/components/data-grid';

type NetStockRow = {
  sku: string;
  description: string;
  openingStock: number;
  purchaseQuantity: number;
  salesQuantity: number;
  calculatedStock: number;
  liveStock: number | null;
  variance: number | null;
};

type DisplayStockRow = NetStockRow & {
  displayOpeningStock: number;
  displayCalculatedStock: number;
  displayVariance: number | null;
};

const quantity = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });
const formatQuantity = (value: number) => quantity.format(Number(value || 0));
const normalizedHeader = (value: string) => value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

export default function NetStockPage() {
  const { currentCompanyId, session } = useApp();
  const [rows, setRows] = useState<NetStockRow[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [importing, setImporting] = useState(false);
  const [liveInventoryAvailable, setLiveInventoryAvailable] = useState(true);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const canEdit = canModule(session, 'net_stock', 'edit');
  const canImport = canModule(session, 'net_stock', 'import');

  const load = useCallback(async () => {
    if (!currentCompanyId) return;
    setLoading(true);
    try {
      const response = await fetch('/api/net-stock', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'load', companyId: currentCompanyId }),
      });
      const result = await response.json();
      if (!response.ok || result.error) throw new Error(result.error || 'Net stock could not be loaded.');
      const nextRows = (result.data || []) as NetStockRow[];
      setRows(nextRows);
      setDrafts(Object.fromEntries(nextRows.map((row) => [row.sku, String(row.openingStock)])));
      setLiveInventoryAvailable(result.liveInventoryAvailable !== false);
    } catch (error: any) {
      toast({ title: 'Net stock could not be loaded', description: error.message, variant: 'destructive' });
    } finally { setLoading(false); }
  }, [currentCompanyId]);

  useEffect(() => { void load(); }, [load]);

  const changedRows = useMemo(() => rows.filter((row) => {
    const value = Number(drafts[row.sku]);
    return Number.isFinite(value) && value >= 0 && value !== row.openingStock;
  }), [drafts, rows]);

  const invalidOpening = useMemo(() => rows.some((row) => {
    const value = Number(drafts[row.sku]);
    return drafts[row.sku] === '' || !Number.isFinite(value) || value < 0;
  }), [drafts, rows]);

  const saveOpenings = async () => {
    if (!currentCompanyId || !changedRows.length || invalidOpening) return;
    setSaving(true);
    try {
      const response = await fetch('/api/net-stock', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'save', companyId: currentCompanyId, openings: changedRows.map((row) => ({ sku: row.sku, openingStock: Number(drafts[row.sku]) })) }),
      });
      const result = await response.json();
      if (!response.ok || result.error) throw new Error(result.error || 'Opening stock could not be saved.');
      toast({ title: `${result.data.saved} opening stock value${result.data.saved === 1 ? '' : 's'} saved` });
      await load();
    } catch (error: any) {
      toast({ title: 'Opening stock could not be saved', description: error.message, variant: 'destructive' });
    } finally { setSaving(false); }
  };

  const downloadTemplate = () => {
    const sheet = XLSX.utils.json_to_sheet(rows.map((row) => ({ 'SKU Code': row.sku, 'Opening Stock': Number(drafts[row.sku]) || 0 })));
    sheet['!cols'] = [{ wch: 28 }, { wch: 18 }];
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, 'Opening Stock');
    XLSX.writeFile(workbook, 'net-stock-opening-import.xlsx');
  };

  const importOpeningStock = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setImporting(true);
    try {
      const workbook = XLSX.read(await file.arrayBuffer());
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      if (!sheet) throw new Error('Excel file does not contain a worksheet.');
      const imported = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '', raw: true });
      if (!imported.length) throw new Error('The first worksheet has no data rows.');

      const knownSkus = new Map(rows.map((row) => [row.sku.trim().toLowerCase(), row.sku]));
      const nextValues: Record<string, string> = {};
      const unknown: string[] = [];
      imported.forEach((raw, index) => {
        const record = Object.fromEntries(Object.entries(raw).map(([key, value]) => [normalizedHeader(key), value]));
        const skuValue = String(record.sku_code ?? record.sku ?? '').trim();
        const stockValue = record.opening_stock ?? record.opening ?? '';
        if (!skuValue && stockValue === '') return;
        const actualSku = knownSkus.get(skuValue.toLowerCase());
        if (!actualSku) { unknown.push(skuValue || `row ${index + 2}`); return; }
        if (stockValue === '') throw new Error(`Row ${index + 2}: Opening Stock is required.`);
        const numericStock = typeof stockValue === 'string' ? Number(stockValue.replace(/,/g, '').trim()) : Number(stockValue);
        if (!Number.isFinite(numericStock) || numericStock < 0) throw new Error(`Row ${index + 2}: Opening Stock must be zero or a positive number.`);
        nextValues[actualSku] = String(numericStock);
      });

      const matched = Object.keys(nextValues).length;
      if (!matched) throw new Error(unknown.length ? `No matching SKU found. Check: ${unknown.slice(0, 5).join(', ')}` : 'No valid opening stock rows found.');
      if (matched > 5000) throw new Error('A maximum of 5000 SKU rows can be imported at once.');
      setDrafts((current) => ({ ...current, ...nextValues }));
      toast({
        title: `${matched} opening stock value${matched === 1 ? '' : 's'} ready to save`,
        description: unknown.length ? `${unknown.length} unknown SKU${unknown.length === 1 ? '' : 's'} ignored. Click Save to confirm the matched rows.` : 'Review the highlighted values, then click Save.',
      });
    } catch (error) {
      toast({ title: 'Opening stock import failed', description: error instanceof Error ? error.message : 'Please check the Excel file.', variant: 'destructive' });
    } finally { setImporting(false); }
  };

  const gridRows = useMemo<DisplayStockRow[]>(() => rows.map((row) => {
    const parsed = Number(drafts[row.sku]);
    const opening = Number.isFinite(parsed) ? parsed : 0;
    const calculated = opening + row.purchaseQuantity - row.salesQuantity;
    return { ...row, displayOpeningStock: opening, displayCalculatedStock: calculated, displayVariance: row.liveStock == null ? null : calculated - row.liveStock };
  }), [rows, drafts]);

  const totals = useMemo(() => gridRows.reduce((total, row) => ({
    opening: total.opening + row.displayOpeningStock,
    purchase: total.purchase + row.purchaseQuantity,
    sales: total.sales + row.salesQuantity,
    calculated: total.calculated + row.displayCalculatedStock,
  }), { opening: 0, purchase: 0, sales: 0, calculated: 0 }), [gridRows]);

  const columns = useMemo<GridColumn<DisplayStockRow>[]>(() => [
    { id: 'sku', header: 'SKU Code', accessorKey: 'sku', size: 180, frozen: true, cell: (row) => <span className="font-mono font-medium text-foreground">{row.sku}</span> },
    { id: 'description', header: 'Product', accessorKey: 'description', size: 260, cell: (row) => <span className="block max-w-[250px] truncate text-muted-foreground" title={row.description}>{row.description || '—'}</span> },
    { id: 'opening', header: 'Opening Stock', accessorKey: 'displayOpeningStock', filterVariant: 'number', size: 150, cell: (row) => <Input type="number" min="0" step="any" aria-label={`Opening stock for ${row.sku}`} className={`h-7 text-right font-mono text-xs ${Number(drafts[row.sku]) !== row.openingStock ? 'border-blue-400 bg-blue-50 dark:bg-blue-950/50' : ''}`} value={drafts[row.sku] ?? '0'} disabled={!canEdit || saving} onClick={(event) => event.stopPropagation()} onChange={(event) => setDrafts((current) => ({ ...current, [row.sku]: event.target.value }))} /> },
    { id: 'purchase', header: 'Purchase', accessorKey: 'purchaseQuantity', filterVariant: 'number', size: 120, cell: (row) => <span className="block text-right font-mono text-emerald-700 dark:text-emerald-300">{formatQuantity(row.purchaseQuantity)}</span> },
    { id: 'sale', header: 'Net Sale', accessorKey: 'salesQuantity', filterVariant: 'number', size: 120, cell: (row) => <span className="block text-right font-mono text-orange-700 dark:text-orange-300">{formatQuantity(row.salesQuantity)}</span> },
    { id: 'calculated', header: 'Calculated Stock', accessorKey: 'displayCalculatedStock', filterVariant: 'number', size: 155, cell: (row) => <span className={`block text-right font-mono font-bold ${row.displayCalculatedStock < 0 ? 'text-red-600 dark:text-red-300' : 'text-blue-800 dark:text-blue-300'}`}>{formatQuantity(row.displayCalculatedStock)}</span> },
    { id: 'live', header: 'Live Inventory', accessorKey: 'liveStock', filterVariant: 'number', size: 145, cell: (row) => <span className="block text-right font-mono font-semibold text-violet-800">{row.liveStock == null ? '—' : formatQuantity(row.liveStock)}</span> },
    { id: 'variance', header: 'Difference', accessorKey: 'displayVariance', filterVariant: 'number', size: 125, cell: (row) => <span className={`block text-right font-mono font-semibold ${row.displayVariance === 0 ? 'text-emerald-700 dark:text-emerald-300' : row.displayVariance == null ? 'text-muted-foreground' : 'text-red-600 dark:text-red-300'}`}>{row.displayVariance == null ? '—' : formatQuantity(row.displayVariance)}</span> },
  ], [canEdit, drafts, saving]);

  return <div className="space-y-5">
    <input ref={fileInputRef} type="file" className="hidden" accept=".xlsx,.xls" onChange={importOpeningStock} />
    <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
      <div><h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-foreground"><Calculator className="h-6 w-6 text-blue-600 dark:text-blue-300" />Net Stock</h1><p className="mt-1 text-xs text-muted-foreground">Opening Stock + Purchase − Net Sale = Calculated Stock, compared with live barcode inventory.</p></div>
      <Button variant="outline" size="icon" title="Refresh stock" onClick={() => void load()} disabled={loading || saving || importing}><RefreshCcw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /></Button>
    </div>

    {!liveInventoryAvailable && <div className="flex items-center gap-2 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 px-4 py-3 text-sm text-amber-800 dark:text-amber-300"><AlertTriangle className="h-4 w-4 shrink-0" />Calculated stock is available, but the live barcode inventory source is currently unavailable.</div>}
    {invalidOpening && <div className="rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/50 px-4 py-2 text-xs text-red-700 dark:text-red-300">Opening stock must be a valid number equal to or greater than zero.</div>}

    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{[
      ['Opening Stock', totals.opening, 'Manually entered'], ['Total Purchase', totals.purchase, 'All purchase entries'],
      ['Net Sale', totals.sales, 'Sales less sale returns'], ['Calculated Stock', totals.calculated, 'Opening + Purchase − Sale'],
    ].map(([label, value, help]) => <Card key={String(label)}><CardContent className="p-4"><p className="text-xs font-medium text-muted-foreground">{label}</p><p className="mt-1 text-2xl font-semibold text-foreground">{formatQuantity(Number(value))}</p><p className="mt-1 text-[10px] text-muted-foreground">{help}</p></CardContent></Card>)}</div>

    <Card className="p-4 shadow-sm">
      {loading ? <div className="py-16 text-center text-sm text-muted-foreground">Loading net stock...</div> : <DataGrid
        data={gridRows} columns={columns} getRowId={(row) => row.sku}
        globalFilter={search} onGlobalFilterChange={setSearch} pageSize={50} pageSizeOptions={[25, 50, 100, 250, 10000]}
        enableRowSelection={false} emptyMessage="No matching SKUs found." exportFilename="net-stock.csv"
        toolbarActions={<>
          {canImport && <Button variant="outline" size="sm" onClick={downloadTemplate} disabled={!rows.length || saving || importing}><FileSpreadsheet className="mr-2 h-4 w-4" />Excel Template</Button>}
          {canImport && <Button variant="outline" size="sm" onClick={() => fileInputRef.current?.click()} disabled={saving || importing}><Upload className="mr-2 h-4 w-4" />{importing ? 'Importing...' : 'Import Opening'}</Button>}
          {canEdit && <Button size="sm" onClick={() => void saveOpenings()} disabled={saving || importing || !changedRows.length || invalidOpening}><Save className="mr-2 h-4 w-4" />{saving ? 'Saving...' : `Save${changedRows.length ? ` (${changedRows.length})` : ''}`}</Button>}
        </>}
      />}
    </Card>
  </div>;
}

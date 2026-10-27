'use client';

import { ChangeEvent, FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, FileSpreadsheet, FileText, IndianRupee, PackagePlus, Pencil, Plus, ReceiptText, Store, Trash2, Upload, Save, X } from 'lucide-react';
import * as XLSX from 'xlsx';
import { useApp } from '@/lib/app-context';
import { formatCurrency, formatDate } from '@/lib/hooks';
import { supabase, type PurchaseEntry, type PurchaseItem, type Vendor } from '@/lib/supabase';
import { toast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

const today = () => new Date().toISOString().slice(0, 10);
const asNumber = (value: string | number | null | undefined) => Number(value || 0);
const roundMoney = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

type PurchaseLine = {
  id: string;
  entry_id?: string;
  purchase_item_id: string;
  quantity: string;
  mrp: string;
  purchase_rate: string;
};

type InvoiceForm = {
  purchase_date: string;
  invoice_number: string;
  vendor_id: string;
  insurance_rate: string;
  other_charges: string;
  cash_discount: string;
};
type ImportMode = 'vendors' | 'items' | 'entries';

const generateId = () => Math.random().toString(36).substring(2, 9) + Date.now().toString(36);
const newLine = (): PurchaseLine => ({ id: generateId(), purchase_item_id: '', quantity: '1', mrp: '', purchase_rate: '' });
const emptyInvoice = (): InvoiceForm => ({ purchase_date: today(), invoice_number: '', vendor_id: '', insurance_rate: '', other_charges: '', cash_discount: '' });

export default function PurchasesPage() {
  const { currentCompanyId, session } = useApp();
  const [entries, setEntries] = useState<PurchaseEntry[]>([]);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [items, setItems] = useState<PurchaseItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [activeTab, setActiveTab] = useState('entry');
  const [reportFrom, setReportFrom] = useState('');
  const [reportTo, setReportTo] = useState('');
  const [reportPageSize, setReportPageSize] = useState<'50' | '100' | '250' | 'all'>('50');
  const [reportPage, setReportPage] = useState(1);
  const [form, setForm] = useState<InvoiceForm>(emptyInvoice());
  const [lines, setLines] = useState<PurchaseLine[]>([newLine()]);
  const [editingEntryIds, setEditingEntryIds] = useState<string[]>([]);
  const [vendorOpen, setVendorOpen] = useState(false);
  const [itemOpen, setItemOpen] = useState(false);
  const [editingVendorId, setEditingVendorId] = useState<string | null>(null);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [vendorForm, setVendorForm] = useState({ name: '', address: '', phone: '', gstin: '' });
  const [itemForm, setItemForm] = useState({ item_code: '', hsn_code: '', description: '', color: '', default_mrp: '' });
  const [importMode, setImportMode] = useState<ImportMode>('entries');
  const [importing, setImporting] = useState(false);
  
  const excelInputRef = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    if (!currentCompanyId) return;
    setLoading(true);
    const [purchaseResult, vendorResult, itemResult] = await Promise.all([
      supabase.from('purchase_entries').select('*').eq('company_id', currentCompanyId).order('purchase_date', { ascending: false }),
      supabase.from('vendors').select('*').eq('company_id', currentCompanyId).order('name'),
      supabase.from('purchase_items').select('*').eq('company_id', currentCompanyId).order('item_code'),
    ]);
    if (purchaseResult.error || vendorResult.error || itemResult.error) {
      toast({ title: 'Purchase data could not be loaded', variant: 'destructive' });
    } else {
      setEntries(purchaseResult.data || []);
      setVendors(vendorResult.data || []);
      setItems(itemResult.data || []);
    }
    setLoading(false);
  }, [currentCompanyId]);

  useEffect(() => { void refresh(); }, [refresh]);

  const setField = (field: keyof InvoiceForm, value: string) => setForm((current) => ({ ...current, [field]: value }));
  
  const updateLine = (id: string, field: keyof Omit<PurchaseLine, 'id'>, value: string) => 
    setLines((current) => current.map((line) => {
      if (line.id !== id) return line;
      if (field === 'purchase_item_id') {
        const item = items.find((entry) => entry.id === value);
        return { ...line, purchase_item_id: value, mrp: item?.default_mrp ? String(item.default_mrp) : line.mrp };
      }
      return { ...line, [field]: value };
    }));

  const basicValue = (line: PurchaseLine) => roundMoney(asNumber(line.quantity) * asNumber(line.purchase_rate));

  const invoiceTotals = useMemo(() => {
    const quantity = lines.reduce((sum, line) => sum + asNumber(line.quantity), 0);
    const basic = roundMoney(lines.reduce((sum, line) => sum + basicValue(line), 0));
    const insurance = roundMoney(basic * asNumber(form.insurance_rate) / 100);
    const otherCharges = roundMoney(asNumber(form.other_charges));
    const cashDiscount = roundMoney(asNumber(form.cash_discount));
    const taxable = roundMoney(Math.max(0, basic + insurance + otherCharges - cashDiscount));
    const tax = roundMoney(taxable * 0.18);
    return { quantity, basic, insurance, otherCharges, cashDiscount, taxable, tax, total: roundMoney(taxable + tax) };
  }, [lines, form.insurance_rate, form.other_charges, form.cash_discount]);

  const lineAmounts = (line: PurchaseLine, index: number) => {
    const basic = basicValue(line);
    const allocate = (total: number) => {
      if (index === lines.length - 1) {
        const alreadyAllocated = lines.slice(0, index).reduce((sum, earlierLine) => sum + roundMoney(total * basicValue(earlierLine) / (invoiceTotals.basic || 1)), 0);
        return roundMoney(total - alreadyAllocated);
      }
      return roundMoney(total * basic / (invoiceTotals.basic || 1));
    };
    const insurance = allocate(invoiceTotals.insurance);
    const otherCharges = allocate(invoiceTotals.otherCharges);
    const cashDiscount = allocate(invoiceTotals.cashDiscount);
    const taxable = roundMoney(Math.max(0, basic + insurance + otherCharges - cashDiscount));
    const tax = roundMoney(taxable * 0.18);
    return { basic, insurance, otherCharges, cashDiscount, taxable, tax, total: roundMoney(taxable + tax) };
  };

  const savePurchase = async (event: FormEvent) => {
    event.preventDefault();
    if (!currentCompanyId) return;
    if (!form.vendor_id || !form.invoice_number.trim()) {
      toast({ title: 'Vendor and invoice number are required', variant: 'destructive' });
      return;
    }
    if (lines.some((line) => !line.purchase_item_id || asNumber(line.quantity) <= 0 || asNumber(line.mrp) <= 0 || asNumber(line.purchase_rate) <= 0)) {
      toast({ title: 'Select an item and enter valid quantity, MRP and purchase rate for every row', variant: 'destructive' });
      return;
    }
    if (asNumber(form.insurance_rate) < 0 || asNumber(form.other_charges) < 0 || asNumber(form.cash_discount) < 0 || invoiceTotals.cashDiscount > invoiceTotals.basic + invoiceTotals.insurance + invoiceTotals.otherCharges) {
      toast({ title: 'Invoice charges are not valid', description: 'Charges cannot be negative and cash discount cannot exceed the pre-GST amount.', variant: 'destructive' });
      return;
    }
    
    setSaving(true);
    const retainedEntryIds = new Set(lines.map((line) => line.entry_id).filter(Boolean));
    const removedEntryIds = editingEntryIds.filter((id) => !retainedEntryIds.has(id));
    
    const results = await Promise.all(lines.map((line, index) => {
      const amount = lineAmounts(line, index);
      const values = {
        company_id: currentCompanyId, purchase_date: form.purchase_date, invoice_number: form.invoice_number.trim(), vendor_id: form.vendor_id,
        purchase_item_id: line.purchase_item_id, quantity: asNumber(line.quantity), mrp: asNumber(line.mrp), purchase_rate: asNumber(line.purchase_rate),
        basic_value: amount.basic, insurance_rate: asNumber(form.insurance_rate), insurance_amount: amount.insurance, other_charges: amount.otherCharges, cash_discount: amount.cashDiscount,
        taxable_value: amount.taxable, tax_rate: 18, tax_amount: amount.tax, grand_total: amount.total, created_by: session?.email || null,
      };
      return line.entry_id
        ? supabase.from('purchase_entries').update(values).eq('id', line.entry_id)
        : supabase.from('purchase_entries').insert(values);
    }).concat(removedEntryIds.map((id) => supabase.from('purchase_entries').delete().eq('id', id))));
    
    const error = results.find((result) => result.error)?.error;
    setSaving(false);
    if (error) {
      toast({ title: 'Purchase entry was not saved', description: error.message, variant: 'destructive' });
      return;
    }
    toast({ title: editingEntryIds.length ? `Invoice ${form.invoice_number} updated` : `${lines.length} item${lines.length > 1 ? 's' : ''} saved against invoice ${form.invoice_number}` });
    setForm(emptyInvoice());
    setLines([newLine()]);
    setEditingEntryIds([]);
    void refresh();
  };

  const deleteInvoice = async (invoiceNumber: string, vendorId: string) => {
    if (!window.confirm(`Are you sure you want to delete invoice ${invoiceNumber}? This action cannot be undone.`)) return;

    if (!currentCompanyId) return;
    
    const { error } = await supabase
      .from('purchase_entries')
      .delete()
      .eq('company_id', currentCompanyId)
      .eq('invoice_number', invoiceNumber)
      .eq('vendor_id', vendorId);

    if (error) {
      toast({ title: 'Could not delete invoice', description: error.message, variant: 'destructive' });
    } else {
      toast({ title: `Invoice ${invoiceNumber} deleted successfully` });
      void refresh();
    }
  };

  // ... (Other functions like saveVendor, saveItem, removeMaster, etc. remain exactly same)
  const saveVendor = async (event: FormEvent) => {
    event.preventDefault();
    if (!currentCompanyId || !vendorForm.name.trim()) return;
    const values = { company_id: currentCompanyId, ...vendorForm, name: vendorForm.name.trim(), updated_at: new Date().toISOString() };
    const { data, error } = editingVendorId
      ? await supabase.from('vendors').update(values).eq('id', editingVendorId).single()
      : await supabase.from('vendors').insert(values).single();
      
    if (error) { toast({ title: 'Vendor could not be saved', description: error.message, variant: 'destructive' }); return; }
    
    setVendors((current) => (editingVendorId ? current.map((vendor) => vendor.id === editingVendorId ? data : vendor) : [...current, data]).sort((a, b) => a.name.localeCompare(b.name)));
    if (!editingVendorId) setField('vendor_id', data.id);
    
    setVendorForm({ name: '', address: '', phone: '', gstin: '' });
    setEditingVendorId(null);
    setVendorOpen(false);
    toast({ title: editingVendorId ? 'Vendor updated' : 'Vendor added and selected' });
  };

  const saveItem = async (event: FormEvent) => {
    event.preventDefault();
    if (!currentCompanyId || !itemForm.item_code.trim()) return;
    const values = {
      company_id: currentCompanyId, item_code: itemForm.item_code.trim(), hsn_code: itemForm.hsn_code.trim() || null, description: itemForm.description || null,
      color: itemForm.color.trim() || null, default_mrp: itemForm.default_mrp ? asNumber(itemForm.default_mrp) : null, updated_at: new Date().toISOString(),
    };
    
    const { data, error } = editingItemId
      ? await supabase.from('purchase_items').update(values).eq('id', editingItemId).single()
      : await supabase.from('purchase_items').insert(values).single();
      
    if (error) { toast({ title: 'Item could not be saved', description: error.message, variant: 'destructive' }); return; }
    
    setItems((current) => (editingItemId ? current.map((item) => item.id === editingItemId ? data : item) : [...current, data]).sort((a, b) => a.item_code.localeCompare(b.item_code)));
    
    if (!editingItemId) setLines((current) => {
      const target = current.find((line) => !line.purchase_item_id) || current[current.length - 1];
      return current.map((line) => line.id === target.id ? { ...line, purchase_item_id: data.id, mrp: data.default_mrp ? String(data.default_mrp) : line.mrp } : line);
    });
    
    setItemForm({ item_code: '', hsn_code: '', description: '', color: '', default_mrp: '' });
    setEditingItemId(null);
    setItemOpen(false);
    toast({ title: editingItemId ? 'Purchase item updated' : 'Purchase item added and selected' });
  };

  const openVendorEditor = (vendor?: Vendor) => {
    setEditingVendorId(vendor?.id || null);
    setVendorForm(vendor ? { name: vendor.name, address: vendor.address || '', phone: vendor.phone || '', gstin: vendor.gstin || '' } : { name: '', address: '', phone: '', gstin: '' });
    setVendorOpen(true);
  };

  const openItemEditor = (item?: PurchaseItem) => {
    setEditingItemId(item?.id || null);
    setItemForm(item ? { item_code: item.item_code, hsn_code: item.hsn_code || '', description: item.description || '', color: item.color || '', default_mrp: item.default_mrp == null ? '' : String(item.default_mrp) } : { item_code: '', hsn_code: '', description: '', color: '', default_mrp: '' });
    setItemOpen(true);
  };

  const removeMaster = async (table: 'vendors' | 'purchase_items', id: string) => {
    const { error } = await supabase.from(table).delete().eq('id', id);
    if (error) { toast({ title: 'Cannot delete a master used in purchase entries', description: error.message, variant: 'destructive' }); return; }
    if (table === 'vendors') setVendors((current) => current.filter((vendor) => vendor.id !== id));
    else setItems((current) => current.filter((item) => item.id !== id));
    toast({ title: 'Deleted' });
  };

  const importHeaders: Record<ImportMode, string[]> = {
    vendors: ['Vendor Name', 'Address', 'Phone', 'GSTIN'],
    items: ['Item Code', 'HSN Code', 'Description', 'Color', 'Default MRP'],
    entries: ['Purchase Date', 'Invoice Number', 'Vendor Name', 'Item Code', 'Color', 'Quantity', 'MRP', 'Purchase Rate', 'Insurance Rate (%)', 'Other Charges (Line)', 'Cash Discount (Line)', 'Tax Rate'],
  };

  const downloadImportTemplate = (mode: ImportMode) => {
    const sheet = XLSX.utils.aoa_to_sheet([importHeaders[mode]]);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, 'Import Data');
    XLSX.writeFile(workbook, `purchase-${mode}-import-template.xlsx`);
  };

  const openImport = (mode: ImportMode) => {
    setImportMode(mode);
    excelInputRef.current?.click();
  };

  const importExcel = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !currentCompanyId) return;
    try {
      setImporting(true);
      const workbook = XLSX.read(await file.arrayBuffer(), { cellDates: true });
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '', raw: false, dateNF: 'yyyy-mm-dd' });
      if (!rows.length) throw new Error('The first sheet has no data rows');
      const response = await fetch('/api/purchases/import', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ companyId: currentCompanyId, mode: importMode, rows, userEmail: session?.email }) });
      const result = await response.json();
      if (!response.ok || result.error) throw new Error(result.error || 'Excel import failed');
      toast({ title: `${result.data.imported} ${importMode === 'entries' ? 'purchase entries' : importMode} imported successfully` });
      void refresh();
    } catch (error) {
      toast({ title: 'Excel import failed', description: error instanceof Error ? error.message : 'Please check the file and try again', variant: 'destructive' });
    } finally {
      setImporting(false);
    }
  };

  const allReportRows = useMemo(() => entries.map((entry) => ({ entry, vendor: vendors.find((vendor) => vendor.id === entry.vendor_id), item: items.find((item) => item.id === entry.purchase_item_id) })), [entries, vendors, items]);
  const reportRows = useMemo(() => allReportRows.filter(({ entry }) => { const entryDate = entry.purchase_date.slice(0, 10); return (!reportFrom || entryDate >= reportFrom) && (!reportTo || entryDate <= reportTo); }), [allReportRows, reportFrom, reportTo]);
  
  const rowsPerPage = reportPageSize === 'all' ? reportRows.length || 1 : Number(reportPageSize);
  const totalPages = Math.max(1, Math.ceil(reportRows.length / rowsPerPage));
  const currentReportPage = Math.min(reportPage, totalPages);
  const visibleReportRows = useMemo(() => reportRows.slice((currentReportPage - 1) * rowsPerPage, currentReportPage * rowsPerPage), [reportRows, currentReportPage, rowsPerPage]);
  
  useEffect(() => { setReportPage(1); }, [reportFrom, reportTo, reportPageSize]);
  
  const totals = useMemo(() => reportRows.reduce((sum, row) => ({ taxable: sum.taxable + asNumber(row.entry.taxable_value), tax: sum.tax + asNumber(row.entry.tax_amount), total: sum.total + asNumber(row.entry.grand_total) }), { taxable: 0, tax: 0, total: 0 }), [reportRows]);

  const editInvoice = (entry: PurchaseEntry) => {
    const invoiceLines = entries.filter((candidate) => candidate.invoice_number === entry.invoice_number && candidate.vendor_id === entry.vendor_id && candidate.purchase_date === entry.purchase_date);
    setForm({
      purchase_date: entry.purchase_date.slice(0, 10), invoice_number: entry.invoice_number, vendor_id: entry.vendor_id,
      insurance_rate: String(asNumber(invoiceLines[0]?.insurance_rate)),
      other_charges: String(roundMoney(invoiceLines.reduce((sum, line) => sum + asNumber(line.other_charges), 0))),
      cash_discount: String(roundMoney(invoiceLines.reduce((sum, line) => sum + asNumber(line.cash_discount), 0))),
    });
    setLines(invoiceLines.map((line) => ({ id: generateId(), entry_id: line.id, purchase_item_id: line.purchase_item_id, quantity: String(line.quantity), mrp: String(line.mrp), purchase_rate: String(line.purchase_rate) })));
    setEditingEntryIds(invoiceLines.map((line) => line.id));
    setActiveTab('entry');
  };

  const cancelEditing = () => {
    setForm(emptyInvoice());
    setLines([newLine()]);
    setEditingEntryIds([]);
  };

  const downloadReport = () => {
    const headings = ['Date', 'Invoice Number', 'Vendor Name', 'Vendor Address', 'Item Code', 'HSN Code', 'Description', 'Color', 'MRP', 'Purchase Rate', 'Quantity', 'Basic Value', 'Insurance', 'Other Charges', 'Cash Discount', 'GST Taxable Value', 'Tax (18%)', 'Grand Total'];
    const escapeCsv = (value: unknown) => `"${String(value ?? '').replace(/"/g, '""')}"`;
    const rows = reportRows.map(({ entry, vendor, item }) => [
      entry.purchase_date.slice(0, 10), entry.invoice_number, vendor?.name, vendor?.address, item?.item_code, item?.hsn_code, item?.description, item?.color,
      asNumber(entry.mrp).toFixed(2), asNumber(entry.purchase_rate).toFixed(2), entry.quantity, asNumber(entry.basic_value || (asNumber(entry.quantity) * asNumber(entry.purchase_rate))).toFixed(2), asNumber(entry.insurance_amount).toFixed(2), asNumber(entry.other_charges).toFixed(2), asNumber(entry.cash_discount).toFixed(2), asNumber(entry.taxable_value).toFixed(2), asNumber(entry.tax_amount).toFixed(2), asNumber(entry.grand_total).toFixed(2),
    ]);
    rows.push(['', '', '', '', '', '', '', '', '', '', '', '', '', '', '', 'Total', totals.tax.toFixed(2), totals.total.toFixed(2)]);
    const csv = [headings, ...rows].map((row) => row.map(escapeCsv).join(',')).join('\r\n');
    const file = new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(file);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `purchase-report-${reportFrom || 'start'}_to_${reportTo || 'today'}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="bg-background/50 min-h-full text-sm">
      <input type="file" className="hidden" ref={excelInputRef} accept=".xlsx,.xls" onChange={importExcel} />

      {/* Top Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-4 pb-4 border-b">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-foreground">Purchase Documents</h1>
          <p className="text-xs text-muted-foreground mt-1">Manage vendor invoices, goods receipts, and material data.</p>
        </div>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
        {/* Enterprise styled Tabs */}
        <TabsList className="bg-transparent border-b w-full justify-start rounded-none p-0 h-auto gap-4">
          <TabsTrigger value="entry" className="rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent px-2 py-3 shadow-none font-medium">
            <ReceiptText className="mr-2 h-4 w-4" />Document Entry
          </TabsTrigger>
          <TabsTrigger value="report" className="rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent px-2 py-3 shadow-none font-medium">
            <FileText className="mr-2 h-4 w-4" />Document Flow
          </TabsTrigger>
          <TabsTrigger value="vendors" className="rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent px-2 py-3 shadow-none font-medium">
            <Store className="mr-2 h-4 w-4" />Master: Vendors
          </TabsTrigger>
          <TabsTrigger value="items" className="rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent px-2 py-3 shadow-none font-medium">
            <PackagePlus className="mr-2 h-4 w-4" />Master: Materials
          </TabsTrigger>
        </TabsList>

        <TabsContent value="entry" className="space-y-4 mt-2">
          <form onSubmit={savePurchase}>
            
            {/* Header Action Bar */}
            <div className="flex items-center justify-between bg-card px-4 py-2 border rounded-md shadow-sm mb-4">
              <div className="flex items-center gap-2">
                {editingEntryIds.length > 0 ? (
                  <span className="inline-flex items-center rounded-md bg-amber-50 dark:bg-amber-950/50 px-2 py-1 text-xs font-medium text-amber-700 dark:text-amber-300 ring-1 ring-inset ring-amber-600/20">
                    Editing Mode Active
                  </span>
                ) : (
                  <span className="font-semibold text-foreground text-sm">Create Purchase Invoice</span>
                )}
              </div>
              <div className="flex gap-2">
                <Button type="button" variant="outline" size="sm" className="h-8 text-xs" onClick={() => downloadImportTemplate('entries')}>
                  <FileSpreadsheet className="mr-1.5 h-3.5 w-3.5" /> Template
                </Button>
                <Button type="button" variant="outline" size="sm" className="h-8 text-xs" onClick={() => openImport('entries')} disabled={importing}>
                  <Upload className="mr-1.5 h-3.5 w-3.5" /> Import
                </Button>
                {editingEntryIds.length > 0 && (
                  <Button type="button" variant="ghost" size="sm" className="h-8 text-xs text-destructive" onClick={cancelEditing}>
                    <X className="mr-1.5 h-3.5 w-3.5" /> Cancel Edit
                  </Button>
                )}
                <Button type="submit" size="sm" className="h-8 text-xs bg-blue-700 dark:text-white hover:bg-blue-800" disabled={saving}>
                  <Save className="mr-1.5 h-3.5 w-3.5" /> {saving ? 'Saving…' : 'Save Document'}
                </Button>
              </div>
            </div>

            {/* Document Header Section (Basic Data & Adjustments) */}
            <div className="grid lg:grid-cols-2 gap-4 mb-4">
              {/* Basic Data Card */}
              <div className="bg-card border rounded-md shadow-sm">
                <div className="bg-muted/50 px-4 py-2 border-b">
                  <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Basic Data</h3>
                </div>
                <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4">
                  <ERPField label="Posting Date">
                    <Input className="h-8 text-xs" type="date" value={form.purchase_date} onChange={(e) => setField('purchase_date', e.target.value)} required />
                  </ERPField>
                  <ERPField label="Reference/Invoice No">
                    <Input className="h-8 text-xs" value={form.invoice_number} onChange={(e) => setField('invoice_number', e.target.value)} placeholder="e.g. INV-100" required />
                  </ERPField>
                  <div className="sm:col-span-2">
                    <ERPField label="Vendor Account">
                      <div className="flex gap-1">
                        <Select value={form.vendor_id} onValueChange={(v) => setField('vendor_id', v === 'clear' ? '' : v)} required>
                          <SelectTrigger className="h-8 text-xs flex-1"><SelectValue placeholder="Select vendor" /></SelectTrigger>
                          <SelectContent className="text-xs">
                            <SelectItem value="clear" className="text-muted-foreground italic border-b mb-1">Clear selection</SelectItem>
                            {vendors.map((vendor) => (<SelectItem key={vendor.id} value={vendor.id}>{vendor.name}</SelectItem>))}
                          </SelectContent>
                        </Select>
                        <Button type="button" variant="outline" size="icon" className="h-8 w-8" onClick={() => openVendorEditor()}><Plus className="h-4 w-4" /></Button>
                      </div>
                    </ERPField>
                  </div>
                </div>
              </div>

              {/* Conditions / Adjustments Card */}
              <div className="bg-card border rounded-md shadow-sm">
                <div className="bg-muted/50 px-4 py-2 border-b">
                  <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Header Conditions (Before GST)</h3>
                </div>
                <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4">
                  <ERPField label="Insurance Rate (%)">
                    <Input className="h-8 text-xs text-right" type="number" min="0" step="0.0001" value={form.insurance_rate} onChange={(e) => setField('insurance_rate', e.target.value)} placeholder="0.00" />
                  </ERPField>
                  <ERPField label="Freight/Other (₹)">
                    <Input className="h-8 text-xs text-right" type="number" min="0" step="0.01" value={form.other_charges} onChange={(e) => setField('other_charges', e.target.value)} placeholder="0.00" />
                  </ERPField>
                  <div className="sm:col-span-2">
                    <ERPField label="Cash Discount (₹)">
                      <Input className="h-8 text-xs text-right w-1/2" type="number" min="0" step="0.01" value={form.cash_discount} onChange={(e) => setField('cash_discount', e.target.value)} placeholder="0.00" />
                    </ERPField>
                  </div>
                </div>
              </div>
            </div>

            {/* Line Items Table */}
            <div className="bg-card border rounded-md shadow-sm mb-4">
              <div className="flex items-center justify-between bg-muted/50 px-4 py-2 border-b">
                <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Material Line Items</h3>
                <Button type="button" variant="outline" size="sm" className="h-7 text-xs px-2" onClick={() => setLines((current) => [...current, newLine()])}>
                  <Plus className="mr-1 h-3 w-3" /> Add Row
                </Button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-background border-b text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 text-left font-medium w-8">Itm</th>
                      <th className="px-3 py-2 text-left font-medium min-w-[200px]">Material / Description</th>
                      <th className="px-3 py-2 text-center font-medium w-24">Qty</th>
                      <th className="px-3 py-2 text-center font-medium w-28">MRP</th>
                      <th className="px-3 py-2 text-center font-medium w-28">Net Rate</th>
                      <th className="px-3 py-2 text-center font-medium w-32">Basic Val</th>
                      <th className="px-3 py-2 text-center font-medium w-32">Taxable</th>
                      <th className="px-3 py-2 text-center font-medium w-32 text-foreground">Gross Total</th>
                      <th className="px-3 py-2 w-10"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {lines.map((line, index) => { 
                      const item = items.find((entry) => entry.id === line.purchase_item_id); 
                      const amount = lineAmounts(line, index); 
                      return (
                        <tr key={line.id} className="hover:bg-background/80 transition-colors">
                          <td className="px-3 py-2 text-muted-foreground font-mono text-[10px]">{(index + 1).toString().padStart(2, '0')}</td>
                          <td className="px-3 py-1.5">
                            <div className="flex gap-1 items-center">
                              <Select value={line.purchase_item_id} onValueChange={(v) => updateLine(line.id, 'purchase_item_id', v === 'clear' ? '' : v)}>
                                <SelectTrigger className="h-7 text-xs flex-1 bg-transparent border-border"><SelectValue placeholder="Search material..." /></SelectTrigger>
                                <SelectContent className="text-xs">
                                  <SelectItem value="clear" className="text-muted-foreground italic border-b mb-1">Clear</SelectItem>
                                  {items.map((purchaseItem) => (<SelectItem key={purchaseItem.id} value={purchaseItem.id}>{purchaseItem.item_code} — {purchaseItem.color || 'No color'}{purchaseItem.description ? ` - ${purchaseItem.description}` : ''}</SelectItem>))}
                                </SelectContent>
                              </Select>
                              {index === lines.length - 1 && <Button type="button" variant="ghost" size="icon" className="h-6 w-6 text-muted-foreground" onClick={() => openItemEditor()}><Plus className="h-3 w-3" /></Button>}
                            </div>
                            {item?.color && <div className="text-[10px] text-muted-foreground mt-0.5 ml-1">Col: {item.color}</div>}
                          </td>
                          <td className="px-3 py-1.5"><Input className="h-7 text-xs text-left bg-transparent border-border" type="number" min="1" step="1" value={line.quantity} onChange={(e) => updateLine(line.id, 'quantity', e.target.value)} /></td>
                          <td className="px-3 py-1.5"><Input className="h-7 text-xs text-left bg-transparent border-border" type="number" min="0.01" step="0.01" value={line.mrp} onChange={(e) => updateLine(line.id, 'mrp', e.target.value)} /></td>
                          <td className="px-3 py-1.5"><Input className="h-7 text-xs text-left bg-transparent border-border" type="number" min="0.01" step="0.01" value={line.purchase_rate} onChange={(e) => updateLine(line.id, 'purchase_rate', e.target.value)} /></td>
                          <td className="px-3 py-2 text-center font-mono text-muted-foreground">{formatCurrency(amount.basic)}</td>
                          <td className="px-3 py-2 text-center font-mono text-muted-foreground">{formatCurrency(amount.taxable)}</td>
                          <td className="px-3 py-2 text-center font-mono font-semibold text-foreground">{formatCurrency(amount.total)}</td>
                          <td className="px-3 py-2 text-center">
                            {lines.length > 1 && <button type="button" className="text-muted-foreground hover:text-red-500 transition-colors" onClick={() => setLines((current) => current.filter((entry) => entry.id !== line.id))}><Trash2 className="h-4 w-4" /></button>}
                          </td>
                        </tr>
                      ); 
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Right Aligned Document Summary */}
            <div className="flex justify-end mb-10">
              <div className="w-full max-w-sm bg-card border rounded-md shadow-sm p-0">
                <table className="w-full text-xs">
                  <tbody className="divide-y divide-border">
                    <tr>
                      <td className="px-4 py-2.5 text-muted-foreground">Total Quantity</td>
                      <td className="px-4 py-2.5 text-right font-mono">{invoiceTotals.quantity.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</td>
                    </tr>
                    <tr>
                      <td className="px-4 py-2.5 text-muted-foreground">Total Basic Value</td>
                      <td className="px-4 py-2.5 text-right font-mono">{formatCurrency(invoiceTotals.basic)}</td>
                    </tr>
                    {invoiceTotals.insurance > 0 && (
                      <tr>
                        <td className="px-4 py-2 text-muted-foreground">Insurance Amount</td>
                        <td className="px-4 py-2 text-right font-mono">+ {formatCurrency(invoiceTotals.insurance)}</td>
                      </tr>
                    )}
                    {invoiceTotals.otherCharges > 0 && (
                      <tr>
                        <td className="px-4 py-2 text-muted-foreground">Freight/Other Charges</td>
                        <td className="px-4 py-2 text-right font-mono">+ {formatCurrency(invoiceTotals.otherCharges)}</td>
                      </tr>
                    )}
                    {invoiceTotals.cashDiscount > 0 && (
                      <tr>
                        <td className="px-4 py-2 text-muted-foreground">Cash Discount</td>
                        <td className="px-4 py-2 text-right font-mono text-red-600 dark:text-red-300">- {formatCurrency(invoiceTotals.cashDiscount)}</td>
                      </tr>
                    )}
                    <tr className="bg-background/50">
                      <td className="px-4 py-2.5 font-medium text-foreground">Total Taxable Value</td>
                      <td className="px-4 py-2.5 text-right font-mono font-medium">{formatCurrency(invoiceTotals.taxable)}</td>
                    </tr>
                    <tr>
                      <td className="px-4 py-2.5 text-muted-foreground">IGST / CGST+SGST (18%)</td>
                      <td className="px-4 py-2.5 text-right font-mono">+ {formatCurrency(invoiceTotals.tax)}</td>
                    </tr>
                    <tr className="bg-blue-50/50 dark:bg-blue-950/50 border-t-2 border-blue-100 dark:border-blue-800">
                      <td className="px-4 py-4 font-bold text-foreground text-sm">Document Total</td>
                      <td className="px-4 py-4 text-right font-mono font-bold text-blue-700 dark:text-blue-300 text-sm">{formatCurrency(invoiceTotals.total)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
            
          </form>
        </TabsContent>

        <TabsContent value="report">
           {/* Reporting area similar to SAP ALV Grid */}
          <div className="bg-card border rounded-md shadow-sm mb-4">
             <div className="flex flex-wrap items-end gap-4 p-4 bg-background border-b">
                <ERPField label="Date From"><Input className="h-8 text-xs w-36" type="date" value={reportFrom} onChange={(e) => setReportFrom(e.target.value)} /></ERPField>
                <ERPField label="Date To"><Input className="h-8 text-xs w-36" type="date" value={reportTo} onChange={(e) => setReportTo(e.target.value)} /></ERPField>
                <ERPField label="Max Hits">
                  <Select value={reportPageSize} onValueChange={(v) => setReportPageSize(v as typeof reportPageSize)}>
                    <SelectTrigger className="h-8 text-xs w-24 bg-card"><SelectValue placeholder="Hits" /></SelectTrigger>
                    <SelectContent className="text-xs">
                      <SelectItem value="50">50</SelectItem>
                      <SelectItem value="100">100</SelectItem>
                      <SelectItem value="250">250</SelectItem>
                      <SelectItem value="all">All</SelectItem>
                    </SelectContent>
                  </Select>
                </ERPField>
                <div className="flex gap-2 ml-auto">
                  <Button type="button" variant="outline" size="sm" className="h-8 text-xs" onClick={() => { setReportFrom(''); setReportTo(''); }}>Reset</Button>
                  <Button type="button" size="sm" className="h-8 text-xs bg-slate-800 dark:text-white" onClick={downloadReport} disabled={reportRows.length === 0}><Download className="mr-1.5 h-3.5 w-3.5" />Export Data</Button>
                </div>
             </div>

             <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-muted border-b text-muted-foreground uppercase tracking-wider text-[10px]">
                    <tr>
                      {['Post. Date', 'Document No', 'Vendor', 'Material', 'HSN', 'Qty', 'MRP', 'Net Rate', 'Basic Val', 'Taxable', 'Tax', 'Gross Total', 'Action'].map((heading) => <th className="whitespace-nowrap px-3 py-2 text-left font-semibold" key={heading}>{heading}</th>)}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {loading ? (
                      <tr><td colSpan={13} className="p-8 text-center text-muted-foreground">Loading document flow...</td></tr>
                    ) : reportRows.length === 0 ? (
                      <tr><td colSpan={13} className="p-8 text-center text-muted-foreground">No documents found for criteria.</td></tr>
                    ) : (
                      visibleReportRows.map(({ entry, vendor, item }) => (
                        <tr key={entry.id} className="hover:bg-amber-50/30 dark:hover:bg-amber-950/30 transition-colors">
                          <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">{formatDate(entry.purchase_date)}</td>
                          <td className="px-3 py-2 font-mono text-blue-600 dark:text-blue-300 font-medium">{entry.invoice_number}</td>
                          <td className="px-3 py-2 font-medium text-foreground truncate max-w-[150px]" title={vendor?.name}>{vendor?.name || '—'}</td>
                          <td className="px-3 py-2 font-mono text-muted-foreground">{item?.item_code || '—'}</td>
                          <td className="px-3 py-2 font-mono text-muted-foreground">{item?.hsn_code || '—'}</td>
                          <td className="px-3 py-2 text-right">{entry.quantity}</td>
                          <td className="px-3 py-2 text-right">{formatCurrency(asNumber(entry.mrp))}</td>
                          <td className="px-3 py-2 text-right">{formatCurrency(asNumber(entry.purchase_rate))}</td>
                          <td className="px-3 py-2 text-right text-muted-foreground">{formatCurrency(asNumber(entry.basic_value || (asNumber(entry.quantity) * asNumber(entry.purchase_rate))))}</td>
                          <td className="px-3 py-2 text-right text-muted-foreground">{formatCurrency(asNumber(entry.taxable_value))}</td>
                          <td className="px-3 py-2 text-right text-muted-foreground">{formatCurrency(asNumber(entry.tax_amount))}</td>
                          <td className="px-3 py-2 text-right font-medium text-foreground">{formatCurrency(asNumber(entry.grand_total))}</td>
                          <td className="px-3 py-2 text-center">
                             <div className="flex justify-center gap-2">
                                <button type="button" className="text-blue-600 dark:text-blue-300 hover:text-blue-800 dark:hover:text-blue-300" onClick={() => editInvoice(entry)} title="Edit Document"><Pencil className="h-3.5 w-3.5" /></button>
                                <button type="button" className="text-red-500 hover:text-red-700 dark:hover:text-red-300" onClick={() => deleteInvoice(entry.invoice_number, entry.vendor_id)} title="Delete Document"><Trash2 className="h-3.5 w-3.5" /></button>
                             </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                  {reportRows.length > 0 && (
                    <tfoot className="border-t-2 border-border bg-background font-medium">
                      <tr>
                        <td colSpan={9} className="px-3 py-3 text-right text-muted-foreground uppercase text-[10px] tracking-wider font-bold">Aggregate Totals</td>
                        <td className="px-3 py-3 text-right font-mono text-foreground">{formatCurrency(totals.taxable)}</td>
                        <td className="px-3 py-3 text-right font-mono text-muted-foreground">{formatCurrency(totals.tax)}</td>
                        <td className="px-3 py-3 text-right font-mono text-blue-700 dark:text-blue-300 font-bold">{formatCurrency(totals.total)}</td>
                        <td />
                      </tr>
                    </tfoot>
                  )}
                </table>
             </div>
             {reportPageSize !== 'all' && reportRows.length > 0 && (
                <div className="flex items-center justify-between px-4 py-2 border-t text-xs text-muted-foreground bg-background rounded-b-md">
                  <span>Showing {(currentReportPage - 1) * rowsPerPage + 1}–{Math.min(currentReportPage * rowsPerPage, reportRows.length)} of {reportRows.length} hits</span>
                  <div className="flex gap-1">
                    <Button type="button" variant="outline" size="sm" className="h-7 text-xs px-2" disabled={currentReportPage === 1} onClick={() => setReportPage((page) => Math.max(1, page - 1))}>Prev</Button>
                    <Button type="button" variant="outline" size="sm" className="h-7 text-xs px-2" disabled={currentReportPage === totalPages} onClick={() => setReportPage((page) => Math.min(totalPages, page + 1))}>Next</Button>
                  </div>
                </div>
              )}
          </div>
        </TabsContent>

        {/* Vendors and Items Tabs (Simplified Master Data views) */}
        <TabsContent value="vendors">
          <MasterCard 
            title="Vendor Master Record"
            actions={
              <>
                <Button variant="outline" size="sm" className="h-8 text-xs" onClick={() => downloadImportTemplate('vendors')}><FileSpreadsheet className="mr-1.5 h-3.5 w-3.5" /> Template</Button>
                <Button variant="outline" size="sm" className="h-8 text-xs" onClick={() => openImport('vendors')} disabled={importing}><Upload className="mr-1.5 h-3.5 w-3.5" /> Import</Button>
                <Button size="sm" className="h-8 text-xs bg-slate-800 dark:text-white" onClick={() => openVendorEditor()}><Plus className="mr-1.5 h-3.5 w-3.5" /> Create Vendor</Button>
              </>
            }
          >
            <table className="w-full text-xs">
              <thead className="bg-muted border-b text-muted-foreground uppercase tracking-wider text-[10px]">
                <tr>
                  <th className="px-4 py-2 text-left font-semibold">Vendor Name</th>
                  <th className="px-4 py-2 text-left font-semibold">Street/Address</th>
                  <th className="px-4 py-2 text-left font-semibold">Telephone</th>
                  <th className="px-4 py-2 text-left font-semibold">Tax No (GSTIN)</th>
                  <th className="px-4 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {vendors.map((vendor) => (
                  <tr className="hover:bg-background transition-colors" key={vendor.id}>
                    <td className="px-4 py-2.5 font-medium text-foreground">{vendor.name}</td>
                    <td className="px-4 py-2.5 text-muted-foreground">{vendor.address || '—'}</td>
                    <td className="px-4 py-2.5 text-muted-foreground">{vendor.phone || '—'}</td>
                    <td className="px-4 py-2.5 font-mono text-muted-foreground">{vendor.gstin || '—'}</td>
                    <td className="px-4 py-2.5 text-right">
                       <button type="button" className="text-blue-600 dark:text-blue-300 hover:text-blue-800 dark:hover:text-blue-300 mr-3" onClick={() => openVendorEditor(vendor)}><Pencil className="h-3.5 w-3.5" /></button>
                       <button type="button" className="text-red-500 hover:text-red-700 dark:hover:text-red-300" onClick={() => removeMaster('vendors', vendor.id)}><Trash2 className="h-3.5 w-3.5" /></button>
                    </td>
                  </tr>
                ))}
                {vendors.length === 0 && <tr><td className="p-8 text-center text-muted-foreground" colSpan={5}>No vendor records exist.</td></tr>}
              </tbody>
            </table>
          </MasterCard>
        </TabsContent>

        <TabsContent value="items">
          <MasterCard 
            title="Material Master Record" 
            actions={
              <>
                <Button variant="outline" size="sm" className="h-8 text-xs" onClick={() => downloadImportTemplate('items')}><FileSpreadsheet className="mr-1.5 h-3.5 w-3.5" /> Template</Button>
                <Button variant="outline" size="sm" className="h-8 text-xs" onClick={() => openImport('items')} disabled={importing}><Upload className="mr-1.5 h-3.5 w-3.5" /> Import</Button>
                <Button size="sm" className="h-8 text-xs bg-slate-800 dark:text-white" onClick={() => openItemEditor()}><Plus className="mr-1.5 h-3.5 w-3.5" /> Create Material</Button>
              </>
            }
          >
            <table className="w-full text-xs">
              <thead className="bg-muted border-b text-muted-foreground uppercase tracking-wider text-[10px]">
                <tr>
                  <th className="px-4 py-2 text-left font-semibold">Material Code</th>
                  <th className="px-4 py-2 text-left font-semibold">HSN/SAC</th>
                  <th className="px-4 py-2 text-left font-semibold">Description</th>
                  <th className="px-4 py-2 text-left font-semibold">Valuation (MRP)</th>
                  <th className="px-4 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {items.map((item) => (
                  <tr className="hover:bg-background transition-colors" key={item.id}>
                    <td className="px-4 py-2.5 font-mono font-medium text-foreground">{item.item_code}</td>
                    <td className="px-4 py-2.5 font-mono text-muted-foreground">{item.hsn_code || '—'}</td>
                    <td className="px-4 py-2.5 text-foreground">{item.description || '—'} {item.color ? `(${item.color})` : ''}</td>
                    <td className="px-4 py-2.5 font-mono text-muted-foreground">{formatCurrency(item.default_mrp)}</td>
                    <td className="px-4 py-2.5 text-right">
                       <button type="button" className="text-blue-600 dark:text-blue-300 hover:text-blue-800 dark:hover:text-blue-300 mr-3" onClick={() => openItemEditor(item)}><Pencil className="h-3.5 w-3.5" /></button>
                       <button type="button" className="text-red-500 hover:text-red-700 dark:hover:text-red-300" onClick={() => removeMaster('purchase_items', item.id)}><Trash2 className="h-3.5 w-3.5" /></button>
                    </td>
                  </tr>
                ))}
                {items.length === 0 && <tr><td className="p-8 text-center text-muted-foreground" colSpan={5}>No material records exist.</td></tr>}
              </tbody>
            </table>
          </MasterCard>
        </TabsContent>
      </Tabs>

      {/* Dialogs - Kept mostly same but adjusted padding/buttons for consistency */}
      <Dialog open={vendorOpen} onOpenChange={setVendorOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-lg text-foreground">{editingVendorId ? 'Change Vendor Record' : 'Create Vendor Record'}</DialogTitle>
          </DialogHeader>
          <form onSubmit={saveVendor} className="space-y-4 py-2 text-sm">
            <ERPField label="Vendor Name"><Input className="h-8" value={vendorForm.name} onChange={(e) => setVendorForm({ ...vendorForm, name: e.target.value })} required /></ERPField>
            <ERPField label="Street/Address"><Textarea className="min-h-[60px]" value={vendorForm.address} onChange={(e) => setVendorForm({ ...vendorForm, address: e.target.value })} /></ERPField>
            <div className="grid gap-4 sm:grid-cols-2">
              <ERPField label="Telephone"><Input className="h-8" value={vendorForm.phone} onChange={(e) => setVendorForm({ ...vendorForm, phone: e.target.value })} /></ERPField>
              <ERPField label="Tax Number (GSTIN)"><Input className="h-8" value={vendorForm.gstin} onChange={(e) => setVendorForm({ ...vendorForm, gstin: e.target.value })} /></ERPField>
            </div>
            <DialogFooter><Button type="submit" size="sm" className="bg-slate-800 dark:text-white">{editingVendorId ? 'Save Changes' : 'Create Record'}</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={itemOpen} onOpenChange={setItemOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-lg text-foreground">{editingItemId ? 'Change Material Record' : 'Create Material Record'}</DialogTitle>
            <DialogDescription>Use the same material code for different colors, e.g. 501 White and 501 Ivory. Each code and color combination must be unique.</DialogDescription>
          </DialogHeader>
          <form onSubmit={saveItem} className="space-y-4 py-2 text-sm">
            <div className="grid gap-4 sm:grid-cols-2">
              <ERPField label="Material Code"><Input className="h-8 uppercase" value={itemForm.item_code} onChange={(e) => setItemForm({ ...itemForm, item_code: e.target.value.toUpperCase() })} required /></ERPField>
              <ERPField label="HSN/SAC Code"><Input className="h-8" value={itemForm.hsn_code} onChange={(e) => setItemForm({ ...itemForm, hsn_code: e.target.value })} /></ERPField>
            </div>
            <ERPField label="Description"><Input className="h-8" value={itemForm.description} onChange={(e) => setItemForm({ ...itemForm, description: e.target.value })} /></ERPField>
            <div className="grid gap-4 sm:grid-cols-2">
              <ERPField label="Color/Variant"><Input className="h-8" value={itemForm.color} onChange={(e) => setItemForm({ ...itemForm, color: e.target.value })} /></ERPField>
              <ERPField label="Standard MRP"><Input className="h-8 text-right" type="number" min="0" step="0.01" value={itemForm.default_mrp} onChange={(e) => setItemForm({ ...itemForm, default_mrp: e.target.value })} /></ERPField>
            </div>
            <DialogFooter><Button type="submit" size="sm" className="bg-slate-800 dark:text-white">{editingItemId ? 'Save Changes' : 'Create Record'}</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// Custom Utility Components for ERP Look
function ERPField({ label, children }: { label: string; children: React.ReactNode }) { 
  return <div className="space-y-1"><Label className="text-[11px] text-muted-foreground font-medium uppercase tracking-wider">{label}</Label>{children}</div>;
}

function MasterCard({ title, actions, children }: { title: string; actions: React.ReactNode; children: React.ReactNode }) { 
  return (
    <div className="bg-card border rounded-md shadow-sm mb-4">
      <div className="flex flex-wrap items-center justify-between px-4 py-3 border-b bg-background/50">
        <h2 className="font-semibold text-foreground text-sm">{title}</h2>
        <div className="flex gap-2">
          {actions}
        </div>
      </div>
      <div className="overflow-x-auto">
        {children}
      </div>
    </div>
  ); 
}

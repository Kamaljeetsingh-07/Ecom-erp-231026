'use client';

import { ChangeEvent, FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { 
  ClipboardList, 
  Download, 
  FileSpreadsheet, 
  Pencil, 
  Plus, 
  ReceiptText, 
  Trash2, 
  Upload, 
  CheckCircle2, 
  Sparkles
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { useApp } from '@/lib/app-context';
import { formatCurrency, formatDate } from '@/lib/hooks';
import { 
  supabase, 
  type MaterialReceipt, 
  type MaterialReceiptLine, 
  type ProcurementDocument, 
  type ProcurementOrder, 
  type Sku, 
  type StockRequirement, 
  type StockRequirementLine, 
  type Vendor 
} from '@/lib/supabase';
import { toast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';

const today = () => new Date().toISOString().slice(0, 10);
const number = (value: string | number | null | undefined) => Number(value || 0);
const gap = (from?: string | null, to?: string | null) =>
  from && to ? Math.round((Date.parse(to.slice(0, 10)) - Date.parse(from.slice(0, 10))) / 86400000) : null;
const key = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const blankRequirementLine = () => ({ key: key(), sku_id: '', stock_on_hand: '', required_quantity: '', notes: '' });
type RequirementDraftLine = ReturnType<typeof blankRequirementLine> & { line_id?: string };
type DocumentType = 'pi' | 'sales_invoice';
type ImportType = 'stock_raise' | 'orders' | DocumentType;
type DocumentForm = { requirement_id: string; document_number: string; document_date: string; linked_order_ids: string[]; amount: string; notes: string };
const blankDocument = (): DocumentForm => ({ requirement_id: '', document_number: '', document_date: today(), linked_order_ids: [], amount: '', notes: '' });
const parseOrderIds = (value: ProcurementDocument['linked_order_ids']): string[] => {
  if (Array.isArray(value)) return value;
  if (!value) return [];
  try {
    const ids = JSON.parse(value);
    return Array.isArray(ids) ? ids : [];
  } catch {
    return [];
  }
};
const cell = (row: Record<string, unknown>, ...names: string[]) => {
  const normalized = Object.entries(row).reduce<Record<string, unknown>>((out, [key, value]) => ({ ...out, [key.trim().toLowerCase()]: value }), {});
  const value = names.map((name) => normalized[name.toLowerCase()]).find((item) => item !== undefined && item !== null && String(item).trim() !== '');
  return value == null ? '' : String(value).trim();
};
const importDate = (value: string) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new Error(`Invalid date: ${value}`);
  return date.toISOString().slice(0, 10);
};

export default function ProcurementPage() {
  const { currentCompanyId, session } = useApp();
  const [skus, setSkus] = useState<Sku[]>([]);
  const [code, setCode] = useState('');
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [requirements, setRequirements] = useState<StockRequirement[]>([]);
  const [requirementLines, setRequirementLines] = useState<StockRequirementLine[]>([]);
  const [orders, setOrders] = useState<ProcurementOrder[]>([]);
  const [documents, setDocuments] = useState<ProcurementDocument[]>([]);
  const [receipts, setReceipts] = useState<MaterialReceipt[]>([]);
  const [receiptLines, setReceiptLines] = useState<MaterialReceiptLine[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState('summary');
  const importInputRef = useRef<HTMLInputElement>(null);
  const [importType, setImportType] = useState<ImportType>('stock_raise');

  const [requirementForm, setRequirementForm] = useState({ requirement_number: '', requirement_date: today(), vendor_id: 'none', notes: '' });
  const [draftLines, setDraftLines] = useState<RequirementDraftLine[]>([blankRequirementLine()]);
  const [editingRequirementId, setEditingRequirementId] = useState<string | null>(null);

  const [orderForm, setOrderForm] = useState({ requirement_id: '', vendor_id: 'none', order_number: '', order_date: today(), notes: '' });
  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);

  const [piForm, setPiForm] = useState<DocumentForm>(blankDocument());
  const [invoiceForm, setInvoiceForm] = useState<DocumentForm>(blankDocument());
  const [editingDocumentId, setEditingDocumentId] = useState<string | null>(null);

  const [receiptForm, setReceiptForm] = useState({ requirement_id: '', receipt_number: '', received_date: today(), notes: '', quantities: {} as Record<string, string> });
  const [editingReceiptId, setEditingReceiptId] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!currentCompanyId) return;
    setLoading(true);
    const results = await Promise.all([
      supabase.from('skus').select('*').eq('company_id', currentCompanyId).eq('is_enabled', true).order('sku_code'),
      supabase.from('vendors').select('*').eq('company_id', currentCompanyId).order('name'),
      supabase.from('stock_requirements').select('*').eq('company_id', currentCompanyId).order('requirement_date', { ascending: false }),
      supabase.from('stock_requirement_lines').select('*').eq('company_id', currentCompanyId),
      supabase.from('procurement_orders').select('*').eq('company_id', currentCompanyId).order('order_date'),
      supabase.from('procurement_documents').select('*').eq('company_id', currentCompanyId).order('document_date'),
      supabase.from('material_receipts').select('*').eq('company_id', currentCompanyId).order('received_date'),
      supabase.from('material_receipt_lines').select('*').eq('company_id', currentCompanyId),
      supabase.from('companies').select('code').eq('id', currentCompanyId).single(),
    ]);
    const failed = results.find((result) => result.error);
    if (failed?.error) {
      toast({ title: 'Procurement data could not load', description: failed.error.message, variant: 'destructive' });
    } else {
      setSkus((results[0].data || []) as Sku[]);
      setVendors((results[1].data || []) as Vendor[]);
      setRequirements((results[2].data || []) as StockRequirement[]);
      setRequirementLines((results[3].data || []) as StockRequirementLine[]);
      setOrders((results[4].data || []) as ProcurementOrder[]);
      setDocuments((results[5].data || []) as ProcurementDocument[]);
      setReceipts((results[6].data || []) as MaterialReceipt[]);
      setReceiptLines((results[7].data || []) as MaterialReceiptLine[]);
      setCode((results[8].data as { code: string } | null)?.code || '');
    }
    setLoading(false);
  }, [currentCompanyId]);

  useEffect(() => { void refresh(); }, [refresh]);

  // Requirement ID Auto-generation: CompanyCode-DDMM-Sequence
  const generateAutoReqId = useCallback((targetDate = today(), companyCode = code) => {
    const d = new Date(targetDate);
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const compPrefix = companyCode || 'REQ';
    const seq = String(requirements.length + 1).padStart(3, '0');
    return `${compPrefix}-${dd}${mm}-${seq}`;
  }, [requirements.length, code]);

  // Pre-fill on initial load or reset
  useEffect(() => {
    if (!editingRequirementId && (!requirementForm.requirement_number || requirementForm.requirement_number.startsWith('REQ-')) && currentCompanyId) {
      setRequirementForm((prev) => ({ ...prev, requirement_number: generateAutoReqId(prev.requirement_date, code) }));
    }
  }, [editingRequirementId, requirementForm.requirement_number, currentCompanyId, generateAutoReqId, code]);

  const linesFor = (requirementId: string) => requirementLines.filter((line) => line.requirement_id === requirementId);
  const receivedForLine = (lineId: string, exceptReceiptId?: string | null) => 
    receiptLines.filter((line) => line.requirement_line_id === lineId && (!exceptReceiptId || line.receipt_id !== exceptReceiptId))
      .reduce((total, line) => total + number(line.received_quantity), 0);

  const vendorName = (vendorId: string | null) => vendors.find((vendor) => vendor.id === vendorId)?.name || '—';
  const requirementName = (requirementId: string) => requirements.find((item) => item.id === requirementId)?.requirement_number || '—';
  const requirementOptions = requirements.map((requirement) => (
    <SelectItem key={requirement.id} value={requirement.id}>
      {requirement.requirement_number} · {formatDate(requirement.requirement_date)} ({vendorName(requirement.vendor_id)})
    </SelectItem>
  ));

  const saveRequirement = async (event: FormEvent) => {
    event.preventDefault();
    if (!currentCompanyId || !requirementForm.requirement_number.trim() || draftLines.some((line) => !line.sku_id || number(line.required_quantity) <= 0)) {
      toast({ title: 'Requirement number, SKU and required quantity are required', variant: 'destructive' });
      return;
    }
    setSaving(true);
    const values = {
      company_id: currentCompanyId,
      requirement_number: requirementForm.requirement_number.trim(),
      requirement_date: requirementForm.requirement_date,
      vendor_id: requirementForm.vendor_id === 'none' ? null : requirementForm.vendor_id,
      notes: requirementForm.notes.trim() || null,
      created_by: session?.email || null,
      updated_at: new Date().toISOString(),
    };
    const header = editingRequirementId
      ? await supabase.from('stock_requirements').update(values).eq('id', editingRequirementId).single()
      : await supabase.from('stock_requirements').insert(values).single();

    if (header.error || !header.data) {
      setSaving(false);
      toast({ title: 'Stock raise could not save', description: header.error?.message, variant: 'destructive' });
      return;
    }
    const requirementId = (header.data as StockRequirement).id;
    const keptLineIds = new Set(draftLines.map((line) => line.line_id).filter(Boolean));
    const removedLines = editingRequirementId ? linesFor(editingRequirementId).filter((line) => !keptLineIds.has(line.id)) : [];

    const lineResults = await Promise.all([
      ...draftLines.map((line) => {
        const sku = skus.find((item) => item.id === line.sku_id);
        const row = {
          company_id: currentCompanyId,
          requirement_id: requirementId,
          sku_id: line.sku_id,
          sku_code: sku?.sku_code || '',
          stock_on_hand: number(line.stock_on_hand),
          required_quantity: number(line.required_quantity),
          notes: line.notes.trim() || null,
        };
        return line.line_id
          ? supabase.from('stock_requirement_lines').update(row).eq('id', line.line_id)
          : supabase.from('stock_requirement_lines').insert(row);
      }),
      ...removedLines.map((line) => supabase.from('stock_requirement_lines').delete().eq('id', line.id)),
    ]);

    setSaving(false);
    const error = lineResults.find((result) => result.error)?.error;
    if (error) {
      toast({ title: 'Stock raise saved; some SKU rows failed', description: error.message, variant: 'destructive' });
      return;
    }
    toast({ title: editingRequirementId ? 'Stock raise updated' : 'Stock requirement raised' });
    resetRequirement();
    void refresh();
  };

  const resetRequirement = () => {
    setEditingRequirementId(null);
    setRequirementForm({
      requirement_number: generateAutoReqId(today(), code),
      requirement_date: today(),
      vendor_id: 'none',
      notes: '',
    });
    setDraftLines([blankRequirementLine()]);
  };

  const editRequirement = (item: StockRequirement) => {
    setEditingRequirementId(item.id);
    setRequirementForm({
      requirement_number: item.requirement_number,
      requirement_date: item.requirement_date.slice(0, 10),
      vendor_id: item.vendor_id || 'none',
      notes: item.notes || '',
    });
    setDraftLines(linesFor(item.id).map((line) => ({
      key: key(),
      line_id: line.id,
      sku_id: line.sku_id,
      stock_on_hand: String(number(line.stock_on_hand)),
      required_quantity: String(number(line.required_quantity)),
      notes: line.notes || '',
    })));
    setTab('stock-raise');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const deleteRequirement = async (item: StockRequirement) => {
    if (!window.confirm(`Delete stock raise ${item.requirement_number} with all linked records?`)) return;
    const { error } = await supabase.from('stock_requirements').delete().eq('id', item.id);
    if (error) toast({ title: 'Stock raise could not delete', description: error.message, variant: 'destructive' });
    else { toast({ title: 'Stock raise deleted' }); void refresh(); }
  };

  const saveOrder = async (event: FormEvent) => {
    event.preventDefault();
    if (!currentCompanyId || !orderForm.requirement_id || !orderForm.order_number.trim()) {
      toast({ title: 'Requirement and order number are required', variant: 'destructive' });
      return;
    }
    setSaving(true);
    const values = {
      company_id: currentCompanyId,
      requirement_id: orderForm.requirement_id,
      vendor_id: orderForm.vendor_id === 'none' ? null : orderForm.vendor_id,
      order_number: orderForm.order_number.trim(),
      order_date: orderForm.order_date,
      notes: orderForm.notes.trim() || null,
      created_by: session?.email || null,
      updated_at: new Date().toISOString(),
    };
    const { error } = editingOrderId
      ? await supabase.from('procurement_orders').update(values).eq('id', editingOrderId)
      : await supabase.from('procurement_orders').insert(values);

    setSaving(false);
    if (error) { toast({ title: 'Order could not save', description: error.message, variant: 'destructive' }); return; }
    toast({ title: editingOrderId ? 'Order updated' : 'Order recorded' });
    resetOrder();
    void refresh();
  };

  const resetOrder = () => {
    setEditingOrderId(null);
    setOrderForm({ requirement_id: '', vendor_id: 'none', order_number: '', order_date: today(), notes: '' });
  };

  const editOrder = (item: ProcurementOrder) => {
    setEditingOrderId(item.id);
    setOrderForm({
      requirement_id: item.requirement_id,
      vendor_id: item.vendor_id || 'none',
      order_number: item.order_number,
      order_date: item.order_date.slice(0, 10),
      notes: item.notes || '',
    });
    setTab('orders');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const deleteOrder = async (item: ProcurementOrder) => {
    if (!window.confirm(`Delete order ${item.order_number}?`)) return;
    const { error } = await supabase.from('procurement_orders').delete().eq('id', item.id);
    if (error) toast({ title: 'Order could not delete', description: error.message, variant: 'destructive' });
    else { toast({ title: 'Order deleted' }); void refresh(); }
  };

  const saveDocument = async (event: FormEvent, type: DocumentType) => {
    event.preventDefault();
    const form = type === 'pi' ? piForm : invoiceForm;
    if (!currentCompanyId || !form.requirement_id || !form.document_number.trim()) {
      toast({ title: 'Requirement and document number are required', variant: 'destructive' });
      return;
    }
    setSaving(true);
    const values = {
      company_id: currentCompanyId,
      requirement_id: form.requirement_id,
      document_type: type,
      document_number: form.document_number.trim(),
      document_date: form.document_date,
      linked_order_ids: form.linked_order_ids,
      amount: form.amount ? number(form.amount) : null,
      notes: form.notes.trim() || null,
      created_by: session?.email || null,
      updated_at: new Date().toISOString(),
    };
    const { error } = editingDocumentId
      ? await supabase.from('procurement_documents').update(values).eq('id', editingDocumentId)
      : await supabase.from('procurement_documents').insert(values);

    setSaving(false);
    if (error) { toast({ title: 'Document could not save', description: error.message, variant: 'destructive' }); return; }
    toast({ title: editingDocumentId ? 'Document updated' : `${type === 'pi' ? 'PI' : 'Final invoice'} recorded` });
    resetDocument(type);
    void refresh();
  };

  const resetDocument = (type: DocumentType) => {
    setEditingDocumentId(null);
    (type === 'pi' ? setPiForm : setInvoiceForm)(blankDocument());
  };

  const editDocument = (item: ProcurementDocument) => {
    const form = {
      requirement_id: item.requirement_id,
      document_number: item.document_number,
      document_date: item.document_date.slice(0, 10),
      linked_order_ids: parseOrderIds(item.linked_order_ids),
      amount: item.amount == null ? '' : String(number(item.amount)),
      notes: item.notes || '',
    };
    setEditingDocumentId(item.id);
    (item.document_type === 'pi' ? setPiForm : setInvoiceForm)(form);
    setTab(item.document_type);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const deleteDocument = async (item: ProcurementDocument) => {
    if (!window.confirm(`Delete document ${item.document_number}?`)) return;
    const { error } = await supabase.from('procurement_documents').delete().eq('id', item.id);
    if (error) toast({ title: 'Document could not delete', description: error.message, variant: 'destructive' });
    else { toast({ title: 'Document deleted' }); void refresh(); }
  };

  const saveReceipt = async (event: FormEvent) => {
    event.preventDefault();
    if (!currentCompanyId || !receiptForm.requirement_id) {
      toast({ title: 'Select stock requirement', variant: 'destructive' });
      return;
    }
    const currentLines = linesFor(receiptForm.requirement_id);
    const positiveLines = currentLines.filter((line) => number(receiptForm.quantities[line.id]) > 0);
    if (!positiveLines.length) {
      toast({ title: 'Enter quantity for at least one SKU', variant: 'destructive' });
      return;
    }
    for (const line of positiveLines) {
      if (receivedForLine(line.id, editingReceiptId) + number(receiptForm.quantities[line.id]) > number(line.required_quantity)) {
        toast({ title: `${line.sku_code} exceeds required quantity`, variant: 'destructive' });
        return;
      }
    }
    setSaving(true);
    const headerValues = {
      company_id: currentCompanyId,
      requirement_id: receiptForm.requirement_id,
      receipt_number: receiptForm.receipt_number.trim() || null,
      received_date: receiptForm.received_date,
      notes: receiptForm.notes.trim() || null,
      created_by: session?.email || null,
    };
    const header = editingReceiptId
      ? await supabase.from('material_receipts').update(headerValues).eq('id', editingReceiptId).single()
      : await supabase.from('material_receipts').insert(headerValues).single();

    if (header.error || !header.data) {
      setSaving(false);
      toast({ title: 'Receipt could not save', description: header.error?.message, variant: 'destructive' });
      return;
    }
    const receiptId = (header.data as MaterialReceipt).id;
    if (editingReceiptId) await supabase.from('material_receipt_lines').delete().eq('receipt_id', receiptId);

    const results = await Promise.all(
      positiveLines.map((line) =>
        supabase.from('material_receipt_lines').insert({
          company_id: currentCompanyId,
          receipt_id: receiptId,
          requirement_line_id: line.id,
          received_quantity: number(receiptForm.quantities[line.id]),
          notes: null,
        })
      )
    );
    setSaving(false);
    const error = results.find((result) => result.error)?.error;
    if (error) {
      toast({ title: 'Receipt header saved but quantities failed', description: error.message, variant: 'destructive' });
      return;
    }
    toast({ title: editingReceiptId ? 'Receipt updated' : 'Material receipt recorded' });
    resetReceipt();
    void refresh();
  };

  const resetReceipt = () => {
    setEditingReceiptId(null);
    setReceiptForm({ requirement_id: '', receipt_number: '', received_date: today(), notes: '', quantities: {} });
  };

  const editReceipt = (item: MaterialReceipt) => {
    const quantities: Record<string, string> = {};
    receiptLines.filter((line) => line.receipt_id === item.id).forEach((line) => {
      quantities[line.requirement_line_id] = String(number(line.received_quantity));
    });
    setEditingReceiptId(item.id);
    setReceiptForm({
      requirement_id: item.requirement_id,
      receipt_number: item.receipt_number || '',
      received_date: item.received_date.slice(0, 10),
      notes: item.notes || '',
      quantities,
    });
    setTab('receipt');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const deleteReceipt = async (item: MaterialReceipt) => {
    if (!window.confirm(`Delete material receipt ${item.receipt_number || formatDate(item.received_date)}?`)) return;
    const { error } = await supabase.from('material_receipts').delete().eq('id', item.id);
    if (error) toast({ title: 'Receipt could not delete', description: error.message, variant: 'destructive' });
    else { toast({ title: 'Receipt deleted' }); void refresh(); }
  };

  const downloadTemplate = (type: ImportType) => {
    const templates: Record<ImportType, Record<string, string | number>[]> = {
      stock_raise: [{ 'Requirement No': `${code || 'C01'}-2408-001`, 'Requirement Date': today(), 'Vendor Name': 'Example Vendor', 'SKU Code': 'SKU-001', 'Stock On Hand': 25, 'Required Quantity': 100, Notes: 'Urgent requirement' }],
      orders: [{ 'Requirement No': `${code || 'C01'}-2408-001`, 'Vendor Name': 'Example Vendor', 'Order No': 'PO-001', 'Order Date': today(), Notes: 'First supply part' }],
      pi: [{ 'Requirement No': `${code || 'C01'}-2408-001`, 'Document No': 'PI-001', 'Document Date': today(), Amount: 25000, 'Linked Order Nos': 'PO-001', Notes: 'Proforma Invoice' }],
      sales_invoice: [{ 'Requirement No': `${code || 'C01'}-2408-001`, 'Document No': 'INV-001', 'Document Date': today(), Amount: 25000, 'Linked Order Nos': 'PO-001', Notes: 'Final invoice' }],
    };
    const sheet = XLSX.utils.json_to_sheet(templates[type]);
    const instructions = XLSX.utils.aoa_to_sheet([['Procurement import instructions'], ['1. Keep the header names unchanged.'], ['2. Dates format YYYY-MM-DD.'], ['3. SKU and Vendor must already exist.']]);
    sheet['!cols'] = Object.keys(templates[type][0]).map((header) => ({ wch: Math.max(16, header.length + 3) }));
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, 'Import Data');
    XLSX.utils.book_append_sheet(book, instructions, 'Instructions');
    XLSX.writeFile(book, `${type}-import-template.xlsx`);
  };

  const openImport = (type: ImportType) => {
    setImportType(type);
    importInputRef.current?.click();
  };

  const importExcel = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !currentCompanyId) return;
    try {
      const book = XLSX.read(await file.arrayBuffer(), { cellDates: true });
      const sheet = book.Sheets[book.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '', raw: false, dateNF: 'yyyy-mm-dd' }).filter((row) => Object.values(row).some((value) => String(value).trim()));
      if (!rows.length) throw new Error('Excel file has no rows');
      setSaving(true);
      const vendorByName = new Map(vendors.map((v) => [v.name.trim().toLowerCase(), v]));
      const skuByCode = new Map(skus.map((s) => [s.sku_code.trim().toLowerCase(), s]));
      const requirementByNumber = new Map(requirements.map((r) => [r.requirement_number.trim().toLowerCase(), r]));
      let imported = 0;

      if (importType === 'stock_raise') {
        const groups = new Map<string, Record<string, unknown>[]>();
        rows.forEach((row) => {
          const num = cell(row, 'Requirement No');
          if (!num) throw new Error('Requirement No is mandatory');
          groups.set(num, [...(groups.get(num) || []), row]);
        });
        for (const [requirementNumber, group] of groups) {
          const first = group[0];
          const vendorLabel = cell(first, 'Vendor Name');
          const vendor = vendorLabel ? vendorByName.get(vendorLabel.toLowerCase()) : undefined;
          const requirementDate = importDate(cell(first, 'Requirement Date'));
          const header = await supabase.from('stock_requirements').insert({
            company_id: currentCompanyId,
            requirement_number: requirementNumber,
            requirement_date: requirementDate,
            vendor_id: vendor?.id || null,
            notes: cell(first, 'Notes') || null,
            created_by: session?.email || null,
          }).single();
          if (header.error || !header.data) throw new Error(header.error?.message || `Could not create ${requirementNumber}`);
          const requirementId = (header.data as StockRequirement).id;
          for (const row of group) {
            const skuCode = cell(row, 'SKU Code');
            const sku = skuByCode.get(skuCode.toLowerCase());
            if (!sku) throw new Error(`SKU not found: ${skuCode}`);
            const requiredQuantity = number(cell(row, 'Required Quantity'));
            await supabase.from('stock_requirement_lines').insert({
              company_id: currentCompanyId,
              requirement_id: requirementId,
              sku_id: sku.id,
              sku_code: sku.sku_code,
              stock_on_hand: number(cell(row, 'Stock On Hand')),
              required_quantity: requiredQuantity,
              notes: cell(row, 'Notes') || null,
            });
          }
          imported += 1;
        }
      } else if (importType === 'orders') {
        for (const row of rows) {
          const reqNum = cell(row, 'Requirement No');
          const requirement = requirementByNumber.get(reqNum.toLowerCase());
          if (!requirement) throw new Error(`Requirement not found: ${reqNum}`);
          const vendorLabel = cell(row, 'Vendor Name');
          const vendor = vendorLabel ? vendorByName.get(vendorLabel.toLowerCase()) : undefined;
          await supabase.from('procurement_orders').insert({
            company_id: currentCompanyId,
            requirement_id: requirement.id,
            vendor_id: vendor?.id || requirement.vendor_id || null,
            order_number: cell(row, 'Order No'),
            order_date: importDate(cell(row, 'Order Date')),
            notes: cell(row, 'Notes') || null,
            created_by: session?.email || null,
          });
          imported += 1;
        }
      } else {
        const type = importType as DocumentType;
        for (const row of rows) {
          const reqNum = cell(row, 'Requirement No');
          const requirement = requirementByNumber.get(reqNum.toLowerCase());
          if (!requirement) throw new Error(`Requirement not found: ${reqNum}`);
          const orderNumbers = cell(row, 'Linked Order Nos').split(',').map((i) => i.trim()).filter(Boolean);
          const linkedOrders = orders.filter((o) => o.requirement_id === requirement.id && orderNumbers.some((n) => n.toLowerCase() === o.order_number.toLowerCase()));
          await supabase.from('procurement_documents').insert({
            company_id: currentCompanyId,
            requirement_id: requirement.id,
            document_type: type,
            document_number: cell(row, 'Document No'),
            document_date: importDate(cell(row, 'Document Date')),
            linked_order_ids: linkedOrders.map((o) => o.id),
            amount: cell(row, 'Amount') ? number(cell(row, 'Amount')) : null,
            notes: cell(row, 'Notes') || null,
            created_by: session?.email || null,
          });
          imported += 1;
        }
      }
      toast({ title: 'Excel import complete', description: `${imported} record(s) imported.` });
      void refresh();
    } catch (error: any) {
      toast({ title: 'Import failed', description: error.message, variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  const summary = useMemo(() => requirements.map((requirement) => {
    const relatedOrders = orders.filter((item) => item.requirement_id === requirement.id).sort((a, b) => a.order_date.localeCompare(b.order_date));
    const relatedDocs = documents.filter((item) => item.requirement_id === requirement.id);
    const pis = relatedDocs.filter((item) => item.document_type === 'pi').sort((a, b) => a.document_date.localeCompare(b.document_date));
    const invoices = relatedDocs.filter((item) => item.document_type === 'sales_invoice').sort((a, b) => a.document_date.localeCompare(b.document_date));
    const relatedReceipts = receipts.filter((item) => item.requirement_id === requirement.id).sort((a, b) => a.received_date.localeCompare(b.received_date));
    const requestQty = linesFor(requirement.id).reduce((total, line) => total + number(line.required_quantity), 0);
    const receivedQty = linesFor(requirement.id).reduce((total, line) => total + receivedForLine(line.id), 0);
    return { requirement, relatedOrders, pis, invoices, relatedReceipts, requestQty, receivedQty };
  }), [requirements, orders, documents, receipts, requirementLines, receiptLines]);

  const exportSummary = () => {
    const rows = summary.map(({ requirement, relatedOrders, pis, invoices, relatedReceipts, requestQty, receivedQty }) => {
      const order = relatedOrders[0];
      const pi = pis[0];
      const invoice = invoices[0];
      const receipt = relatedReceipts[0];
      return {
        'Requirement No.': requirement.requirement_number,
        'Stock Raise Date': requirement.requirement_date,
        Vendor: vendorName(requirement.vendor_id),
        'Order No(s)': relatedOrders.map((i) => i.order_number).join(', '),
        'PI No(s)': pis.map((i) => i.document_number).join(', '),
        'Invoice No(s)': invoices.map((i) => i.document_number).join(', '),
        'Receipt No(s)': relatedReceipts.map((i) => i.receipt_number || 'Receipt').join(', '),
        'Total Time (days)': gap(requirement.requirement_date, receipt?.received_date) ?? '',
        'Required Qty': requestQty,
        'Received Qty': receivedQty,
        'Pending Qty': Math.max(0, requestQty - receivedQty),
        Status: receivedQty >= requestQty ? 'Complete' : receivedQty ? 'Partial' : 'Not received',
      };
    });
    const sheet = XLSX.utils.json_to_sheet(rows);
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, 'Procurement Summary');
    XLSX.writeFile(book, `procurement-summary-${today()}.xlsx`);
  };

  const docsFor = (type: DocumentType) => documents.filter((item) => item.document_type === type);
  const documentForm = (type: DocumentType) => (type === 'pi' ? piForm : invoiceForm);
  const setDocumentForm = (type: DocumentType, value: DocumentForm) => (type === 'pi' ? setPiForm : setInvoiceForm)(value);

  const proceedToStep = (requirementId: string, targetTab: string) => {
    const req = requirements.find((r) => r.id === requirementId);
    if (targetTab === 'orders') {
      setOrderForm((prev) => ({
        ...prev,
        requirement_id: requirementId,
        vendor_id: req?.vendor_id || 'none',
        order_number: `PO-${req?.requirement_number.split('-').slice(1).join('-') || ''}`,
      }));
    } else if (targetTab === 'pi') {
      setPiForm((prev) => ({
        ...prev,
        requirement_id: requirementId,
        document_number: `PI-${req?.requirement_number.split('-').slice(1).join('-') || ''}`,
        linked_order_ids: orders.filter((o) => o.requirement_id === requirementId).map((o) => o.id),
      }));
    } else if (targetTab === 'sales_invoice') {
      setInvoiceForm((prev) => ({
        ...prev,
        requirement_id: requirementId,
        document_number: `INV-${req?.requirement_number.split('-').slice(1).join('-') || ''}`,
        linked_order_ids: orders.filter((o) => o.requirement_id === requirementId).map((o) => o.id),
      }));
    } else if (targetTab === 'receipt') {
      setReceiptForm((prev) => ({
        ...prev,
        requirement_id: requirementId,
        receipt_number: `GRN-${req?.requirement_number.split('-').slice(1).join('-') || ''}`,
        quantities: {},
      }));
    }
    setTab(targetTab);
  };

  return (
    <div className="space-y-6">
      <input ref={importInputRef} className="hidden" type="file" accept=".xlsx,.xls,.csv" onChange={(event) => void importExcel(event)} />
      
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-foreground">
            <ClipboardList className="h-6 w-6 text-indigo-600 dark:text-indigo-300" /> Procurement Tracker
          </h1>
          <p className="text-xs text-muted-foreground">Lifecycle: Stock Raise → Vendor Order → PI → Final Invoice → GRN Receipt</p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            onClick={() => {
              resetRequirement();
              setTab('stock-raise');
            }}
            className="bg-indigo-600 dark:text-white hover:bg-indigo-700 text-white"
          >
            <Plus className="mr-1.5 h-4 w-4" /> Raise Stock
          </Button>
        </div>
      </div>

      <Tabs value={tab} onValueChange={setTab} className="space-y-5">
        <TabsList className="flex h-auto flex-wrap gap-1 bg-muted p-1 border">
          <TabsTrigger value="summary" className="text-xs">Summary & Register</TabsTrigger>
          <TabsTrigger value="stock-raise" className="text-xs">1. Stock Raise</TabsTrigger>
          <TabsTrigger value="orders" className="text-xs">2. Vendor Order</TabsTrigger>
          <TabsTrigger value="pi" className="text-xs">3. Proforma (PI)</TabsTrigger>
          <TabsTrigger value="sales_invoice" className="text-xs">4. Final Invoice</TabsTrigger>
          <TabsTrigger value="receipt" className="text-xs">5. Material Receipt (GRN)</TabsTrigger>
        </TabsList>

        <TabsContent value="summary">
          <div className="overflow-hidden rounded-lg border bg-card shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3">
              <div>
                <h2 className="font-semibold text-sm">Procurement Lifecycle Summary</h2>
                <p className="text-xs text-muted-foreground">End-to-end trace with lead times and pending receipt calculations.</p>
              </div>
              <Button size="sm" variant="outline" onClick={exportSummary} disabled={!summary.length}>
                <Download className="mr-2 h-4 w-4" /> Export Summary
              </Button>
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-[1300px] w-full text-xs text-left">
                <thead className="bg-muted/50 text-muted-foreground font-semibold uppercase tracking-wider">
                  <tr>
                    <th className="p-3">Stock Raise</th>
                    <th className="p-3">Vendor Order</th>
                    <th className="p-3">PI</th>
                    <th className="p-3">Final Invoice</th>
                    <th className="p-3">Material Receipt</th>
                    <th className="p-3 text-right">Turnaround</th>
                    <th className="p-3 text-right">Req / Recv</th>
                    <th className="p-3 text-center">Next Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {summary.map(({ requirement, relatedOrders, pis, invoices, relatedReceipts, requestQty, receivedQty }) => {
                    const order = relatedOrders[0];
                    const pi = pis[0];
                    const invoice = invoices[0];
                    const receipt = relatedReceipts[0];
                    const totalDays = gap(requirement.requirement_date, receipt?.received_date);
                    const isFullyReceived = receivedQty >= requestQty && requestQty > 0;

                    return (
                      <tr className="hover:bg-background/70 transition-colors" key={requirement.id}>
                        <td className="p-3 font-medium">
                          <span className="font-mono text-indigo-600 dark:text-indigo-300 font-semibold">{requirement.requirement_number}</span>
                          <p className="font-normal text-muted-foreground">{formatDate(requirement.requirement_date)}</p>
                          <p className="text-[11px] text-muted-foreground font-medium">{vendorName(requirement.vendor_id)}</p>
                        </td>
                        <Stage date={order?.order_date} label={order?.order_number} count={relatedOrders.length} days={gap(requirement.requirement_date, order?.order_date)} />
                        <Stage date={pi?.document_date} label={pi?.document_number} count={pis.length} days={gap(order?.order_date || requirement.requirement_date, pi?.document_date)} />
                        <Stage date={invoice?.document_date} label={invoice?.document_number} count={invoices.length} days={gap(pi?.document_date || order?.order_date || requirement.requirement_date, invoice?.document_date)} />
                        <Stage date={receipt?.received_date} label={receipt?.receipt_number || 'GRN'} count={relatedReceipts.length} days={gap(invoice?.document_date || pi?.document_date || order?.order_date || requirement.requirement_date, receipt?.received_date)} />
                        <td className="p-3 text-right font-medium text-indigo-700 dark:text-indigo-300 font-mono">
                          {totalDays != null ? `${totalDays}d` : '—'}
                        </td>
                        <td className="p-3 text-right">
                          <div className="font-mono font-semibold">{requestQty}</div>
                          <div className={isFullyReceived ? 'text-emerald-600 dark:text-emerald-300 font-bold font-mono' : 'text-amber-600 dark:text-amber-300 font-bold font-mono'}>
                            {receivedQty} ({Math.max(0, requestQty - receivedQty)} pend)
                          </div>
                        </td>
                        <td className="p-3 text-center">
                          {!relatedOrders.length ? (
                            <Button size="sm" variant="ghost" className="h-7 text-xs text-indigo-600 dark:text-indigo-300" onClick={() => proceedToStep(requirement.id, 'orders')}>
                              + Order
                            </Button>
                          ) : !pis.length ? (
                            <Button size="sm" variant="ghost" className="h-7 text-xs text-amber-600 dark:text-amber-300" onClick={() => proceedToStep(requirement.id, 'pi')}>
                              + PI
                            </Button>
                          ) : !invoices.length ? (
                            <Button size="sm" variant="ghost" className="h-7 text-xs text-purple-600 dark:text-purple-300" onClick={() => proceedToStep(requirement.id, 'sales_invoice')}>
                              + Invoice
                            </Button>
                          ) : !isFullyReceived ? (
                            <Button size="sm" variant="ghost" className="h-7 text-xs text-emerald-600 dark:text-emerald-300" onClick={() => proceedToStep(requirement.id, 'receipt')}>
                              + GRN
                            </Button>
                          ) : (
                            <Badge className="bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800">Done</Badge>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {!summary.length && (
                    <tr><td colSpan={8} className="p-10 text-center text-muted-foreground">{loading ? 'Loading...' : 'No stock raises yet.'}</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </TabsContent>

        <TabsContent value="stock-raise" className="space-y-5">
          <ExcelTools type="stock_raise" onTemplate={downloadTemplate} onImport={openImport} disabled={saving} />
          <form onSubmit={saveRequirement} className="space-y-5 rounded-lg border bg-card p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-semibold">{editingRequirementId ? 'Edit Stock Raise' : 'Raise Stock Requirement'}</h2>
                <p className="text-xs text-muted-foreground">Auto-generated batch requirement identifier based on company code and date.</p>
              </div>
              <div className="flex items-center gap-2">
                {!editingRequirementId && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 text-xs"
                    onClick={() => setRequirementForm((f) => ({ ...f, requirement_number: generateAutoReqId(f.requirement_date, code) }))}
                  >
                    <Sparkles className="mr-1 h-3.5 w-3.5 text-indigo-600 dark:text-indigo-300" /> Re-generate ID
                  </Button>
                )}
                {editingRequirementId && <Button size="sm" type="button" variant="ghost" onClick={resetRequirement}>Cancel</Button>}
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              <Field label="Requirement No. *">
                <Input required className="font-mono text-xs" value={requirementForm.requirement_number} onChange={(e) => setRequirementForm({ ...requirementForm, requirement_number: e.target.value })} />
              </Field>
              <Field label="Stock Raise Date *">
                <Input
                  required
                  type="date"
                  value={requirementForm.requirement_date}
                  onChange={(e) => {
                    const newDate = e.target.value;
                    setRequirementForm((prev) => ({
                      ...prev,
                      requirement_date: newDate,
                      ...(!editingRequirementId ? { requirement_number: generateAutoReqId(newDate, code) } : {}),
                    }));
                  }}
                />
              </Field>
              <Field label="Preferred Vendor">
                <VendorSelect value={requirementForm.vendor_id} vendors={vendors} onChange={(vendor_id) => setRequirementForm({ ...requirementForm, vendor_id })} />
              </Field>
              <Field label="Notes">
                <Input placeholder="Indent remarks" value={requirementForm.notes} onChange={(e) => setRequirementForm({ ...requirementForm, notes: e.target.value })} />
              </Field>
            </div>

            <LineEditor lines={draftLines} skus={skus} onChange={setDraftLines} />
            
            <div className="flex items-center justify-between pt-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setDraftLines([...draftLines, blankRequirementLine()])}>
                <Plus className="mr-2 h-4 w-4" /> Add Item Row
              </Button>
              <Button disabled={saving} type="submit" size="sm" className="bg-indigo-600 dark:text-white hover:bg-indigo-700 text-white">
                <FileSpreadsheet className="mr-2 h-4 w-4" /> {editingRequirementId ? 'Update Stock Raise' : 'Save & Post Indent'}
              </Button>
            </div>
          </form>

          <Register
            title="Stock Raise Directory"
            empty="No stock raise records."
            rows={requirements}
            columns={['Req No.', 'Raise Date', 'Vendor', 'Items Count']}
            render={(item) => (
              <>
                <td className="p-3 font-mono font-medium text-indigo-600 dark:text-indigo-300">{item.requirement_number}</td>
                <td className="p-3">{formatDate(item.requirement_date)}</td>
                <td className="p-3 font-medium">{vendorName(item.vendor_id)}</td>
                <td className="p-3 font-mono">{linesFor(item.id).length} SKUs</td>
              </>
            )}
            onEdit={editRequirement}
            onDelete={deleteRequirement}
          />
        </TabsContent>

        <TabsContent value="orders" className="space-y-5">
          <ExcelTools type="orders" onTemplate={downloadTemplate} onImport={openImport} disabled={saving} />
          <form onSubmit={saveOrder} className="grid gap-4 rounded-lg border bg-card p-4 shadow-sm md:grid-cols-2 xl:grid-cols-4">
            <FormTitle title={editingOrderId ? 'Edit Vendor Order' : 'Record Purchase Order (PO)'} onCancel={editingOrderId ? resetOrder : undefined} />
            <Field label="Requirement *">
              <RequirementSelect
                value={orderForm.requirement_id}
                options={requirementOptions}
                onChange={(requirement_id) => {
                  const requirement = requirements.find((item) => item.id === requirement_id);
                  setOrderForm({
                    ...orderForm,
                    requirement_id,
                    vendor_id: requirement?.vendor_id || 'none',
                    order_number: `PO-${requirement?.requirement_number.split('-').slice(1).join('-') || ''}`,
                  });
                }}
              />
            </Field>
            <Field label="PO Number *">
              <Input required className="font-mono" value={orderForm.order_number} onChange={(e) => setOrderForm({ ...orderForm, order_number: e.target.value })} />
            </Field>
            <Field label="PO Date *">
              <Input required type="date" value={orderForm.order_date} onChange={(e) => setOrderForm({ ...orderForm, order_date: e.target.value })} />
            </Field>
            <Field label="Vendor">
              <VendorSelect value={orderForm.vendor_id} vendors={vendors} onChange={(vendor_id) => setOrderForm({ ...orderForm, vendor_id })} />
            </Field>
            <div className="md:col-span-3">
              <Field label="Notes">
                <Input value={orderForm.notes} onChange={(e) => setOrderForm({ ...orderForm, notes: e.target.value })} />
              </Field>
            </div>
            <div className="flex items-end">
              <Button disabled={saving} className="w-full" type="submit">
                {editingOrderId ? 'Update Order' : 'Save Purchase Order'}
              </Button>
            </div>
          </form>

          <Register
            title="Vendor Purchase Orders"
            empty="No orders recorded."
            rows={orders}
            columns={['Order No.', 'Order Date', 'Linked Req', 'Vendor']}
            render={(item) => (
              <>
                <td className="p-3 font-mono font-medium">{item.order_number}</td>
                <td className="p-3">{formatDate(item.order_date)}</td>
                <td className="p-3 font-mono text-indigo-600 dark:text-indigo-300">{requirementName(item.requirement_id)}</td>
                <td className="p-3">{vendorName(item.vendor_id)}</td>
              </>
            )}
            onEdit={editOrder}
            onDelete={deleteOrder}
          />
        </TabsContent>

        {(['pi', 'sales_invoice'] as DocumentType[]).map((type) => (
          <TabsContent value={type} key={type} className="space-y-5">
            <ExcelTools type={type} onTemplate={downloadTemplate} onImport={openImport} disabled={saving} />
            <DocumentEditor
              type={type}
              form={documentForm(type)}
              requirements={requirementOptions}
              orders={orders}
              editing={docsFor(type).some((document) => document.id === editingDocumentId)}
              saving={saving}
              onChange={(value) => setDocumentForm(type, value)}
              onSubmit={(event) => void saveDocument(event, type)}
              onCancel={() => resetDocument(type)}
            />
            <Register
              title={type === 'pi' ? 'Proforma Invoices (PI)' : 'Final Vendor Invoices'}
              empty={`No ${type === 'pi' ? 'PI' : 'final invoice'} recorded.`}
              rows={docsFor(type)}
              columns={['Doc No.', 'Date', 'Requirement', 'Linked Orders', 'Amount']}
              render={(item) => (
                <>
                  <td className="p-3 font-mono font-medium">{item.document_number}</td>
                  <td className="p-3">{formatDate(item.document_date)}</td>
                  <td className="p-3 font-mono text-indigo-600 dark:text-indigo-300">{requirementName(item.requirement_id)}</td>
                  <td className="p-3">{parseOrderIds(item.linked_order_ids).map((id) => orders.find((order) => order.id === id)?.order_number).filter(Boolean).join(', ') || '—'}</td>
                  <td className="p-3 text-right font-mono font-bold text-foreground">{item.amount == null ? '—' : formatCurrency(number(item.amount))}</td>
                </>
              )}
              onEdit={editDocument}
              onDelete={deleteDocument}
            />
          </TabsContent>
        ))}

        <TabsContent value="receipt" className="space-y-5">
          <form onSubmit={saveReceipt} className="space-y-5 rounded-lg border bg-card p-4 shadow-sm">
            <FormTitle title={editingReceiptId ? 'Edit Material Receipt' : 'Record Goods Receipt Note (GRN)'} onCancel={editingReceiptId ? resetReceipt : undefined} />
            <div className="grid gap-4 md:grid-cols-3">
              <Field label="Select Requirement *">
                <RequirementSelect
                  value={receiptForm.requirement_id}
                  options={requirementOptions}
                  onChange={(requirement_id) => {
                    const req = requirements.find((r) => r.id === requirement_id);
                    setReceiptForm({
                      ...receiptForm,
                      requirement_id,
                      receipt_number: `GRN-${req?.requirement_number.split('-').slice(1).join('-') || ''}`,
                      quantities: {},
                    });
                  }}
                />
              </Field>
              <Field label="GRN / Receipt No.">
                <Input className="font-mono" value={receiptForm.receipt_number} onChange={(e) => setReceiptForm({ ...receiptForm, receipt_number: e.target.value })} />
              </Field>
              <Field label="Material Received Date *">
                <Input required type="date" value={receiptForm.received_date} onChange={(e) => setReceiptForm({ ...receiptForm, received_date: e.target.value })} />
              </Field>
            </div>

            {receiptForm.requirement_id && (
              <ReceiptLines
                lines={linesFor(receiptForm.requirement_id)}
                quantities={receiptForm.quantities}
                editReceiptId={editingReceiptId}
                receivedForLine={receivedForLine}
                onChange={(quantities) => setReceiptForm({ ...receiptForm, quantities })}
              />
            )}

            <Field label="Delivery Notes / Vehicle No.">
              <Textarea rows={2} value={receiptForm.notes} onChange={(e) => setReceiptForm({ ...receiptForm, notes: e.target.value })} />
            </Field>

            <Button disabled={saving || !receiptForm.requirement_id} type="submit" className="bg-emerald-600 dark:text-white hover:bg-emerald-700 text-white">
              <ReceiptText className="mr-2 h-4 w-4" />
              {editingReceiptId ? 'Update GRN' : 'Save & Post Material Receipt'}
            </Button>
          </form>

          <Register
            title="Material Inward (GRN) Register"
            empty="No material receipts recorded."
            rows={receipts}
            columns={['GRN No.', 'Received Date', 'Requirement', 'Remarks']}
            render={(item) => (
              <>
                <td className="p-3 font-mono font-medium">{item.receipt_number || '—'}</td>
                <td className="p-3">{formatDate(item.received_date)}</td>
                <td className="p-3 font-mono text-indigo-600 dark:text-indigo-300">{requirementName(item.requirement_id)}</td>
                <td className="p-3 text-muted-foreground">{item.notes || '—'}</td>
              </>
            )}
            onEdit={editReceipt}
            onDelete={deleteReceipt}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <Label className="text-xs text-muted-foreground">{label}</Label>
      {children}
    </div>
  );
}

function ExcelTools({ type, onTemplate, onImport, disabled }: { type: ImportType; onTemplate: (type: ImportType) => void; onImport: (type: ImportType) => void; disabled: boolean }) {
  const label = type === 'stock_raise' ? 'Stock Raise' : type === 'orders' ? 'Orders' : type === 'pi' ? 'PI' : 'Final Invoice';
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed bg-background px-4 py-3">
      <div>
        <p className="text-sm font-medium">Bulk Import {label}</p>
        <p className="text-xs text-muted-foreground">Upload standard XLSX structure with pre-mapped schemas.</p>
      </div>
      <div className="flex gap-2">
        <Button type="button" size="sm" variant="outline" onClick={() => onTemplate(type)}>
          <Download className="mr-2 h-4 w-4" /> Template
        </Button>
        <Button type="button" size="sm" onClick={() => onImport(type)} disabled={disabled}>
          <Upload className="mr-2 h-4 w-4" /> Import Excel
        </Button>
      </div>
    </div>
  );
}

function FormTitle({ title, onCancel }: { title: string; onCancel?: () => void }) {
  return (
    <div className="flex items-center justify-between md:col-span-2 xl:col-span-4">
      <h2 className="font-semibold text-sm">{title}</h2>
      {onCancel && <Button size="sm" type="button" variant="ghost" onClick={onCancel}>Cancel Edit</Button>}
    </div>
  );
}

function VendorSelect({ value, vendors, onChange }: { value: string; vendors: Vendor[]; onChange: (value: string) => void }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="text-xs h-9">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="none">Not selected</SelectItem>
        {vendors.map((vendor) => (
          <SelectItem key={vendor.id} value={vendor.id}>{vendor.name}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function RequirementSelect({ value, options, onChange }: { value: string; options: React.ReactNode; onChange: (value: string) => void }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="text-xs h-9">
        <SelectValue placeholder="Select requirement" />
      </SelectTrigger>
      <SelectContent>{options}</SelectContent>
    </Select>
  );
}

function LineEditor({ lines, skus, onChange }: { lines: RequirementDraftLine[]; skus: Sku[]; onChange: (lines: RequirementDraftLine[]) => void }) {
  const update = (index: number, changes: Partial<RequirementDraftLine>) =>
    onChange(lines.map((line, row) => (row === index ? { ...line, ...changes } : line)));

  return (
    <div className="overflow-x-auto rounded border">
      <table className="min-w-[760px] w-full text-xs text-left">
        <thead className="bg-muted/50 text-muted-foreground font-semibold uppercase tracking-wider">
          <tr>
            <th className="p-2.5">SKU *</th>
            <th className="p-2.5 text-right">Stock At Raise</th>
            <th className="p-2.5 text-right">Required Qty *</th>
            <th className="p-2.5">Remarks</th>
            <th className="p-2.5 text-center w-12"></th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {lines.map((line, index) => (
            <tr key={line.key}>
              <td className="p-2 min-w-[220px]">
                <Select value={line.sku_id} onValueChange={(sku_id) => update(index, { sku_id })}>
                  <SelectTrigger className="h-8 text-xs font-mono">
                    <SelectValue placeholder="Select SKU" />
                  </SelectTrigger>
                  <SelectContent>
                    {skus.map((sku) => (
                      <SelectItem key={sku.id} value={sku.id}>{sku.sku_code}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </td>
              <td className="p-2 w-36">
                <Input className="text-right h-8 text-xs font-mono" type="number" min="0" step="0.01" value={line.stock_on_hand} onChange={(e) => update(index, { stock_on_hand: e.target.value })} />
              </td>
              <td className="p-2 w-36">
                <Input required className="text-right h-8 text-xs font-mono font-semibold" type="number" min="0.01" step="0.01" value={line.required_quantity} onChange={(e) => update(index, { required_quantity: e.target.value })} />
              </td>
              <td className="p-2">
                <Input className="h-8 text-xs" placeholder="Note" value={line.notes} onChange={(e) => update(index, { notes: e.target.value })} />
              </td>
              <td className="p-2 text-center">
                <Button disabled={lines.length === 1} size="icon" type="button" variant="ghost" className="h-7 w-7 text-destructive" onClick={() => onChange(lines.filter((_, row) => row !== index))}>
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Stage({ date, label, count, days }: { date?: string; label?: string | null; count: number; days: number | null }) {
  return (
    <td className="p-3">
      {date ? (
        <>
          <p className="font-medium text-foreground font-mono">{label}{count > 1 ? ` +${count - 1}` : ''}</p>
          <p className="text-[11px] text-muted-foreground">{formatDate(date)}</p>
          {days != null && <p className="text-[10px] font-semibold text-indigo-600 dark:text-indigo-300 mt-0.5">+{days}d lag</p>}
        </>
      ) : (
        <span className="text-muted-foreground text-[11px] italic">Pending</span>
      )}
    </td>
  );
}

function Register<T extends { id: string }>({
  title,
  empty,
  rows,
  columns,
  render,
  onEdit,
  onDelete,
}: {
  title: string;
  empty: string;
  rows: T[];
  columns: string[];
  render: (row: T) => React.ReactNode;
  onEdit: (row: T) => void;
  onDelete: (row: T) => void;
}) {
  return (
    <div className="overflow-hidden rounded-lg border bg-card shadow-sm">
      <div className="border-b px-5 py-3">
        <h2 className="font-semibold text-xs uppercase tracking-wider text-muted-foreground">{title} ({rows.length})</h2>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs text-left">
          <thead className="bg-muted/50 border-b text-muted-foreground font-semibold uppercase tracking-wider">
            <tr>
              {columns.map((column) => <th className="p-3" key={column}>{column}</th>)}
              <th className="p-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((row) => (
              <tr className="hover:bg-background transition-colors" key={row.id}>
                {render(row)}
                <td className="p-3 text-right whitespace-nowrap">
                  <Button onClick={() => onEdit(row)} size="icon" variant="ghost" className="h-7 w-7 text-blue-600 dark:text-blue-300">
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                  <Button onClick={() => onDelete(row)} size="icon" variant="ghost" className="h-7 w-7 text-red-600 dark:text-red-300">
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </td>
              </tr>
            ))}
            {!rows.length && <tr><td className="p-8 text-center text-muted-foreground" colSpan={columns.length + 1}>{empty}</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function DocumentEditor({
  type,
  form,
  requirements,
  orders,
  editing,
  saving,
  onChange,
  onSubmit,
  onCancel,
}: {
  type: DocumentType;
  form: DocumentForm;
  requirements: React.ReactNode;
  orders: ProcurementOrder[];
  editing: boolean;
  saving: boolean;
  onChange: (form: DocumentForm) => void;
  onSubmit: (event: FormEvent) => void;
  onCancel: () => void;
}) {
  const title = type === 'pi' ? 'Proforma Invoice (PI)' : 'Final Sales Invoice';
  const matchingOrders = orders.filter((order) => order.requirement_id === form.requirement_id);

  return (
    <form onSubmit={onSubmit} className="space-y-4 rounded-lg border bg-card p-4 shadow-sm">
      <FormTitle title={editing ? `Edit ${title}` : `Record ${title}`} onCancel={editing ? onCancel : undefined} />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Field label="Select Requirement *">
          <RequirementSelect
            value={form.requirement_id}
            options={requirements}
            onChange={(requirement_id) => {
              const linked = orders.filter((o) => o.requirement_id === requirement_id).map((o) => o.id);
              onChange({ ...form, requirement_id, linked_order_ids: linked });
            }}
          />
        </Field>
        <Field label="Document No. *">
          <Input required className="font-mono text-xs" value={form.document_number} onChange={(e) => onChange({ ...form, document_number: e.target.value })} />
        </Field>
        <Field label="Document Date *">
          <Input required type="date" value={form.document_date} onChange={(e) => onChange({ ...form, document_date: e.target.value })} />
        </Field>
        <Field label="Billed Amount (₹)">
          <Input type="number" min="0" step="0.01" className="font-mono font-semibold" value={form.amount} onChange={(e) => onChange({ ...form, amount: e.target.value })} />
        </Field>
      </div>
      <div>
        <Label className="text-xs text-muted-foreground">Auto-Mapped Linked Orders</Label>
        <div className="mt-1 flex min-h-[40px] flex-wrap gap-x-5 gap-y-2 rounded border bg-background/50 p-2.5 text-xs">
          {matchingOrders.map((order) => (
            <label className="flex items-center gap-1.5 font-mono cursor-pointer" key={order.id}>
              <input
                type="checkbox"
                checked={form.linked_order_ids.includes(order.id)}
                onChange={(e) =>
                  onChange({
                    ...form,
                    linked_order_ids: e.target.checked
                      ? [...form.linked_order_ids, order.id]
                      : form.linked_order_ids.filter((id) => id !== order.id),
                  })
                }
              />
              {order.order_number}
            </label>
          ))}
          {form.requirement_id && !matchingOrders.length && (
            <span className="text-xs text-muted-foreground italic">No purchase orders found for this requirement.</span>
          )}
        </div>
      </div>
      <Field label="Notes">
        <Textarea rows={2} value={form.notes} onChange={(e) => onChange({ ...form, notes: e.target.value })} />
      </Field>
      <Button disabled={saving} type="submit" size="sm" className="bg-indigo-600 dark:text-white hover:bg-indigo-700 text-white">
        {editing ? `Update ${title}` : `Save & Map ${title}`}
      </Button>
    </form>
  );
}

function ReceiptLines({
  lines,
  quantities,
  editReceiptId,
  receivedForLine,
  onChange,
}: {
  lines: StockRequirementLine[];
  quantities: Record<string, string>;
  editReceiptId: string | null;
  receivedForLine: (id: string, exceptId?: string | null) => number;
  onChange: (values: Record<string, string>) => void;
}) {
  const receiveAllPending = () => {
    const nextQuantities: Record<string, string> = {};
    lines.forEach((line) => {
      const prev = receivedForLine(line.id, editReceiptId);
      const pending = Math.max(0, number(line.required_quantity) - prev);
      if (pending > 0) nextQuantities[line.id] = String(pending);
    });
    onChange(nextQuantities);
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold uppercase text-muted-foreground">Material Items Inward</span>
        <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={receiveAllPending}>
          <CheckCircle2 className="mr-1 h-3.5 w-3.5 text-emerald-600 dark:text-emerald-300" /> Receive All Pending
        </Button>
      </div>
      <div className="overflow-x-auto rounded border">
        <table className="min-w-[700px] w-full text-xs text-left">
          <thead className="bg-muted/50 text-muted-foreground font-semibold uppercase tracking-wider">
            <tr>
              <th className="p-2.5">SKU Code</th>
              <th className="p-2.5 text-right">Required</th>
              <th className="p-2.5 text-right">Prev Received</th>
              <th className="p-2.5 text-right">Pending</th>
              <th className="p-2.5 text-right w-44">Inward Qty (Now)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {lines.map((line) => {
              const previous = receivedForLine(line.id, editReceiptId);
              const pending = Math.max(0, number(line.required_quantity) - previous);
              return (
                <tr key={line.id}>
                  <td className="p-2.5 font-mono font-medium">{line.sku_code}</td>
                  <td className="p-2.5 text-right font-mono">{number(line.required_quantity)}</td>
                  <td className="p-2.5 text-right font-mono text-emerald-600 dark:text-emerald-300">{previous}</td>
                  <td className="p-2.5 text-right font-mono font-semibold text-amber-600 dark:text-amber-300">{pending}</td>
                  <td className="p-2 text-right">
                    <Input
                      className="ml-auto w-32 h-8 text-right font-mono font-bold"
                      type="number"
                      min="0"
                      max={pending}
                      step="0.01"
                      placeholder="0.00"
                      value={quantities[line.id] || ''}
                      onChange={(e) => onChange({ ...quantities, [line.id]: e.target.value })}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

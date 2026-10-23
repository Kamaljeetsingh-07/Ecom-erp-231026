'use client';

import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { Banknote, BookOpenText, Building2, CreditCard, FileCheck2, FileMinus2, FileSpreadsheet, FileText, Landmark, Trash2, WalletCards, Pencil, Save, X, Plus, List } from 'lucide-react';
import * as XLSX from 'xlsx';
import { useApp } from '@/lib/app-context';
import { formatCurrency, formatDate } from '@/lib/hooks';
import { supabase, type PurchaseEntry, type Vendor, type VendorCreditNote, type VendorDebitNote, type VendorOpeningBalance, type VendorPayment } from '@/lib/supabase';
import { toast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

const today = () => new Date().toISOString().slice(0, 10);
const asNumber = (value: string | number | null | undefined) => Number(value || 0);
const invoiceKey = (vendorId: string, invoiceDate: string, invoiceNumber: string) => `${vendorId}|${invoiceDate.slice(0, 10)}|${invoiceNumber}`;

type Invoice = {
  key: string;
  vendor_id: string;
  invoice_date: string;
  invoice_number: string;
  amount: number;
};

type PaymentForm = {
  vendor_id: string;
  payment_date: string;
  invoice_key: string;
  amount: string;
  payment_method: string;
  reference_number: string;
  notes: string;
};

type DebitNoteForm = {
  vendor_id: string;
  debit_note_date: string;
  debit_note_number: string;
  invoice_key: string;
  amount: string;
  reason: string;
};

type CreditNoteForm = {
  vendor_id: string;
  debit_note_id: string;
  credit_note_date: string;
  credit_note_number: string;
  invoice_key: string;
  amount: string;
  refund_received: boolean;
  refund_date: string;
  notes: string;
};

type OpeningBalanceForm = {
  vendor_id: string;
  opening_date: string;
  amount: string;
  balance_type: 'payable' | 'advance';
  notes: string;
};

const emptyPayment = (): PaymentForm => ({
  vendor_id: '', payment_date: today(), invoice_key: 'unallocated', amount: '', payment_method: 'Bank Transfer', reference_number: '', notes: '',
});
const emptyDebitNote = (): DebitNoteForm => ({ vendor_id: '', debit_note_date: today(), debit_note_number: '', invoice_key: 'none', amount: '', reason: '' });
const emptyCreditNote = (): CreditNoteForm => ({ vendor_id: '', debit_note_id: 'none', credit_note_date: today(), credit_note_number: '', invoice_key: 'none', amount: '', refund_received: false, refund_date: today(), notes: '' });
const emptyOpeningBalance = (): OpeningBalanceForm => ({ vendor_id: '', opening_date: today(), amount: '', balance_type: 'payable', notes: '' });

export default function PaymentsPage() {
  const { currentCompanyId, session } = useApp();
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [entries, setEntries] = useState<PurchaseEntry[]>([]);
  const [payments, setPayments] = useState<VendorPayment[]>([]);
  const [openingBalances, setOpeningBalances] = useState<VendorOpeningBalance[]>([]);
  const [debitNotes, setDebitNotes] = useState<VendorDebitNote[]>([]);
  const [creditNotes, setCreditNotes] = useState<VendorCreditNote[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [activeTab, setActiveTab] = useState('payments');
  
  // Forms & Editing States
  const [form, setForm] = useState<PaymentForm>(emptyPayment());
  const [editingPaymentId, setEditingPaymentId] = useState<string | null>(null);
  
  const [debitForm, setDebitForm] = useState<DebitNoteForm>(emptyDebitNote());
  const [creditForm, setCreditForm] = useState<CreditNoteForm>(emptyCreditNote());
  const [editingDebitNoteId, setEditingDebitNoteId] = useState<string | null>(null);
  const [editingCreditNoteId, setEditingCreditNoteId] = useState<string | null>(null);
  const [openingForm, setOpeningForm] = useState<OpeningBalanceForm>(emptyOpeningBalance());
  const [ledgerVendorId, setLedgerVendorId] = useState('');

  const refresh = useCallback(async () => {
    if (!currentCompanyId) return;
    setLoading(true);
    const [vendorResult, entryResult, paymentResult, openingResult, debitResult, creditResult] = await Promise.all([
      supabase.from('vendors').select('*').eq('company_id', currentCompanyId).order('name'),
      supabase.from('purchase_entries').select('*').eq('company_id', currentCompanyId).order('purchase_date'),
      supabase.from('vendor_payments').select('*').eq('company_id', currentCompanyId).order('payment_date', { ascending: false }),
      supabase.from('vendor_opening_balances').select('*').eq('company_id', currentCompanyId).order('opening_date'),
      supabase.from('vendor_debit_notes').select('*').eq('company_id', currentCompanyId).order('debit_note_date', { ascending: false }),
      supabase.from('vendor_credit_notes').select('*').eq('company_id', currentCompanyId).order('credit_note_date', { ascending: false }),
    ]);
    if (vendorResult.error || entryResult.error || paymentResult.error || openingResult.error || debitResult.error || creditResult.error) {
      toast({ title: 'Payment data could not be loaded', variant: 'destructive' });
    } else {
      setVendors(vendorResult.data || []);
      setEntries(entryResult.data || []);
      setPayments(paymentResult.data || []);
      setOpeningBalances(openingResult.data || []);
      setDebitNotes(debitResult.data || []);
      setCreditNotes(creditResult.data || []);
    }
    setLoading(false);
  }, [currentCompanyId]);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    if (!ledgerVendorId && vendors[0]) setLedgerVendorId(vendors[0].id);
  }, [vendors, ledgerVendorId]);

  const invoices = useMemo(() => {
    const grouped = new Map<string, Invoice>();
    entries.forEach((entry) => {
      const key = invoiceKey(entry.vendor_id, entry.purchase_date, entry.invoice_number);
      const previous = grouped.get(key);
      grouped.set(key, {
        key, vendor_id: entry.vendor_id, invoice_date: entry.purchase_date.slice(0, 10),
        invoice_number: entry.invoice_number, amount: (previous?.amount || 0) + asNumber(entry.grand_total),
      });
    });
    return Array.from(grouped.values()).sort((a, b) => b.invoice_date.localeCompare(a.invoice_date) || b.invoice_number.localeCompare(a.invoice_number));
  }, [entries]);

  const paidAgainstInvoice = useCallback((invoice: Invoice) => payments
    .filter((payment) => payment.vendor_id === invoice.vendor_id && payment.invoice_number === invoice.invoice_number && (payment.invoice_date || '').slice(0, 10) === invoice.invoice_date && payment.id !== editingPaymentId)
    .reduce((sum, payment) => sum + asNumber(payment.amount), 0), [payments, editingPaymentId]);

  const vendorBalances = useMemo(() => vendors.map((vendor) => {
    const purchased = invoices.filter((invoice) => invoice.vendor_id === vendor.id).reduce((sum, invoice) => sum + invoice.amount, 0);
    const paid = payments.filter((payment) => payment.vendor_id === vendor.id).reduce((sum, payment) => sum + asNumber(payment.amount), 0);
    const opening = openingBalances.filter((openingBalance) => openingBalance.vendor_id === vendor.id).reduce((sum, openingBalance) => sum + (openingBalance.balance_type === 'advance' ? -asNumber(openingBalance.amount) : asNumber(openingBalance.amount)), 0);
    const debitNoteAmount = debitNotes.filter((note) => note.vendor_id === vendor.id).reduce((sum, note) => sum + asNumber(note.amount), 0);
    const standaloneCreditNoteAmount = creditNotes.filter((note) => note.vendor_id === vendor.id && !note.debit_note_id).reduce((sum, note) => sum + asNumber(note.amount), 0);
    const refundsReceived = creditNotes.filter((note) => note.vendor_id === vendor.id && Boolean(note.refund_received)).reduce((sum, note) => sum + asNumber(note.amount), 0);
    return { vendor, opening, purchased, paid, debitNoteAmount, standaloneCreditNoteAmount, refundsReceived, balance: opening + purchased - paid - debitNoteAmount - standaloneCreditNoteAmount + refundsReceived };
  }), [vendors, invoices, payments, openingBalances, debitNotes, creditNotes]);

  const selectedVendorInvoices = useMemo(() => invoices.filter((invoice) => invoice.vendor_id === form.vendor_id), [invoices, form.vendor_id]);
  const selectedVendorBalance = vendorBalances.find((entry) => entry.vendor.id === form.vendor_id)?.balance || 0;
  const selectedLedgerVendor = vendors.find((vendor) => vendor.id === ledgerVendorId);
  const selectedLedgerBalance = vendorBalances.find((entry) => entry.vendor.id === ledgerVendorId);

  const setField = (field: keyof PaymentForm, value: string) => setForm((current) => ({ ...current, [field]: value }));
  const selectPaymentVendor = (vendorId: string) => setForm((current) => ({ ...current, vendor_id: vendorId, invoice_key: 'unallocated' }));
  
  const selectedDebitVendorInvoices = useMemo(() => invoices.filter((invoice) => invoice.vendor_id === debitForm.vendor_id), [invoices, debitForm.vendor_id]);
  const selectedCreditVendorInvoices = useMemo(() => invoices.filter((invoice) => invoice.vendor_id === creditForm.vendor_id), [invoices, creditForm.vendor_id]);
  const selectedCreditVendorDebitNotes = useMemo(() => debitNotes.filter((note) => note.vendor_id === creditForm.vendor_id), [debitNotes, creditForm.vendor_id]);

  // Payment Save (Handles both Insert & Update)
  const savePayment = async (event: FormEvent) => {
    event.preventDefault();
    if (!currentCompanyId || !form.vendor_id || asNumber(form.amount) <= 0) {
      toast({ title: 'Vendor and a valid payment amount are required', variant: 'destructive' });
      return;
    }
    const linkedInvoice = form.invoice_key === 'unallocated' ? undefined : invoices.find((invoice) => invoice.key === form.invoice_key);
    
    setSaving(true);
    const payload = {
      company_id: currentCompanyId,
      vendor_id: form.vendor_id,
      payment_date: form.payment_date,
      invoice_number: linkedInvoice?.invoice_number || null,
      invoice_date: linkedInvoice?.invoice_date || null,
      amount: asNumber(form.amount),
      payment_method: form.payment_method,
      reference_number: form.reference_number.trim() || null,
      notes: form.notes.trim() || null,
      created_by: session?.email || null,
    };

    const { error } = editingPaymentId
      ? await supabase.from('vendor_payments').update(payload).eq('id', editingPaymentId)
      : await supabase.from('vendor_payments').insert(payload);

    setSaving(false);
    
    if (error) {
      toast({ title: 'Payment could not be saved', description: error.message, variant: 'destructive' });
      return;
    }
    toast({ title: editingPaymentId ? 'Vendor payment updated' : 'Vendor payment recorded' });
    setLedgerVendorId(form.vendor_id);
    setForm(emptyPayment());
    setEditingPaymentId(null);
    void refresh();
  };

  const editPayment = (payment: VendorPayment) => {
    const invKey = (payment.invoice_number && payment.invoice_date) 
      ? invoiceKey(payment.vendor_id, payment.invoice_date, payment.invoice_number) 
      : 'unallocated';
    
    setForm({
      vendor_id: payment.vendor_id,
      payment_date: (payment.payment_date || '').slice(0, 10),
      invoice_key: invKey,
      amount: String(asNumber(payment.amount)),
      payment_method: payment.payment_method || 'Bank Transfer',
      reference_number: payment.reference_number || '',
      notes: payment.notes || ''
    });
    setEditingPaymentId(payment.id);
    setActiveTab('payments'); // Auto-switch tab to entry form
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const cancelEditPayment = () => {
    setForm(emptyPayment());
    setEditingPaymentId(null);
  };

  const deletePayment = async (payment: VendorPayment) => {
    if (!window.confirm(`Delete payment of ${formatCurrency(asNumber(payment.amount))}?`)) return;
    const { error } = await supabase.from('vendor_payments').delete().eq('id', payment.id);
    if (error) {
      toast({ title: 'Payment could not be deleted', description: error.message, variant: 'destructive' });
      return;
    }
    toast({ title: 'Payment deleted and ledger updated' });
    if (editingPaymentId === payment.id) cancelEditPayment();
    void refresh();
  };

  const saveDebitNote = async (event: FormEvent) => {
    event.preventDefault();
    if (!currentCompanyId || !debitForm.vendor_id || !debitForm.debit_note_number.trim() || asNumber(debitForm.amount) <= 0) return;
    const linkedInvoice = debitForm.invoice_key === 'none' ? undefined : invoices.find((invoice) => invoice.key === debitForm.invoice_key);
    setSaving(true);
    const values = {
      company_id: currentCompanyId, vendor_id: debitForm.vendor_id, debit_note_date: debitForm.debit_note_date,
      debit_note_number: debitForm.debit_note_number.trim(), invoice_number: linkedInvoice?.invoice_number || null, invoice_date: linkedInvoice?.invoice_date || null,
      amount: asNumber(debitForm.amount), reason: debitForm.reason.trim() || null, status: editingDebitNoteId ? debitNotes.find((note) => note.id === editingDebitNoteId)?.status || 'pending' : 'pending', created_by: session?.email || null,
    };
    const { error } = editingDebitNoteId
      ? await supabase.from('vendor_debit_notes').update(values).eq('id', editingDebitNoteId)
      : await supabase.from('vendor_debit_notes').insert(values);
    setSaving(false);
    if (error) { toast({ title: 'Failed to save', description: error.message, variant: 'destructive' }); return; }
    toast({ title: editingDebitNoteId ? 'Debit note updated' : 'Debit note recorded' });
    setDebitForm(emptyDebitNote());
    setEditingDebitNoteId(null);
    void refresh();
  };

  const editDebitNote = (note: VendorDebitNote) => {
    const invoice = note.invoice_number && note.invoice_date ? invoiceKey(note.vendor_id, note.invoice_date, note.invoice_number) : 'none';
    setDebitForm({ vendor_id: note.vendor_id, debit_note_date: note.debit_note_date.slice(0, 10), debit_note_number: note.debit_note_number, invoice_key: invoice, amount: String(asNumber(note.amount)), reason: note.reason || '' });
    setEditingDebitNoteId(note.id);
    setActiveTab('debit-notes');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const deleteDebitNote = async (note: VendorDebitNote) => {
    if (!window.confirm(`Delete debit note ${note.debit_note_number}? Linked credit notes will be kept as standalone notes.`)) return;
    const { error } = await supabase.from('vendor_debit_notes').delete().eq('id', note.id);
    if (error) { toast({ title: 'Debit note could not be deleted', description: error.message, variant: 'destructive' }); return; }
    if (editingDebitNoteId === note.id) { setEditingDebitNoteId(null); setDebitForm(emptyDebitNote()); }
    toast({ title: 'Debit note deleted' });
    void refresh();
  };

  const syncDebitNoteStatus = async (debitNoteId: string | null) => {
    if (!debitNoteId) return;
    const { data } = await supabase.from('vendor_credit_notes').select('*').eq('debit_note_id', debitNoteId);
    const linkedNotes = (data || []) as VendorCreditNote[];
    const status = linkedNotes.some((note) => Boolean(note.refund_received)) ? 'refunded' : linkedNotes.length ? 'credit_note_received' : 'pending';
    await supabase.from('vendor_debit_notes').update({ status }).eq('id', debitNoteId);
  };

  const saveCreditNote = async (event: FormEvent) => {
    event.preventDefault();
    if (!currentCompanyId || !creditForm.vendor_id || !creditForm.credit_note_number.trim() || asNumber(creditForm.amount) <= 0) return;
    const linkedInvoice = creditForm.invoice_key === 'none' ? undefined : invoices.find((invoice) => invoice.key === creditForm.invoice_key);
    const refundDate = creditForm.refund_received ? creditForm.refund_date : null;
    setSaving(true);
    const previousDebitNoteId = editingCreditNoteId ? creditNotes.find((note) => note.id === editingCreditNoteId)?.debit_note_id || null : null;
    const values = {
      company_id: currentCompanyId, vendor_id: creditForm.vendor_id, debit_note_id: creditForm.debit_note_id === 'none' ? null : creditForm.debit_note_id,
      credit_note_date: creditForm.credit_note_date, credit_note_number: creditForm.credit_note_number.trim(),
      invoice_number: linkedInvoice?.invoice_number || null, invoice_date: linkedInvoice?.invoice_date || null,
      amount: asNumber(creditForm.amount), refund_received: creditForm.refund_received, refund_date: refundDate, notes: creditForm.notes.trim() || null, created_by: session?.email || null,
    };
    const { error } = editingCreditNoteId
      ? await supabase.from('vendor_credit_notes').update(values).eq('id', editingCreditNoteId)
      : await supabase.from('vendor_credit_notes').insert(values);
    if (!error) {
      await Promise.all([syncDebitNoteStatus(previousDebitNoteId), syncDebitNoteStatus(values.debit_note_id)]);
    }
    setSaving(false);
    if (error) { toast({ title: 'Failed to save', description: error.message, variant: 'destructive' }); return; }
    toast({ title: editingCreditNoteId ? 'Credit note updated' : 'Credit note recorded' });
    setCreditForm(emptyCreditNote());
    setEditingCreditNoteId(null);
    void refresh();
  };

  const editCreditNote = (note: VendorCreditNote) => {
    const invoice = note.invoice_number && note.invoice_date ? invoiceKey(note.vendor_id, note.invoice_date, note.invoice_number) : 'none';
    setCreditForm({ vendor_id: note.vendor_id, debit_note_id: note.debit_note_id || 'none', credit_note_date: note.credit_note_date.slice(0, 10), credit_note_number: note.credit_note_number, invoice_key: invoice, amount: String(asNumber(note.amount)), refund_received: Boolean(note.refund_received), refund_date: note.refund_date?.slice(0, 10) || today(), notes: note.notes || '' });
    setEditingCreditNoteId(note.id);
    setActiveTab('credit-notes');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const deleteCreditNote = async (note: VendorCreditNote) => {
    if (!window.confirm(`Delete credit note ${note.credit_note_number}?`)) return;
    const { error } = await supabase.from('vendor_credit_notes').delete().eq('id', note.id);
    if (error) { toast({ title: 'Credit note could not be deleted', description: error.message, variant: 'destructive' }); return; }
    await syncDebitNoteStatus(note.debit_note_id);
    if (editingCreditNoteId === note.id) { setEditingCreditNoteId(null); setCreditForm(emptyCreditNote()); }
    toast({ title: 'Credit note deleted' });
    void refresh();
  };

  const selectOpeningVendor = (vendorId: string) => {
    const existing = openingBalances.find((openingBalance) => openingBalance.vendor_id === vendorId);
    setOpeningForm(existing ? {
      vendor_id: vendorId, opening_date: existing.opening_date.slice(0, 10), amount: String(asNumber(existing.amount)),
      balance_type: existing.balance_type, notes: existing.notes || '',
    } : { ...emptyOpeningBalance(), vendor_id: vendorId });
  };

  const saveOpeningBalance = async (event: FormEvent) => {
    event.preventDefault();
    if (!currentCompanyId || !openingForm.vendor_id || asNumber(openingForm.amount) < 0) return;
    const existing = openingBalances.find((openingBalance) => openingBalance.vendor_id === openingForm.vendor_id);
    const values = {
      company_id: currentCompanyId, vendor_id: openingForm.vendor_id, opening_date: openingForm.opening_date, amount: asNumber(openingForm.amount),
      balance_type: openingForm.balance_type, notes: openingForm.notes.trim() || null, created_by: session?.email || null, updated_at: new Date().toISOString(),
    };
    setSaving(true);
    const { error } = existing ? await supabase.from('vendor_opening_balances').update(values).eq('id', existing.id) : await supabase.from('vendor_opening_balances').insert(values);
    setSaving(false);
    if (error) { toast({ title: 'Failed to save', description: error.message, variant: 'destructive' }); return; }
    toast({ title: 'Opening balance saved' });
    setOpeningForm(emptyOpeningBalance());
    void refresh();
  };

  // Ledger Generation...
  const ledgerRows = useMemo(() => {
    if (!ledgerVendorId) return [];
    const rows = [
      ...openingBalances.filter((openingBalance) => openingBalance.vendor_id === ledgerVendorId).map((openingBalance) => ({
        id: `opening-${openingBalance.id}`, date: openingBalance.opening_date.slice(0, 10), kind: 'Opening balance', reference: openingBalance.balance_type === 'advance' ? 'Vendor advance' : 'Opening payable', debit: openingBalance.balance_type === 'payable' ? asNumber(openingBalance.amount) : 0, credit: openingBalance.balance_type === 'advance' ? asNumber(openingBalance.amount) : 0, note: openingBalance.notes || 'Opening balance', createdAt: openingBalance.created_at, priority: 0,
      })),
      ...invoices.filter((invoice) => invoice.vendor_id === ledgerVendorId).map((invoice) => ({
        id: `invoice-${invoice.key}`, date: invoice.invoice_date, kind: 'Purchase invoice', reference: invoice.invoice_number, debit: invoice.amount, credit: 0, note: 'Purchase recorded', createdAt: '', priority: 1,
      })),
      ...debitNotes.filter((note) => note.vendor_id === ledgerVendorId).map((note) => ({
        id: `debit-note-${note.id}`, date: note.debit_note_date.slice(0, 10), kind: 'Debit note (purchase return)', reference: note.debit_note_number, debit: 0, credit: asNumber(note.amount), note: `${note.invoice_number ? `Against invoice ${note.invoice_number} · ` : ''}${note.reason || 'Debit Note'} · ${note.status.replace(/_/g, ' ')}`, createdAt: note.created_at, priority: 2,
      })),
      ...creditNotes.filter((note) => note.vendor_id === ledgerVendorId && !note.debit_note_id).map((note) => ({
        id: `credit-note-${note.id}`, date: note.credit_note_date.slice(0, 10), kind: 'Supplier credit note', reference: note.credit_note_number, debit: 0, credit: asNumber(note.amount), note: `${note.invoice_number ? `Against invoice ${note.invoice_number} · ` : ''}${note.notes || 'Credit Note'}`, createdAt: note.created_at, priority: 3,
      })),
      ...creditNotes.filter((note) => note.vendor_id === ledgerVendorId && Boolean(note.refund_received)).map((note) => ({
        id: `refund-${note.id}`, date: (note.refund_date || note.credit_note_date).slice(0, 10), kind: 'Vendor refund received', reference: note.credit_note_number, debit: asNumber(note.amount), credit: 0, note: note.debit_note_id ? 'Refund received against linked debit note' : 'Refund received from supplier', createdAt: note.created_at, priority: 4,
      })),
      ...payments.filter((payment) => payment.vendor_id === ledgerVendorId).map((payment) => ({
        id: `payment-${payment.id}`, date: payment.payment_date.slice(0, 10), kind: 'Payment', reference: payment.reference_number || payment.payment_method, debit: 0, credit: asNumber(payment.amount), note: payment.invoice_number ? `Against invoice ${payment.invoice_number}${payment.notes ? ` · ${payment.notes}` : ''}` : payment.notes || 'Payment', createdAt: payment.created_at, priority: 5,
      })),
    ];
    return rows.sort((a, b) => a.date.localeCompare(b.date) || a.priority - b.priority || a.createdAt.localeCompare(b.createdAt));
  }, [ledgerVendorId, invoices, payments, openingBalances, debitNotes, creditNotes]);

  // Exports...
  const exportLedgerExcel = () => {
    if (!selectedLedgerVendor || ledgerRows.length === 0) {
      toast({ title: 'Select a vendor with ledger activity first', variant: 'destructive' });
      return;
    }
    let balance = 0;
    const rows = ledgerRows.map((row) => {
      balance += row.debit - row.credit;
      return [row.date, row.kind, row.reference, row.note, row.debit || '', row.credit || '', balance];
    });
    const worksheet = XLSX.utils.aoa_to_sheet([
      [`Ledger - ${selectedLedgerVendor.name}`],
      ['Date', 'Type', 'Reference', 'Details', 'Debit (₹)', 'Credit (₹)', 'Payable Balance (₹)'],
      ...rows,
      ['', '', '', 'Closing payable balance', '', '', balance],
    ]);
    worksheet['!cols'] = [{ wch: 14 }, { wch: 18 }, { wch: 24 }, { wch: 42 }, { wch: 16 }, { wch: 16 }, { wch: 23 }];
    worksheet['!merges'] = [XLSX.utils.decode_range('A1:G1')];
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Vendor Ledger');
    const safeVendorName = selectedLedgerVendor.name.replace(/[^a-z0-9]+/gi, '-').replace(/(^-|-$)/g, '') || 'vendor';
    XLSX.writeFile(workbook, `vendor-ledger-${safeVendorName}-${today()}.xlsx`);
  };

const exportLedgerPdf = () => {
    if (!selectedLedgerVendor || ledgerRows.length === 0) {
      toast({ title: 'Select a vendor with ledger activity first', variant: 'destructive' });
      return;
    }
    const escapeHtml = (value: unknown) => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
    let balance = 0;
    let totalDebit = 0;
    let totalCredit = 0;
    const rows = ledgerRows.map((row) => {
      balance += row.debit - row.credit;
      totalDebit += row.debit;
      totalCredit += row.credit;
      return `<tr>
      <td>${escapeHtml(formatDate(row.date))}</td>
      <td>${escapeHtml(row.kind)}</td>
      <td>${escapeHtml(row.reference)}</td>
      <td>${escapeHtml(row.note)}</td>
      <td class="amount">${row.debit ? escapeHtml(formatCurrency(row.debit)) : '-'}</td>
      <td class="amount">${row.credit ? escapeHtml(formatCurrency(row.credit)) : '-'}</td>
      <td class="amount">${escapeHtml(formatCurrency(balance))}</td>
    </tr>`;
}).join('');
    const reportWindow = window.open('', '_blank');
    if (!reportWindow) {
      toast({ title: 'PDF window was blocked', description: 'Allow pop-ups for this app and try again.', variant: 'destructive' });
      return;
    }
    reportWindow.opener = null;
    
    // TFOOT hata diya gaya hai aur last row me class='grand-total-row' lagayi hai
    reportWindow.document.write(`
<!doctype html>
<html>
<head>
    <title>Ledger - ${escapeHtml(selectedLedgerVendor.name)}</title>
    <style>
        body{ font-family:Arial,sans-serif; color:#111827; margin:24px; }
        h1{ font-size:20px; margin:0 0 4px; }
        .meta{ color:#4b5563; font-size:12px; margin-bottom:18px; }
        .summary{ margin:0 0 16px; font-weight:700; }
        table{ width:100%; border-collapse:collapse; font-size:10px; }
        th{ background:#f3f4f6; text-align:left; }
        th,td{ border:1px solid #d1d5db; padding:7px; vertical-align:top; }
        .amount{ text-align:right; white-space:nowrap; }
        
        /* Nayi CSS class sirf last row ke liye taaki repeat na ho */
        .grand-total-row td { 
            font-weight:bold; 
            background:#f3f4f6; 
            border-top: 2px solid #9ca3af;
        }
        
        @media print{ body{ margin:12mm; } .no-print{ display:none; } }
    </style>
</head>
<body>
<h1>${escapeHtml(selectedLedgerVendor.name)}</h1>
<div class="meta">Generated: ${escapeHtml(today())}</div>
<p class="summary">Closing payable balance: ${escapeHtml(formatCurrency(balance))}</p>
<table>
    <thead>
        <tr>
            <th>Date</th>
            <th>Type</th>
            <th>Reference</th>
            <th>Details</th>
            <th class="amount">Debit</th>
            <th class="amount">Credit</th>
            <th class="amount">Payable Balance</th>
        </tr>
    </thead>
    <tbody>
        ${rows}
        <!-- Grand Total row ko tbody ke andar rakha hai -->
        <tr class="grand-total-row">
            <td colspan="4" style="text-align:right;">Grand Total</td>
            <td class="amount">${escapeHtml(formatCurrency(totalDebit))}</td>
            <td class="amount">${escapeHtml(formatCurrency(totalCredit))}</td>
            <td class="amount">${escapeHtml(formatCurrency(balance))}</td>
        </tr>
    </tbody>
</table>
<script>window.onload = () => window.print();</script>
</body>
</html>
`);
    reportWindow.document.close();
};

  let runningBalance = 0;

  return (
    <div className="bg-background/50 min-h-full text-sm pb-4">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-4 pb-4 border-b">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-foreground">Financials & Payments</h1>
          <p className="text-xs text-muted-foreground mt-1">Manage vendor payments, debit/credit notes, and view supplier ledgers.</p>
        </div>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
        {/* Enterprise styled Tabs */}
        <TabsList className="bg-transparent border-b w-full justify-start rounded-none p-0 h-auto gap-4 overflow-x-auto">
          <TabsTrigger value="payments" className="rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent px-2 py-3 shadow-none font-medium">
            <WalletCards className="mr-2 h-4 w-4" />Payments
          </TabsTrigger>
          {/* Naya Payment Report Tab Trigger */}
          <TabsTrigger value="payment-report" className="rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent px-2 py-3 shadow-none font-medium">
            <List className="mr-2 h-4 w-4" />Payment Report
          </TabsTrigger>
          <TabsTrigger value="debit-notes" className="rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent px-2 py-3 shadow-none font-medium">
            <FileMinus2 className="mr-2 h-4 w-4" />Debit Notes
          </TabsTrigger>
          <TabsTrigger value="credit-notes" className="rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent px-2 py-3 shadow-none font-medium">
            <FileCheck2 className="mr-2 h-4 w-4" />Credit Notes
          </TabsTrigger>
          <TabsTrigger value="opening-balance" className="rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent px-2 py-3 shadow-none font-medium">
            <Landmark className="mr-2 h-4 w-4" />Open. Balances
          </TabsTrigger>
          <TabsTrigger value="ledger" className="rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent px-2 py-3 shadow-none font-medium">
            <BookOpenText className="mr-2 h-4 w-4" />Vendor Ledger
          </TabsTrigger>
        </TabsList>

        {/* PAYMENTS TAB (Now only has Form and Balances) */}
        <TabsContent value="payments" className="space-y-4 mt-2">
          <div className="grid gap-4 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
            
            {/* Payment Form Card */}
            <div>
              <form onSubmit={savePayment}>
                {/* Action Bar */}
                <div className="flex items-center justify-between bg-card px-4 py-2 border rounded-md shadow-sm mb-4">
                  <div className="flex items-center gap-2">
                    {editingPaymentId ? (
                      <span className="inline-flex items-center rounded-md bg-amber-50 dark:bg-amber-950/50 px-2 py-1 text-xs font-medium text-amber-700 dark:text-amber-300 ring-1 ring-inset ring-amber-600/20">
                        Editing Payment
                      </span>
                    ) : (
                      <span className="font-semibold text-foreground text-sm">Post Outgoing Payment</span>
                    )}
                  </div>
                  <div className="flex gap-2">
                    {editingPaymentId && (
                      <Button type="button" variant="ghost" size="sm" className="h-8 text-xs text-destructive" onClick={cancelEditPayment}>
                        <X className="mr-1.5 h-3.5 w-3.5" /> Cancel Edit
                      </Button>
                    )}
                    <Button type="submit" size="sm" className="h-8 text-xs bg-blue-700 dark:text-white hover:bg-blue-800" disabled={saving}>
                      <Save className="mr-1.5 h-3.5 w-3.5" /> {saving ? 'Posting…' : 'Post Payment'}
                    </Button>
                  </div>
                </div>

                <div className="bg-card border rounded-md shadow-sm">
                  <div className="bg-muted/50 px-4 py-2 border-b">
                    <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Payment Details</h3>
                  </div>
                  <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4">
                    <ERPField label="Vendor Account">
                      <Select value={form.vendor_id} onValueChange={selectPaymentVendor}>
                        <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Select vendor" /></SelectTrigger>
                        <SelectContent className="text-xs">{vendors.map((vendor) => <SelectItem value={vendor.id} key={vendor.id}>{vendor.name}</SelectItem>)}</SelectContent>
                      </Select>
                    </ERPField>
                    
                    <ERPField label="Allocation / Target Invoice">
                      <Select value={form.invoice_key} onValueChange={(value) => setField('invoice_key', value)} disabled={!form.vendor_id}>
                        <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Payment" /></SelectTrigger>
                        <SelectContent className="text-xs">
                          <SelectItem value="Payment">Payment</SelectItem>
                          {selectedVendorInvoices.map((invoice) => {
                            const outstanding = invoice.amount - paidAgainstInvoice(invoice);
                            return <SelectItem key={invoice.key} value={invoice.key}>{invoice.invoice_number} · Due: {formatCurrency(outstanding)}</SelectItem>;
                          })}
                        </SelectContent>
                      </Select>
                    </ERPField>
                    
                    <ERPField label="Posting Date"><Input className="h-8 text-xs" type="date" required value={form.payment_date} onChange={(e) => setField('payment_date', e.target.value)} /></ERPField>
                    <ERPField label="Amount Paid (₹)"><Input className="h-8 text-xs text-left font-medium text-foreground" type="number" min="0.01" step="0.01" required value={form.amount} onChange={(e) => setField('amount', e.target.value)} /></ERPField>
                    
                    <ERPField label="Payment Method">
                      <Select value={form.payment_method} onValueChange={(value) => setField('payment_method', value)}>
                        <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                        <SelectContent className="text-xs">
                          <SelectItem value="Bank Transfer">Bank Transfer (NEFT/RTGS)</SelectItem>
                          <SelectItem value="UPI">UPI</SelectItem>
                          <SelectItem value="Cheque">Cheque</SelectItem>
                          <SelectItem value="Cash">Cash</SelectItem>
                        </SelectContent>
                      </Select>
                    </ERPField>
                    <ERPField label="Reference / UTR / Chq No"><Input className="h-8 text-xs font-mono" value={form.reference_number} onChange={(e) => setField('reference_number', e.target.value)} placeholder="Optional" /></ERPField>
                    
                    <div className="sm:col-span-2">
                      <ERPField label="Document Text / Notes"><Input className="h-8 text-xs" value={form.notes} onChange={(e) => setField('notes', e.target.value)} placeholder="Optional note for ledger" /></ERPField>
                    </div>
                  </div>
                  {form.vendor_id && (
                    <div className="px-4 py-3 bg-background border-t flex justify-between items-center text-xs text-muted-foreground">
                      <span>Total Payable to Vendor:</span>
                      <span className="font-semibold text-sm text-foreground">{formatCurrency(selectedVendorBalance)}</span>
                    </div>
                  )}
                </div>
              </form>
            </div>

            {/* Balances Card */}
            <div>
              <MasterCard title="Account Balances Overview" icon={<Building2 className="h-4 w-4 text-muted-foreground" />}>
                <table className="w-full text-xs">
                  <thead className="bg-muted border-b text-muted-foreground uppercase tracking-wider text-[10px]">
                    <tr><th className="px-4 py-2 text-left font-semibold">Vendor</th><th className="px-4 py-2 text-right font-semibold">Net Payable</th></tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {loading ? <tr><td colSpan={2} className="p-6 text-center text-muted-foreground">Loading...</td></tr> : vendorBalances.length === 0 ? <tr><td colSpan={2} className="p-6 text-center text-muted-foreground">No data.</td></tr> :
                    vendorBalances.filter(v => v.balance > 0 || v.vendor.id === form.vendor_id).map(({ vendor, balance }) => (
                      <tr className={vendor.id === form.vendor_id ? "bg-blue-50/50 dark:bg-blue-950/50" : "hover:bg-background"} key={vendor.id}>
                        <td className="px-4 py-2 font-medium text-foreground">{vendor.name}</td>
                        <td className="px-4 py-2 text-right font-mono font-semibold text-foreground">{formatCurrency(balance)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </MasterCard>
            </div>
          </div>
        </TabsContent>

        {/* NAYA TAB: PAYMENT REPORT (Table shifted here) */}
        <TabsContent value="payment-report" className="space-y-4 mt-2">
          <MasterCard title="Payment Document Register" icon={<Banknote className="h-4 w-4 text-muted-foreground" />}>
            <table className="w-full min-w-[900px] text-xs">
              <thead className="bg-muted border-b text-muted-foreground uppercase tracking-wider text-[10px]">
                <tr>
                  <th className="px-4 py-2 text-left font-semibold">Date</th>
                  <th className="px-4 py-2 text-left font-semibold">Vendor</th>
                  <th className="px-4 py-2 text-left font-semibold">Allocation</th>
                  <th className="px-4 py-2 text-left font-semibold">Method & Ref</th>
                  <th className="px-4 py-2 text-left font-semibold">Text/Notes</th>
                  <th className="px-4 py-2 text-right font-semibold">Amount (₹)</th>
                  <th className="px-4 py-2 w-20 text-center">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {loading ? <tr><td colSpan={7} className="p-8 text-center text-muted-foreground">Loading payments…</td></tr> : payments.length === 0 ? <tr><td colSpan={7} className="p-8 text-center text-muted-foreground">No payment documents found.</td></tr> :
                payments.map((payment) => (
                  <tr className={`transition-colors ${editingPaymentId === payment.id ? 'bg-amber-50/50 dark:bg-amber-950/50' : 'hover:bg-background'}`} key={payment.id}>
                    <td className="px-4 py-2.5 text-muted-foreground whitespace-nowrap">{formatDate(payment.payment_date)}</td>
                    <td className="px-4 py-2.5 font-medium text-foreground">{vendors.find((v) => v.id === payment.vendor_id)?.name || '—'}</td>
                    <td className="px-4 py-2.5 font-mono text-muted-foreground">{payment.invoice_number || 'Payment'}</td>
                    <td className="px-4 py-2.5 text-muted-foreground">{payment.payment_method}{payment.reference_number ? ` · ${payment.reference_number}` : ''}</td>
                    <td className="px-4 py-2.5 text-muted-foreground max-w-[200px] truncate">{payment.notes || '—'}</td>
                    <td className="px-4 py-2.5 text-right font-mono font-semibold text-foreground">{formatCurrency(asNumber(payment.amount))}</td>
                    <td className="px-4 py-2.5 text-center">
                      <div className="flex justify-center gap-2">
                        <button type="button" className="text-blue-600 dark:text-blue-300 hover:text-blue-800 dark:hover:text-blue-300" onClick={() => editPayment(payment)} title="Edit"><Pencil className="h-3.5 w-3.5" /></button>
                        <button type="button" className="text-red-500 hover:text-red-700 dark:hover:text-red-300" onClick={() => deletePayment(payment)} title="Delete"><Trash2 className="h-3.5 w-3.5" /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </MasterCard>
        </TabsContent>

        {/* --- OTHER TABS MAINTAIN SAME ERP LOOK --- */}
        {/* DEBIT NOTES TAB */}
        <TabsContent value="debit-notes" className="space-y-4 mt-2">
          <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <div className="bg-card border rounded-md shadow-sm">
              <div className="flex items-center justify-between bg-muted/50 px-4 py-2 border-b">
                <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{editingDebitNoteId ? 'Edit Debit Note' : 'Post Debit Note (Return)'}</h3>
                <div className="flex gap-2">{editingDebitNoteId && <Button type="button" variant="ghost" size="sm" className="h-7 text-xs" onClick={() => { setEditingDebitNoteId(null); setDebitForm(emptyDebitNote()); }}>Cancel</Button>}<Button type="button" size="sm" className="h-7 text-xs bg-slate-800 dark:text-white" onClick={saveDebitNote} disabled={saving}>{editingDebitNoteId ? 'Update Document' : 'Save Document'}</Button></div>
              </div>
              <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4">
                <ERPField label="Vendor Account"><Select value={debitForm.vendor_id} onValueChange={(vendorId) => setDebitForm((current) => ({ ...current, vendor_id: vendorId, invoice_key: 'none' }))}><SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Select vendor" /></SelectTrigger><SelectContent className="text-xs">{vendors.map((vendor) => <SelectItem value={vendor.id} key={vendor.id}>{vendor.name}</SelectItem>)}</SelectContent></Select></ERPField>
                <ERPField label="Against Invoice"><Select value={debitForm.invoice_key} onValueChange={(invoice_key) => setDebitForm((current) => ({ ...current, invoice_key }))} disabled={!debitForm.vendor_id}><SelectTrigger className="h-8 text-xs"><SelectValue placeholder="None" /></SelectTrigger><SelectContent className="text-xs"><SelectItem value="none">Not linked</SelectItem>{selectedDebitVendorInvoices.map((invoice) => <SelectItem key={invoice.key} value={invoice.key}>{invoice.invoice_number} · {formatCurrency(invoice.amount)}</SelectItem>)}</SelectContent></Select></ERPField>
                <ERPField label="Document Date"><Input className="h-8 text-xs" type="date" required value={debitForm.debit_note_date} onChange={(event) => setDebitForm((current) => ({ ...current, debit_note_date: event.target.value }))} /></ERPField>
                <ERPField label="Debit Note No."><Input className="h-8 text-xs font-mono" required value={debitForm.debit_note_number} onChange={(event) => setDebitForm((current) => ({ ...current, debit_note_number: event.target.value }))} placeholder="DN-..." /></ERPField>
                <ERPField label="Amount (₹)"><Input className="h-8 text-xs text-right font-mono" type="number" min="0.01" step="0.01" required value={debitForm.amount} onChange={(event) => setDebitForm((current) => ({ ...current, amount: event.target.value }))} /></ERPField>
                <ERPField label="Reason Code / Text"><Input className="h-8 text-xs" value={debitForm.reason} onChange={(event) => setDebitForm((current) => ({ ...current, reason: event.target.value }))} placeholder="Reason for return" /></ERPField>
              </div>
            </div>

            <MasterCard title="Debit Note Register">
              <table className="w-full text-xs">
                <thead className="bg-muted border-b text-muted-foreground uppercase tracking-wider text-[10px]">
                  <tr><th className="px-4 py-2 text-left">Date</th><th className="px-4 py-2 text-left">Doc No</th><th className="px-4 py-2 text-left">Vendor</th><th className="px-4 py-2 text-left">Status</th><th className="px-4 py-2 text-right">Amount</th><th className="px-4 py-2 text-right">Action</th></tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {debitNotes.map((note) => (
                    <tr className="hover:bg-background transition-colors" key={note.id}>
                      <td className="px-4 py-2 text-muted-foreground">{formatDate(note.debit_note_date)}</td>
                      <td className="px-4 py-2 font-mono text-foreground">{note.debit_note_number}</td>
                      <td className="px-4 py-2 font-medium">{vendors.find((vendor) => vendor.id === note.vendor_id)?.name || '—'}</td>
                      <td className="px-4 py-2 capitalize text-muted-foreground">{note.status.replace(/_/g, ' ')}</td>
                      <td className="px-4 py-2 text-right font-mono font-semibold">{formatCurrency(asNumber(note.amount))}</td>
                      <td className="px-4 py-2"><div className="flex justify-end gap-2"><button type="button" className="text-blue-600 dark:text-blue-300 hover:text-blue-800 dark:hover:text-blue-300" onClick={() => editDebitNote(note)} title="Edit"><Pencil className="h-3.5 w-3.5" /></button><button type="button" className="text-red-500 hover:text-red-700 dark:hover:text-red-300" onClick={() => deleteDebitNote(note)} title="Delete"><Trash2 className="h-3.5 w-3.5" /></button></div></td>
                    </tr>
                  ))}
                  {debitNotes.length === 0 && <tr><td colSpan={6} className="p-6 text-center text-muted-foreground">No debit notes found.</td></tr>}
                </tbody>
              </table>
            </MasterCard>
          </div>
        </TabsContent>

        {/* CREDIT NOTES TAB */}
        <TabsContent value="credit-notes" className="space-y-4 mt-2">
          {/* Similar condensed styling applied to credit notes */}
          <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <div className="bg-card border rounded-md shadow-sm">
              <div className="flex items-center justify-between bg-muted/50 px-4 py-2 border-b">
                <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{editingCreditNoteId ? 'Edit Supplier Credit Note' : 'Post Supplier Credit Note'}</h3>
                <div className="flex gap-2">{editingCreditNoteId && <Button type="button" variant="ghost" size="sm" className="h-7 text-xs" onClick={() => { setEditingCreditNoteId(null); setCreditForm(emptyCreditNote()); }}>Cancel</Button>}<Button type="button" size="sm" className="h-7 text-xs bg-slate-800 dark:text-white" onClick={saveCreditNote} disabled={saving}>{editingCreditNoteId ? 'Update Document' : 'Save Document'}</Button></div>
              </div>
              <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4">
                <ERPField label="Vendor Account"><Select value={creditForm.vendor_id} onValueChange={(vendorId) => setCreditForm((current) => ({ ...current, vendor_id: vendorId, debit_note_id: 'none', invoice_key: 'none' }))}><SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Select vendor" /></SelectTrigger><SelectContent className="text-xs">{vendors.map((vendor) => <SelectItem value={vendor.id} key={vendor.id}>{vendor.name}</SelectItem>)}</SelectContent></Select></ERPField>
                <ERPField label="Clear Debit Note"><Select value={creditForm.debit_note_id} onValueChange={(debit_note_id) => { const linked = debitNotes.find((note) => note.id === debit_note_id); setCreditForm((current) => ({ ...current, debit_note_id, amount: linked ? String(asNumber(linked.amount)) : current.amount })); }} disabled={!creditForm.vendor_id}><SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Link debit note" /></SelectTrigger><SelectContent className="text-xs"><SelectItem value="none">Standalone CN</SelectItem>{selectedCreditVendorDebitNotes.map((note) => <SelectItem key={note.id} value={note.id}>{note.debit_note_number} · {formatCurrency(asNumber(note.amount))}</SelectItem>)}</SelectContent></Select></ERPField>
                <ERPField label="Document Date"><Input className="h-8 text-xs" type="date" required value={creditForm.credit_note_date} onChange={(event) => setCreditForm((current) => ({ ...current, credit_note_date: event.target.value }))} /></ERPField>
                <ERPField label="Credit Note No."><Input className="h-8 text-xs font-mono" required value={creditForm.credit_note_number} onChange={(event) => setCreditForm((current) => ({ ...current, credit_note_number: event.target.value }))} placeholder="CN-..." /></ERPField>
                <ERPField label="Amount (₹)"><Input className="h-8 text-xs text-right font-mono" type="number" min="0.01" step="0.01" required value={creditForm.amount} onChange={(event) => setCreditForm((current) => ({ ...current, amount: event.target.value }))} /></ERPField>
                <div className="sm:col-span-2 flex items-center pt-2">
                  <label className="flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer">
                    <input type="checkbox" className="h-4 w-4 rounded border-input" checked={creditForm.refund_received} onChange={(event) => setCreditForm((current) => ({ ...current, refund_received: event.target.checked }))} />
                    Payment Refund Received in Bank/Cash
                  </label>
                </div>
                {creditForm.refund_received && <ERPField label="Refund Date"><Input className="h-8 text-xs" type="date" required value={creditForm.refund_date} onChange={(event) => setCreditForm((current) => ({ ...current, refund_date: event.target.value }))} /></ERPField>}
                <div className="sm:col-span-2"><ERPField label="Notes"><Input className="h-8 text-xs" value={creditForm.notes} onChange={(event) => setCreditForm((current) => ({ ...current, notes: event.target.value }))} placeholder="Optional remarks" /></ERPField></div>
              </div>
            </div>
            
            <MasterCard title="Credit Note Register">
               <table className="w-full text-xs">
                <thead className="bg-muted border-b text-muted-foreground uppercase tracking-wider text-[10px]">
                  <tr><th className="px-4 py-2 text-left">Date</th><th className="px-4 py-2 text-left">Doc No</th><th className="px-4 py-2 text-left">Vendor</th><th className="px-4 py-2 text-left">Linked DN</th><th className="px-4 py-2 text-right">Amount</th><th className="px-4 py-2 text-right">Action</th></tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {creditNotes.map((note) => (
                    <tr className="hover:bg-background transition-colors" key={note.id}>
                      <td className="px-4 py-2 text-muted-foreground">{formatDate(note.credit_note_date)}</td>
                      <td className="px-4 py-2 font-mono text-foreground">{note.credit_note_number}</td>
                      <td className="px-4 py-2 font-medium">{vendors.find((vendor) => vendor.id === note.vendor_id)?.name || '—'}</td>
                      <td className="px-4 py-2 font-mono text-muted-foreground">{debitNotes.find((dn) => dn.id === note.debit_note_id)?.debit_note_number || '—'}</td>
                      <td className="px-4 py-2 text-right font-mono font-semibold">{formatCurrency(asNumber(note.amount))}</td>
                      <td className="px-4 py-2"><div className="flex justify-end gap-2"><button type="button" className="text-blue-600 dark:text-blue-300 hover:text-blue-800 dark:hover:text-blue-300" onClick={() => editCreditNote(note)} title="Edit"><Pencil className="h-3.5 w-3.5" /></button><button type="button" className="text-red-500 hover:text-red-700 dark:hover:text-red-300" onClick={() => deleteCreditNote(note)} title="Delete"><Trash2 className="h-3.5 w-3.5" /></button></div></td>
                    </tr>
                  ))}
                  {creditNotes.length === 0 && <tr><td colSpan={6} className="p-6 text-center text-muted-foreground">No credit notes found.</td></tr>}
                </tbody>
              </table>
            </MasterCard>
          </div>
        </TabsContent>

        {/* OPENING BALANCE TAB */}
        <TabsContent value="opening-balance" className="space-y-4 mt-2">
           <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <div className="bg-card border rounded-md shadow-sm">
              <div className="flex items-center justify-between bg-muted/50 px-4 py-2 border-b">
                <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Maintain Opening Balance</h3>
                <Button type="button" size="sm" className="h-7 text-xs bg-slate-800 dark:text-white" onClick={saveOpeningBalance} disabled={saving}>Save Balance</Button>
              </div>
              <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4">
                <div className="sm:col-span-2">
                  <ERPField label="Vendor Account"><Select value={openingForm.vendor_id} onValueChange={selectOpeningVendor}><SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Select vendor" /></SelectTrigger><SelectContent className="text-xs">{vendors.map((vendor) => <SelectItem value={vendor.id} key={vendor.id}>{vendor.name}</SelectItem>)}</SelectContent></Select></ERPField>
                </div>
                <ERPField label="Balance As On"><Input className="h-8 text-xs" type="date" required value={openingForm.opening_date} onChange={(event) => setOpeningForm((current) => ({ ...current, opening_date: event.target.value }))} /></ERPField>
                <ERPField label="Amount (₹)"><Input className="h-8 text-xs text-right font-mono" type="number" min="0" step="0.01" required value={openingForm.amount} onChange={(event) => setOpeningForm((current) => ({ ...current, amount: event.target.value }))} /></ERPField>
                <ERPField label="Balance Type"><Select value={openingForm.balance_type} onValueChange={(balance_type: 'payable' | 'advance') => setOpeningForm((current) => ({ ...current, balance_type }))}><SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger><SelectContent className="text-xs"><SelectItem value="payable">Payable (Credit)</SelectItem><SelectItem value="advance">Advance Paid (Debit)</SelectItem></SelectContent></Select></ERPField>
              </div>
            </div>
            
            <MasterCard title="Opening Balances List">
              <table className="w-full text-xs">
                <thead className="bg-muted border-b text-muted-foreground uppercase tracking-wider text-[10px]">
                  <tr><th className="px-4 py-2 text-left">Vendor</th><th className="px-4 py-2 text-left">Date</th><th className="px-4 py-2 text-left">Type</th><th className="px-4 py-2 text-right">Amount</th></tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {openingBalances.map((openingBalance) => (
                    <tr className="hover:bg-background transition-colors" key={openingBalance.id}>
                      <td className="px-4 py-2 font-medium">{vendors.find((vendor) => vendor.id === openingBalance.vendor_id)?.name || '—'}</td>
                      <td className="px-4 py-2 text-muted-foreground">{formatDate(openingBalance.opening_date)}</td>
                      <td className="px-4 py-2 text-muted-foreground capitalize">{openingBalance.balance_type}</td>
                      <td className="px-4 py-2 text-right font-mono font-semibold">{formatCurrency(asNumber(openingBalance.amount))}</td>
                    </tr>
                  ))}
                  {openingBalances.length === 0 && <tr><td colSpan={4} className="p-6 text-center text-muted-foreground">No opening balances.</td></tr>}
                </tbody>
              </table>
            </MasterCard>
           </div>
        </TabsContent>

        {/* LEDGER TAB */}
        <TabsContent value="ledger" className="space-y-4 mt-2">
          <div className="bg-card border rounded-md shadow-sm mb-4">
            <div className="flex flex-wrap items-end justify-between gap-4 p-4 bg-background border-b">
              <div className="flex items-end gap-4">
                <ERPField label="Vendor Account">
                  <Select value={ledgerVendorId} onValueChange={setLedgerVendorId}>
                    <SelectTrigger className="h-8 text-xs w-64 bg-card"><SelectValue placeholder="Select vendor" /></SelectTrigger>
                    <SelectContent className="text-xs">{vendors.map((vendor) => <SelectItem key={vendor.id} value={vendor.id}>{vendor.name}</SelectItem>)}</SelectContent>
                  </Select>
                </ERPField>
                {selectedLedgerBalance && (
                  <div className="flex gap-4 pb-1">
                    <div><p className="text-[10px] uppercase text-muted-foreground font-semibold tracking-wide">Purchases</p><p className="font-mono font-medium text-foreground">{formatCurrency(selectedLedgerBalance.purchased)}</p></div>
                    <div><p className="text-[10px] uppercase text-muted-foreground font-semibold tracking-wide">Payments</p><p className="font-mono font-medium text-foreground">{formatCurrency(selectedLedgerBalance.paid)}</p></div>
                    <div><p className="text-[10px] uppercase text-muted-foreground font-semibold tracking-wide">Net Payable</p><p className="font-mono font-bold text-blue-700 dark:text-blue-300">{formatCurrency(selectedLedgerBalance.balance)}</p></div>
                  </div>
                )}
              </div>
              <div className="flex gap-2">
                <Button type="button" variant="outline" size="sm" className="h-8 text-xs" onClick={exportLedgerExcel}><FileSpreadsheet className="mr-1.5 h-3.5 w-3.5" />Excel</Button>
                <Button type="button" variant="outline" size="sm" className="h-8 text-xs" onClick={exportLedgerPdf}><FileText className="mr-1.5 h-3.5 w-3.5" />PDF</Button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[850px] text-xs">
                <thead className="bg-muted border-b text-muted-foreground uppercase tracking-wider text-[10px]">
                  <tr><th className="px-4 py-2 text-left font-semibold">Post Date</th><th className="px-4 py-2 text-left font-semibold">Doc Type</th><th className="px-4 py-2 text-left font-semibold">Reference</th><th className="px-4 py-2 text-left font-semibold">Details / Text</th><th className="px-4 py-2 text-right font-semibold">Debit</th><th className="px-4 py-2 text-right font-semibold">Credit</th><th className="px-4 py-2 text-right font-semibold text-foreground">Net Balance</th></tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {ledgerRows.length === 0 ? (
                    <tr><td colSpan={7} className="p-10 text-center text-muted-foreground">Select a vendor with ledger activity.</td></tr>
                  ) : (
                    ledgerRows.map((row) => { 
                      runningBalance += row.debit - row.credit; 
                      return (
                        <tr className="hover:bg-background transition-colors" key={row.id}>
                          <td className="px-4 py-2.5 text-muted-foreground whitespace-nowrap">{formatDate(row.date)}</td>
                          <td className="px-4 py-2.5 font-medium text-foreground">{row.kind}</td>
                          <td className="px-4 py-2.5 font-mono text-muted-foreground">{row.reference}</td>
                          <td className="px-4 py-2.5 text-muted-foreground truncate max-w-[200px]">{row.note}</td>
                          <td className="px-4 py-2.5 text-right font-mono text-muted-foreground">{row.debit ? formatCurrency(row.debit) : '—'}</td>
                          <td className="px-4 py-2.5 text-right font-mono text-muted-foreground">{row.credit ? formatCurrency(row.credit) : '—'}</td>
                          <td className="px-4 py-2.5 text-right font-mono font-bold text-foreground">{formatCurrency(runningBalance)}</td>
                        </tr>
                      ); 
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}

// Custom Utility Components
function ERPField({ label, children }: { label: string; children: React.ReactNode }) { 
  return <div className="space-y-1"><Label className="text-[11px] text-muted-foreground font-medium uppercase tracking-wider">{label}</Label>{children}</div>;
}

function MasterCard({ title, icon, children }: { title: string; icon?: React.ReactNode; children: React.ReactNode }) { 
  return (
    <div className="bg-card border rounded-md shadow-sm mb-4 h-full flex flex-col">
      <div className="flex flex-wrap items-center justify-between px-4 py-2.5 border-b bg-background/50">
        <div className="flex items-center gap-2">
          {icon}
          <h2 className="font-semibold text-foreground text-sm">{title}</h2>
        </div>
      </div>
      <div className="overflow-x-auto flex-1">
        {children}
      </div>
    </div>
  ); 
}

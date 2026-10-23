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
  const [activeTab, setActiveTab] = useState('ledger');
  
  // Forms & Editing States
  const [ledgerVendorId, setLedgerVendorId] = useState('Select vendor');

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


  const vendorBalances = useMemo(() => vendors.map((vendor) => {
    const purchased = invoices.filter((invoice) => invoice.vendor_id === vendor.id).reduce((sum, invoice) => sum + invoice.amount, 0);
    const paid = payments.filter((payment) => payment.vendor_id === vendor.id).reduce((sum, payment) => sum + asNumber(payment.amount), 0);
    const opening = openingBalances.filter((openingBalance) => openingBalance.vendor_id === vendor.id).reduce((sum, openingBalance) => sum + (openingBalance.balance_type === 'advance' ? -asNumber(openingBalance.amount) : asNumber(openingBalance.amount)), 0);
    const debitNoteAmount = debitNotes.filter((note) => note.vendor_id === vendor.id).reduce((sum, note) => sum + asNumber(note.amount), 0);
    const standaloneCreditNoteAmount = creditNotes.filter((note) => note.vendor_id === vendor.id && !note.debit_note_id).reduce((sum, note) => sum + asNumber(note.amount), 0);
    const refundsReceived = creditNotes.filter((note) => note.vendor_id === vendor.id && Boolean(note.refund_received)).reduce((sum, note) => sum + asNumber(note.amount), 0);
    return { vendor, opening, purchased, paid, debitNoteAmount, standaloneCreditNoteAmount, refundsReceived, balance: opening + purchased - paid - debitNoteAmount - standaloneCreditNoteAmount + refundsReceived };
  }), [vendors, invoices, payments, openingBalances, debitNotes, creditNotes]);


  const selectedLedgerVendor = vendors.find((vendor) => vendor.id === ledgerVendorId);
  const selectedLedgerBalance = vendorBalances.find((entry) => entry.vendor.id === ledgerVendorId);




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
      <div className="mb-4">
        <h1 className="text-xl font-semibold tracking-tight">Vendor Ledger</h1>
        <p className="text-sm text-muted-foreground">Review vendor transactions, payments and running balances.</p>
      </div>
      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">

        {/* LEDGER TAB */}
        <TabsContent value="ledger" className="space-y-4 mt-2">
          <div className="bg-card border rounded-md shadow-sm mb-4">
            <div className="flex flex-wrap items-end justify-between gap-4 p-4 bg-background border-b">
              <div className="flex flex-wrap items-end gap-4 min-w-0">
                <ERPField label="Account Name">
                  <Select value={ledgerVendorId} onValueChange={setLedgerVendorId}>
                    <SelectTrigger className="h-8 text-xs w-64 bg-card"><SelectValue placeholder="Select vendor" /></SelectTrigger>
                    <SelectContent className="text-xs">{vendors.map((vendor) => <SelectItem key={vendor.id} value={vendor.id}>{vendor.name}</SelectItem>)}</SelectContent>
                  </Select>
                </ERPField>
                {selectedLedgerBalance && (
                  <div className="flex flex-wrap gap-4 pb-1">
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

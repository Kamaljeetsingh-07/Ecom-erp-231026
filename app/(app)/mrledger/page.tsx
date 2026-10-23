'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Building2, FileSpreadsheet, FileText, CheckSquare, Square } from 'lucide-react';
import * as XLSX from 'xlsx';
import { useApp } from '@/lib/app-context';
import { formatCurrency, formatDate } from '@/lib/hooks';
import { supabase, type PurchaseEntry, type Vendor, type VendorCreditNote, type VendorDebitNote, type VendorOpeningBalance, type VendorPayment } from '@/lib/supabase';
import { toast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent } from '@/components/ui/tabs';

const today = () => new Date().toISOString().slice(0, 10);
const asNumber = (value: string | number | null | undefined) => Number(value || 0);
const invoiceKey = (vendorId: string, invoiceDate: string, invoiceNumber: string) => `${vendorId}|${invoiceDate.slice(0, 10)}|${invoiceNumber}`;

type Invoice = {
  key: string;
  vendor_id: string;
  invoice_date: string;
  invoice_number: string;
  amount: number;
  company_id: string;
};

type CompanyItem = {
  id: string;
  name: string;
};

export default function PaymentsPage() {
  const { currentCompanyId } = useApp() as any;

  const [companyList, setCompanyList] = useState<CompanyItem[]>([]);
  const [selectedCompanyIds, setSelectedCompanyIds] = useState<string[]>([]);

  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [entries, setEntries] = useState<PurchaseEntry[]>([]);
  const [payments, setPayments] = useState<VendorPayment[]>([]);
  const [openingBalances, setOpeningBalances] = useState<VendorOpeningBalance[]>([]);
  const [debitNotes, setDebitNotes] = useState<VendorDebitNote[]>([]);
  const [creditNotes, setCreditNotes] = useState<VendorCreditNote[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState('ledger');

  const [selectedVendorGroupKey, setSelectedVendorGroupKey] = useState<string>('');

  // 1. Load All Available Companies
  useEffect(() => {
    const fetchCompanies = async () => {
      const { data, error } = await supabase.from('companies').select('id, name').order('name');
      if (!error && data && data.length > 0) {
        setCompanyList(data);
        if (selectedCompanyIds.length === 0) {
          const initial = currentCompanyId || data[0].id;
          setSelectedCompanyIds([initial]);
        }
      } else if (currentCompanyId) {
        setSelectedCompanyIds([currentCompanyId]);
      }
    };
    void fetchCompanies();
  }, [currentCompanyId]);

  const companyNameMap = useMemo(() => {
    const map = new Map<string, string>();
    companyList.forEach((c) => map.set(c.id, c.name));
    return map;
  }, [companyList]);

  const toggleCompany = (companyId: string) => {
    setSelectedCompanyIds((prev) => {
      if (prev.includes(companyId)) {
        if (prev.length === 1) {
          toast({ title: 'Kam se kam ek company select honi chahiye', variant: 'destructive' });
          return prev;
        }
        return prev.filter((id) => id !== companyId);
      }
      return [...prev, companyId];
    });
  };

  const selectAll = () => {
    if (companyList.length > 0) {
      setSelectedCompanyIds(companyList.map((c) => c.id));
    }
  };

  // 2. Fetch Data for Selected Companies
  const refresh = useCallback(async () => {
    if (selectedCompanyIds.length === 0) return;
    setLoading(true);

    try {
      const fetchList = selectedCompanyIds.map(async (cid) => {
        return Promise.all([
          supabase.from('vendors').select('*').eq('company_id', cid).order('name'),
          supabase.from('purchase_entries').select('*').eq('company_id', cid).order('purchase_date'),
          supabase.from('vendor_payments').select('*').eq('company_id', cid).order('payment_date', { ascending: false }),
          supabase.from('vendor_opening_balances').select('*').eq('company_id', cid).order('opening_date'),
          supabase.from('vendor_debit_notes').select('*').eq('company_id', cid).order('debit_note_date', { ascending: false }),
          supabase.from('vendor_credit_notes').select('*').eq('company_id', cid).order('credit_note_date', { ascending: false }),
        ]);
      });

      const results = await Promise.all(fetchList);

      const allV: Vendor[] = [];
      const allE: PurchaseEntry[] = [];
      const allP: VendorPayment[] = [];
      const allO: VendorOpeningBalance[] = [];
      const allD: VendorDebitNote[] = [];
      const allC: VendorCreditNote[] = [];

      results.forEach(([vRes, eRes, pRes, oRes, dRes, cRes]) => {
        if (vRes.data) allV.push(...vRes.data);
        if (eRes.data) allE.push(...eRes.data);
        if (pRes.data) allP.push(...pRes.data);
        if (oRes.data) allO.push(...oRes.data);
        if (dRes.data) allD.push(...dRes.data);
        if (cRes.data) allC.push(...cRes.data);
      });

      setVendors(allV);
      setEntries(allE);
      setPayments(allP);
      setOpeningBalances(allO);
      setDebitNotes(allD);
      setCreditNotes(allC);
    } catch (e) {
      console.error(e);
      toast({ title: 'Data fetch failed', variant: 'destructive' });
    }

    setLoading(false);
  }, [selectedCompanyIds]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // 3. Merge Vendors Across Selected Companies
  const uniqueVendorGroups = useMemo(() => {
    const groupMap = new Map<string, { groupKey: string; name: string; vendorIds: string[]; branchNames: string[] }>();

    vendors.forEach((v: any) => {
      const cleanName = (v.name || '').trim();
      if (!cleanName) return;
      const groupKey = (v.gstin || v.tax_number || cleanName).toLowerCase();
      const branch = companyNameMap.get(v.company_id) || 'Unit';

      const existing = groupMap.get(groupKey);
      if (existing) {
        if (!existing.vendorIds.includes(v.id)) existing.vendorIds.push(v.id);
        if (!existing.branchNames.includes(branch)) existing.branchNames.push(branch);
      } else {
        groupMap.set(groupKey, {
          groupKey,
          name: cleanName,
          vendorIds: [v.id],
          branchNames: [branch],
        });
      }
    });

    return Array.from(groupMap.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [vendors, companyNameMap]);

  useEffect(() => {
    if ((!selectedVendorGroupKey || !uniqueVendorGroups.some((g) => g.groupKey === selectedVendorGroupKey)) && uniqueVendorGroups[0]) {
      setSelectedVendorGroupKey(uniqueVendorGroups[0].groupKey);
    }
  }, [uniqueVendorGroups, selectedVendorGroupKey]);

  const activeVendorGroup = useMemo(() => {
    return uniqueVendorGroups.find((g) => g.groupKey === selectedVendorGroupKey);
  }, [uniqueVendorGroups, selectedVendorGroupKey]);

  const activeVendorIdsSet = useMemo(() => {
    return new Set(activeVendorGroup?.vendorIds || []);
  }, [activeVendorGroup]);

  // 4. Invoices Grouping
  const invoices = useMemo(() => {
    const grouped = new Map<string, Invoice>();
    entries.forEach((entry) => {
      const key = invoiceKey(entry.vendor_id, entry.purchase_date, entry.invoice_number);
      const previous = grouped.get(key);
      grouped.set(key, {
        key,
        vendor_id: entry.vendor_id,
        invoice_date: entry.purchase_date.slice(0, 10),
        invoice_number: entry.invoice_number,
        amount: (previous?.amount || 0) + asNumber(entry.grand_total),
        company_id: entry.company_id,
      });
    });
    return Array.from(grouped.values()).sort((a, b) => b.invoice_date.localeCompare(a.invoice_date) || b.invoice_number.localeCompare(a.invoice_number));
  }, [entries]);

  // 5. Build Correct Ledger Rows (Fixed Double Entry Logic)
  const ledgerRows = useMemo(() => {
    if (activeVendorIdsSet.size === 0) return [];

    // Map linked credit notes by debit_note_id
    const creditNotesByDebitId = new Map<string, VendorCreditNote>();
    creditNotes.forEach((cn) => {
      if (cn.debit_note_id) {
        creditNotesByDebitId.set(cn.debit_note_id, cn);
      }
    });

    const rows = [
      // 1. Opening Balances
      ...openingBalances
        .filter((ob) => activeVendorIdsSet.has(ob.vendor_id))
        .map((ob) => ({
          id: `opening-${ob.id}`,
          companyId: ob.company_id,
          date: ob.opening_date.slice(0, 10),
          kind: 'Opening balance',
          reference: ob.balance_type === 'advance' ? 'Vendor advance' : 'Opening payable',
          debit: ob.balance_type === 'payable' ? asNumber(ob.amount) : 0,
          credit: ob.balance_type === 'advance' ? asNumber(ob.amount) : 0,
          note: ob.notes || 'Opening balance',
          createdAt: ob.created_at || '',
          priority: 0,
        })),

      // 2. Purchase Invoices (Debit)
      ...invoices
        .filter((inv) => activeVendorIdsSet.has(inv.vendor_id))
        .map((inv) => ({
          id: `invoice-${inv.key}`,
          companyId: inv.company_id,
          date: inv.invoice_date,
          kind: 'Purchase invoice',
          reference: inv.invoice_number,
          debit: inv.amount,
          credit: 0,
          note: 'Purchase recorded',
          createdAt: '',
          priority: 1,
        })),

      // 3. Debit Notes (Purchase Return -> Credit)
      ...debitNotes
        .filter((note) => activeVendorIdsSet.has(note.vendor_id))
        .map((note) => {
          const linkedCN = creditNotesByDebitId.get(note.id);
          const cnAckText = linkedCN ? ` · Settled against Vendor CN: ${linkedCN.credit_note_number}` : '';
          return {
            id: `debit-note-${note.id}`,
            companyId: note.company_id,
            date: note.debit_note_date.slice(0, 10),
            kind: 'Debit note (purchase return)',
            reference: note.debit_note_number,
            debit: 0,
            credit: asNumber(note.amount),
            note: `${note.invoice_number ? `Against inv ${note.invoice_number} · ` : ''}${note.reason || 'Debit Note'}${cnAckText}`,
            createdAt: note.created_at || '',
            priority: 2,
          };
        }),

      // 4. Standalone Credit Notes ONLY (Unlinked to any debit note)
      ...creditNotes
        .filter((note) => activeVendorIdsSet.has(note.vendor_id) && !note.debit_note_id)
        .map((note) => ({
          id: `credit-note-${note.id}`,
          companyId: note.company_id,
          date: note.credit_note_date.slice(0, 10),
          kind: 'Supplier credit note',
          reference: note.credit_note_number,
          debit: 0,
          credit: asNumber(note.amount),
          note: `${note.invoice_number ? `Against inv ${note.invoice_number} · ` : ''}${note.notes || 'Direct Credit Note'}`,
          createdAt: note.created_at || '',
          priority: 3,
        })),

      // 5. Vendor Refunds Received (Bank refund)
      ...creditNotes
        .filter((note) => activeVendorIdsSet.has(note.vendor_id) && Boolean(note.refund_received))
        .map((note) => ({
          id: `refund-${note.id}`,
          companyId: note.company_id,
          date: (note.refund_date || note.credit_note_date).slice(0, 10),
          kind: 'Vendor refund received',
          reference: note.credit_note_number,
          debit: asNumber(note.amount),
          credit: 0,
          note: note.debit_note_id ? 'Refund received against Debit Note' : 'Refund received from supplier',
          createdAt: note.created_at || '',
          priority: 4,
        })),

      // 6. Vendor Payments (Credit)
      ...payments
        .filter((pm) => activeVendorIdsSet.has(pm.vendor_id))
        .map((pm) => ({
          id: `payment-${pm.id}`,
          companyId: pm.company_id,
          date: pm.payment_date.slice(0, 10),
          kind: 'Payment',
          reference: pm.reference_number || pm.payment_method,
          debit: 0,
          credit: asNumber(pm.amount),
          note: pm.invoice_number ? `Against inv ${pm.invoice_number}${pm.notes ? ` · ${pm.notes}` : ''}` : pm.notes || 'Payment',
          createdAt: pm.created_at || '',
          priority: 5,
        })),
    ];

    return rows.sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        a.priority - b.priority ||
        (a.createdAt || '').localeCompare(b.createdAt || '')
    );
  }, [activeVendorIdsSet, openingBalances, invoices, debitNotes, creditNotes, payments]);

  // Summary Totals
  const totals = useMemo(() => {
    let debit = 0;
    let credit = 0;
    ledgerRows.forEach((r) => {
      debit += r.debit;
      credit += r.credit;
    });
    return { debit, credit, netPayable: debit - credit };
  }, [ledgerRows]);

  // Excel Export
  const exportLedgerExcel = () => {
    if (!activeVendorGroup || ledgerRows.length === 0) {
      toast({ title: 'Select a vendor with ledger activity first', variant: 'destructive' });
      return;
    }
    let balance = 0;
    const rows = ledgerRows.map((row) => {
      balance += row.debit - row.credit;
      const compName = companyNameMap.get(row.companyId) || 'Branch';
      return [row.date, compName, row.kind, row.reference, row.note, row.debit || '', row.credit || '', balance];
    });
    const worksheet = XLSX.utils.aoa_to_sheet([
      [`Merged Ledger - ${activeVendorGroup.name}`],
      ['Date', 'Company / Branch', 'Type', 'Reference', 'Details', 'Debit (₹)', 'Credit (₹)', 'Payable Balance (₹)'],
      ...rows,
      ['', '', '', '', 'Closing payable balance', '', '', balance],
    ]);
    worksheet['!cols'] = [{ wch: 14 }, { wch: 22 }, { wch: 20 }, { wch: 22 }, { wch: 40 }, { wch: 16 }, { wch: 16 }, { wch: 22 }];
    worksheet['!merges'] = [XLSX.utils.decode_range('A1:H1')];
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Merged Ledger');
    const safeName = activeVendorGroup.name.replace(/[^a-z0-9]+/gi, '-').replace(/(^-|-$)/g, '') || 'vendor';
    XLSX.writeFile(workbook, `merged-ledger-${safeName}-${today()}.xlsx`);
  };

  // PDF Export
  const exportLedgerPdf = () => {
    if (!activeVendorGroup || ledgerRows.length === 0) {
      toast({ title: 'Select a vendor with ledger activity first', variant: 'destructive' });
      return;
    }
    const escapeHtml = (val: unknown) => String(val ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
    
    let balance = 0;
    let totalDebit = 0;
    let totalCredit = 0;
    const rows = ledgerRows.map((row) => {
      balance += row.debit - row.credit;
      totalDebit += row.debit;
      totalCredit += row.credit;
      const comp = companyNameMap.get(row.companyId) || '-';
      return `<tr>
        <td>${escapeHtml(formatDate(row.date))}</td>
        <td><span class="badge">${escapeHtml(comp)}</span></td>
        <td>${escapeHtml(row.kind)}</td>
        <td>${escapeHtml(row.reference)}</td>
        <td>${escapeHtml(row.note)}</td>
        <td class="amount">${row.debit ? escapeHtml(formatCurrency(row.debit)) : '-'}</td>
        <td class="amount">${row.credit ? escapeHtml(formatCurrency(row.credit)) : '-'}</td>
        <td class="amount">${escapeHtml(formatCurrency(balance))}</td>
      </tr>`;
    }).join('');

    const reportWindow = window.open('', '_blank');
    if (!reportWindow) return;
    reportWindow.opener = null;

    const mergedNames = selectedCompanyIds.map((id) => companyNameMap.get(id)).filter(Boolean).join(' + ');

    reportWindow.document.write(`
      <!doctype html>
      <html>
      <head>
        <title>Merged Ledger - ${escapeHtml(activeVendorGroup.name)}</title>
        <style>
          body { font-family: Arial, sans-serif; color: #111827; margin: 24px; font-size: 11px; }
          h1 { font-size: 18px; margin: 0 0 4px; }
          .meta { color: #4b5563; font-size: 11px; margin-bottom: 12px; }
          .badge { background: #e0e7ff; color: #3730a3; padding: 2px 6px; border-radius: 4px; font-size: 9px; font-weight: bold; }
          table { width: 100%; border-collapse: collapse; margin-top: 10px; }
          th { background: #f3f4f6; text-align: left; }
          th, td { border: 1px solid #d1d5db; padding: 6px; vertical-align: top; }
          .amount { text-align: right; white-space: nowrap; }
          .grand-total-row td { font-weight: bold; background: #f8fafc; border-top: 2px solid #64748b; }
          @media print { body { margin: 10mm; } }
        </style>
      </head>
      <body>
        <h1>Merged Vendor Ledger: ${escapeHtml(activeVendorGroup.name)}</h1>
        <div class="meta">Merged Companies: ${escapeHtml(mergedNames)} | Date: ${escapeHtml(today())}</div>
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Company</th>
              <th>Type</th>
              <th>Reference</th>
              <th>Details</th>
              <th class="amount">Debit</th>
              <th class="amount">Credit</th>
              <th class="amount">Balance</th>
            </tr>
          </thead>
          <tbody>
            ${rows}
            <tr class="grand-total-row">
              <td colspan="5" style="text-align:right;">Merged Grand Total</td>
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
        <h1 className="text-xl font-semibold tracking-tight">Merged Ledger</h1>
        <p className="text-sm text-muted-foreground">Review vendor balances across selected companies.</p>
      </div>
      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
        <TabsContent value="ledger" className="space-y-4 mt-2">
          
          {/* 1. TOP MULTI-COMPANY SELECTOR BAR */}
          <div className="bg-card border rounded-md p-3 px-4 shadow-sm flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                <Building2 className="w-4 h-4 text-blue-600 dark:text-blue-300" />
                Select Companies to Merge:
              </span>
              
              <div className="flex flex-wrap items-center gap-2">
                {companyList.map((c) => {
                  const isChecked = selectedCompanyIds.includes(c.id);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => toggleCompany(c.id)}
                      className={`text-xs px-3 py-1.5 rounded-md border flex items-center gap-1.5 transition-all font-medium ${
                        isChecked
                          ? 'bg-blue-600 dark:text-white border-blue-600 text-white shadow-xs'
                          : 'bg-background border-input text-foreground hover:bg-muted'
                      }`}
                    >
                      {isChecked ? <CheckSquare className="w-3.5 h-3.5 text-white" /> : <Square className="w-3.5 h-3.5 text-muted-foreground" />}
                      {c.name}
                    </button>
                  );
                })}
              </div>
            </div>

            {companyList.length > 1 && (
              <Button type="button" variant="ghost" size="sm" className="h-7 text-xs text-blue-600 dark:text-blue-300 hover:text-blue-700 dark:hover:text-blue-300" onClick={selectAll}>
                Select All Companies
              </Button>
            )}
          </div>

          {/* 2. LEDGER CONTAINER */}
          <div className="bg-card border rounded-md shadow-sm mb-4">
            <div className="flex flex-wrap items-end justify-between gap-4 p-4 bg-background border-b">
              <div className="flex flex-wrap items-end gap-4">
                
                {/* Account Name Dropdown */}
                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground font-medium uppercase tracking-wider">Account Name</Label>
                  <Select value={selectedVendorGroupKey} onValueChange={setSelectedVendorGroupKey}>
                    <SelectTrigger className="h-8 text-xs w-72 bg-card font-medium">
                      <SelectValue placeholder="Select vendor" />
                    </SelectTrigger>
                    <SelectContent className="text-xs max-h-64">
                      {uniqueVendorGroups.map((group) => (
                        <SelectItem key={group.groupKey} value={group.groupKey}>
                          {group.name} {group.branchNames.length > 1 ? `(In ${group.branchNames.join(' & ')})` : ''}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* Combined Totals */}
                <div className="flex gap-4 pb-1">
                  <div>
                    <p className="text-[10px] uppercase text-muted-foreground font-semibold tracking-wide">Combined Debits</p>
                    <p className="font-mono font-medium text-foreground">{formatCurrency(totals.debit)}</p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase text-muted-foreground font-semibold tracking-wide">Combined Credits</p>
                    <p className="font-mono font-medium text-foreground">{formatCurrency(totals.credit)}</p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase text-muted-foreground font-semibold tracking-wide">Net Merged Payable</p>
                    <p className="font-mono font-bold text-blue-700 dark:text-blue-300">{formatCurrency(totals.netPayable)}</p>
                  </div>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex gap-2">
                <Button type="button" variant="outline" size="sm" className="h-8 text-xs" onClick={exportLedgerExcel}>
                  <FileSpreadsheet className="mr-1.5 h-3.5 w-3.5" />Excel
                </Button>
                <Button type="button" variant="outline" size="sm" className="h-8 text-xs" onClick={exportLedgerPdf}>
                  <FileText className="mr-1.5 h-3.5 w-3.5" />PDF
                </Button>
              </div>
            </div>

            {/* Merged Ledger Table */}
            <div className="overflow-x-auto">
              <table className="w-full min-w-[950px] text-xs">
                <thead className="bg-muted border-b text-muted-foreground uppercase tracking-wider text-[10px]">
                  <tr>
                    <th className="px-4 py-2.5 text-left font-semibold">Post Date</th>
                    <th className="px-4 py-2.5 text-left font-semibold">Company / Branch</th>
                    <th className="px-4 py-2.5 text-left font-semibold">Doc Type</th>
                    <th className="px-4 py-2.5 text-left font-semibold">Reference</th>
                    <th className="px-4 py-2.5 text-left font-semibold">Details / Text</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Debit</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Credit</th>
                    <th className="px-4 py-2.5 text-right font-semibold text-foreground">Net Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {ledgerRows.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="p-10 text-center text-muted-foreground">
                        {loading ? 'Loading consolidated data...' : 'Select a vendor with ledger activity.'}
                      </td>
                    </tr>
                  ) : (
                    ledgerRows.map((row) => {
                      runningBalance += row.debit - row.credit;
                      return (
                        <tr className="hover:bg-background transition-colors" key={row.id}>
                          <td className="px-4 py-2.5 text-muted-foreground whitespace-nowrap">{formatDate(row.date)}</td>
                          <td className="px-4 py-2.5 whitespace-nowrap">
                            <span className="bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 px-2 py-0.5 rounded text-[10px] font-semibold">
                              {companyNameMap.get(row.companyId) || 'Branch'}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 font-medium text-foreground">{row.kind}</td>
                          <td className="px-4 py-2.5 font-mono text-muted-foreground">{row.reference}</td>
                          <td className="px-4 py-2.5 text-muted-foreground truncate max-w-[240px]">{row.note}</td>
                          <td className="px-4 py-2.5 text-right font-mono text-muted-foreground">
                            {row.debit ? formatCurrency(row.debit) : '—'}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono text-muted-foreground">
                            {row.credit ? formatCurrency(row.credit) : '—'}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono font-bold text-foreground">
                            {formatCurrency(runningBalance)}
                          </td>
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

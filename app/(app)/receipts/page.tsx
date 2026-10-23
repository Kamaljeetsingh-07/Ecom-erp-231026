'use client';

import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Banknote,
  BookOpenText,
  CreditCard,
  Download,
  HandCoins,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Search,
  Trash2,
  Users,
  Wallet,
  X,
  ChevronLeft,
  ChevronRight,
  UserPlus,
  Eye
} from 'lucide-react';
import { useApp } from '@/lib/app-context';
import { formatCurrency, formatDate } from '@/lib/hooks';
import { supabase, type Party, type PaymentReceipt } from '@/lib/supabase';
import { toast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

const today = () => new Date().toISOString().slice(0, 10);
const amount = (value: number | string | null | undefined) => Number(value || 0);

type PartyForm = {
  name: string; contact_person: string; phone: string; email: string; gstin: string; address: string; opening_balance: string;
};
type ReceiptForm = {
  party_id: string; receipt_date: string; receipt_number: string; invoice_number: string; amount: string; payment_method: string; reference_number: string; notes: string;
};

const blankParty = (): PartyForm => ({ name: '', contact_person: '', phone: '', email: '', gstin: '', address: '', opening_balance: '' });
const blankReceipt = (): ReceiptForm => ({ party_id: '', receipt_date: today(), receipt_number: '', invoice_number: '', amount: '', payment_method: 'Bank Transfer', reference_number: '', notes: '' });

export default function ReceiptsPage() {
  const { currentCompanyId, session } = useApp();
  const [parties, setParties] = useState<Party[]>([]);
  const [receipts, setReceipts] = useState<PaymentReceipt[]>([]);
  const [partyForm, setPartyForm] = useState<PartyForm>(blankParty());
  const [receiptForm, setReceiptForm] = useState<ReceiptForm>(blankReceipt());
  
  // Workflow States
  const [isReceiptModalOpen, setIsReceiptModalOpen] = useState(false);
  const [isPartyModalOpen, setIsPartyModalOpen] = useState(false);
  const [editingPartyId, setEditingPartyId] = useState<string | null>(null);
  const [editingReceiptId, setEditingReceiptId] = useState<string | null>(null);
  const [ledgerPartyId, setLedgerPartyId] = useState('');
  const [activeTab, setActiveTab] = useState('report');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const refresh = useCallback(async () => {
    if (!currentCompanyId) return;
    setLoading(true);
    const [partyResult, receiptResult] = await Promise.all([
      supabase.from('parties').select('*').eq('company_id', currentCompanyId).order('name'),
      supabase.from('payment_receipts').select('*').eq('company_id', currentCompanyId).order('receipt_date', { ascending: false }),
    ]);

    if (partyResult.error || receiptResult.error) {
      toast({ title: 'Error loading data', description: partyResult.error?.message || receiptResult.error?.message, variant: 'destructive' });
    } else {
      setParties((partyResult.data || []) as Party[]);
      setReceipts((receiptResult.data || []) as PaymentReceipt[]);
    }
    setLoading(false);
  }, [currentCompanyId]);

  useEffect(() => { void refresh(); }, [refresh]);

  // Auto Receipt Number Generator Helper
  const generateReceiptNumber = useCallback(() => {
    const year = new Date().getFullYear();
    const count = receipts.length + 1;
    return `REC-${year}-${String(count).padStart(4, '0')}`;
  }, [receipts]);

  // Handle Quick Open Modal with Auto-number
  const openNewReceiptModal = useCallback(() => {
    setEditingReceiptId(null);
    setReceiptForm({
      ...blankReceipt(),
      receipt_number: generateReceiptNumber(),
    });
    setIsReceiptModalOpen(true);
  }, [generateReceiptNumber]);

  // Keyboard shortcut listener (Shift + N)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Input ya textarea mein typing ke waqt shortcut trigger na ho
      const target = e.target as HTMLElement;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable) {
        return;
      }

      if (e.shiftKey && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        openNewReceiptModal();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [openNewReceiptModal]);

  const partyReceiptTotals = useMemo(() => new Map(
    parties.map((party) => [
      party.id,
      receipts.filter((r) => r.party_id === party.id).reduce((sum, r) => sum + amount(r.amount), 0),
    ])
  ), [parties, receipts]);

  const selectedParty = parties.find((party) => party.id === ledgerPartyId);
  const selectedPartyReceipts = receipts
    .filter((receipt) => receipt.party_id === ledgerPartyId)
    .sort((a, b) => a.receipt_date.localeCompare(b.receipt_date));

  const totalReceived = useMemo(() => receipts.reduce((sum, r) => sum + amount(r.amount), 0), [receipts]);

  // Form balance calculations for selected party inside modal
  const selectedPartyInForm = useMemo(() => {
    return parties.find((p) => p.id === receiptForm.party_id);
  }, [parties, receiptForm.party_id]);

  const saveParty = async (event: FormEvent) => {
    event.preventDefault();
    if (!currentCompanyId || !partyForm.name.trim()) {
      toast({ title: 'Party name is required', variant: 'destructive' });
      return;
    }
    setSaving(true);
    const values = {
      company_id: currentCompanyId,
      name: partyForm.name.trim(),
      contact_person: partyForm.contact_person.trim() || null,
      phone: partyForm.phone.trim() || null,
      email: partyForm.email.trim() || null,
      gstin: partyForm.gstin.trim() || null,
      address: partyForm.address.trim() || null,
      opening_balance: amount(partyForm.opening_balance),
      created_by: session?.email || null,
      updated_at: new Date().toISOString(),
    };

    const { data, error } = editingPartyId
      ? await supabase.from('parties').update(values).eq('id', editingPartyId).select()
      : await supabase.from('parties').insert(values).select();

    setSaving(false);
    if (error) {
      toast({ title: 'Could not save party', description: error.message, variant: 'destructive' });
      return;
    }

    toast({ title: editingPartyId ? 'Party updated' : 'Party created successfully' });
    
    // Auto-select newly created party in the receipt form if open
    if (!editingPartyId && data && data[0]) {
      setReceiptForm((prev) => ({ ...prev, party_id: data[0].id }));
    }

    setPartyForm(blankParty());
    setEditingPartyId(null);
    setIsPartyModalOpen(false);
    void refresh();
  };

  const saveReceipt = async (event: FormEvent) => {
    event.preventDefault();
    if (!currentCompanyId || !receiptForm.party_id || amount(receiptForm.amount) <= 0 || !receiptForm.receipt_number.trim()) {
      toast({ title: 'Fill all required fields with valid values', variant: 'destructive' });
      return;
    }
    setSaving(true);
    const values = {
      company_id: currentCompanyId,
      party_id: receiptForm.party_id,
      receipt_date: receiptForm.receipt_date,
      receipt_number: receiptForm.receipt_number.trim(),
      invoice_number: receiptForm.invoice_number.trim() || null,
      amount: amount(receiptForm.amount),
      payment_method: receiptForm.payment_method,
      reference_number: receiptForm.reference_number.trim() || null,
      notes: receiptForm.notes.trim() || null,
      created_by: session?.email || null,
      updated_at: new Date().toISOString(),
    };

    const { error } = editingReceiptId
      ? await supabase.from('payment_receipts').update(values).eq('id', editingReceiptId)
      : await supabase.from('payment_receipts').insert(values);

    setSaving(false);
    if (error) {
      toast({ title: 'Could not save receipt', description: error.message, variant: 'destructive' });
      return;
    }

    toast({ title: editingReceiptId ? 'Receipt updated' : 'Payment receipt saved' });
    setIsReceiptModalOpen(false);
    setReceiptForm(blankReceipt());
    setEditingReceiptId(null);
    void refresh();
  };

  const editReceipt = (receipt: PaymentReceipt) => {
    setReceiptForm({
      party_id: receipt.party_id,
      receipt_date: receipt.receipt_date.slice(0, 10),
      receipt_number: receipt.receipt_number,
      invoice_number: receipt.invoice_number || '',
      amount: String(amount(receipt.amount)),
      payment_method: receipt.payment_method || 'Bank Transfer',
      reference_number: receipt.reference_number || '',
      notes: receipt.notes || '',
    });
    setEditingReceiptId(receipt.id);
    setIsReceiptModalOpen(true);
  };

  const deleteReceipt = async (receipt: PaymentReceipt) => {
    if (!window.confirm(`Delete receipt ${receipt.receipt_number}?`)) return;
    const { error } = await supabase.from('payment_receipts').delete().eq('id', receipt.id);
    if (error) {
      toast({ title: 'Delete failed', description: error.message, variant: 'destructive' });
      return;
    }
    toast({ title: 'Receipt deleted' });
    void refresh();
  };

  const viewPartyLedger = (partyId: string) => {
    setLedgerPartyId(partyId);
    setActiveTab('ledger');
  };

  return (
    <div className="space-y-6">
      {/* Top Header & Quick Action Button */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2 text-foreground">
            <HandCoins className="h-6 w-6 text-emerald-600 dark:text-emerald-300" /> Payment Received
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Record customer settlements, download audit registers, and track balances.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button onClick={openNewReceiptModal} className="bg-emerald-600 dark:text-white hover:bg-emerald-700 text-white shadow-sm">
            <Plus className="mr-2 h-4 w-4" /> Record Payment
            <kbd className="ml-2 hidden rounded bg-emerald-800 dark:text-white px-1.5 py-0.5 text-[10px] font-medium text-emerald-100 sm:inline-block">Shift + N</kbd>
          </Button>
        </div>
      </div>

      {/* Tabs Layout */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
        <TabsList>
          <TabsTrigger value="report"><CreditCard className="mr-2 h-4 w-4" />Receipts Register</TabsTrigger>
          <TabsTrigger value="parties"><Users className="mr-2 h-4 w-4" />Party Directory</TabsTrigger>
          <TabsTrigger value="ledger"><BookOpenText className="mr-2 h-4 w-4" />Party Statement</TabsTrigger>
        </TabsList>

        {/* Tab 1: Payment Register */}
        <TabsContent value="report" className="space-y-4">
          <ReceiptTable
            receipts={receipts}
            parties={parties}
            loading={loading}
            onEdit={editReceipt}
            onDelete={deleteReceipt}
            onViewLedger={viewPartyLedger}
          />
        </TabsContent>

        {/* Tab 2: Party Directory */}
        <TabsContent value="parties" className="space-y-4">
          <div className="flex justify-between items-center">
            <h2 className="text-sm font-semibold text-foreground">Parties Master List ({parties.length})</h2>
            <Button size="sm" variant="outline" onClick={() => { setEditingPartyId(null); setPartyForm(blankParty()); setIsPartyModalOpen(true); }}>
              <UserPlus className="mr-1.5 h-4 w-4" /> Add Party
            </Button>
          </div>

          <div className="overflow-hidden rounded-lg border bg-card shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-muted/50 border-b text-muted-foreground font-semibold uppercase tracking-wider">
                  <tr>
                    <th className="px-4 py-3">Party Name</th>
                    <th className="px-4 py-3">Contact</th>
                    <th className="px-4 py-3 text-right">Opening Bal</th>
                    <th className="px-4 py-3 text-right">Total Received</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {parties.map((party) => (
                    <tr key={party.id} className="hover:bg-background transition-colors">
                      <td className="px-4 py-3 font-medium text-foreground">
                        {party.name}
                        <div className="text-[11px] text-muted-foreground font-normal">{party.gstin ? `GST: ${party.gstin}` : party.email || '—'}</div>
                      </td>
                      <td className="px-4 py-3">{party.contact_person || '—'}<div className="text-[11px] text-muted-foreground">{party.phone || ''}</div></td>
                      <td className="px-4 py-3 text-right font-mono">{formatCurrency(amount(party.opening_balance))}</td>
                      <td className="px-4 py-3 text-right font-mono font-semibold text-emerald-600 dark:text-emerald-300">{formatCurrency(partyReceiptTotals.get(party.id) || 0)}</td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => viewPartyLedger(party.id)} title="View Statement">
                            <Eye className="h-3.5 w-3.5 text-muted-foreground" />
                          </Button>
                          <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => { setPartyForm({ name: party.name, contact_person: party.contact_person || '', phone: party.phone || '', email: party.email || '', gstin: party.gstin || '', address: party.address || '', opening_balance: String(amount(party.opening_balance)) }); setEditingPartyId(party.id); setIsPartyModalOpen(true); }} title="Edit">
                            <Pencil className="h-3.5 w-3.5 text-blue-600 dark:text-blue-300" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {!parties.length && <tr><td colSpan={5} className="py-8 text-center text-muted-foreground">No parties added yet.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        </TabsContent>

        {/* Tab 3: Party Statement / Ledger */}
        <TabsContent value="ledger" className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-lg border bg-card">
            <div className="flex items-center gap-3">
              <Label className="text-xs font-semibold uppercase text-muted-foreground">Select Party:</Label>
              <Select value={ledgerPartyId} onValueChange={setLedgerPartyId}>
                <SelectTrigger className="w-[280px] h-9 text-xs">
                  <SelectValue placeholder="Choose a customer" />
                </SelectTrigger>
                <SelectContent>
                  {parties.map((p) => (
                    <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {selectedParty && (
              <div className="flex items-center gap-4 text-xs">
                <div>
                  <span className="text-muted-foreground uppercase">Opening Bal</span>
                  <div className="font-mono text-sm font-semibold">{formatCurrency(amount(selectedParty.opening_balance))}</div>
                </div>
                <div className="border-l pl-4">
                  <span className="text-muted-foreground uppercase">Total Received</span>
                  <div className="font-mono text-sm font-bold text-emerald-600 dark:text-emerald-300">{formatCurrency(partyReceiptTotals.get(selectedParty.id) || 0)}</div>
                </div>
              </div>
            )}
          </div>

          {selectedParty && (
            <div className="overflow-hidden rounded-lg border bg-card shadow-sm">
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-muted/50 border-b text-muted-foreground font-semibold uppercase tracking-wider">
                    <tr>
                      <th className="px-4 py-3">Date</th>
                      <th className="px-4 py-3">Voucher No.</th>
                      <th className="px-4 py-3">Invoice Ref</th>
                      <th className="px-4 py-3">Payment Mode</th>
                      <th className="px-4 py-3">Remarks</th>
                      <th className="px-4 py-3 text-right">Received Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {selectedPartyReceipts.map((r) => (
                      <tr key={r.id} className="hover:bg-background transition-colors">
                        <td className="px-4 py-3">{formatDate(r.receipt_date)}</td>
                        <td className="px-4 py-3 font-mono font-medium">{r.receipt_number}</td>
                        <td className="px-4 py-3">{r.invoice_number || '—'}</td>
                        <td className="px-4 py-3">{r.payment_method} {r.reference_number && <span className="text-muted-foreground">({r.reference_number})</span>}</td>
                        <td className="px-4 py-3 text-muted-foreground">{r.notes || '—'}</td>
                        <td className="px-4 py-3 text-right font-mono font-bold text-emerald-600 dark:text-emerald-300">{formatCurrency(amount(r.amount))}</td>
                      </tr>
                    ))}
                    {!selectedPartyReceipts.length && <tr><td colSpan={6} className="py-8 text-center text-muted-foreground">No receipts for this customer.</td></tr>}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </TabsContent>
      </Tabs>

      {/* MODAL 1: Quick Receipt Entry Workflow */}
      <Dialog open={isReceiptModalOpen} onOpenChange={setIsReceiptModalOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="text-base font-semibold">
              {editingReceiptId ? 'Edit Payment Voucher' : 'Record Incoming Payment'}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Post settlement against client balance with real-time audit mapping.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={saveReceipt} className="space-y-4 pt-2">
            {/* Live Context Banner when party is selected */}
            {selectedPartyInForm && (
              <div className="flex items-center justify-between p-3 rounded-md bg-emerald-50/70 dark:bg-emerald-950/70 border border-emerald-100 dark:border-emerald-800 text-xs">
                <div>
                  <p className="font-semibold text-emerald-950">{selectedPartyInForm.name}</p>
                  <p className="text-[11px] text-emerald-700 dark:text-emerald-300">{selectedPartyInForm.phone || selectedPartyInForm.email || 'No contact specified'}</p>
                </div>
                <div className="text-right">
                  <span className="text-[10px] text-emerald-600 dark:text-emerald-300 uppercase font-medium">Recorded Payments</span>
                  <p className="font-mono font-bold text-emerald-900">{formatCurrency(partyReceiptTotals.get(selectedPartyInForm.id) || 0)}</p>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <Label className="text-xs">Party / Client *</Label>
                  <button
                    type="button"
                    onClick={() => { setIsPartyModalOpen(true); setPartyForm(blankParty()); }}
                    className="text-[11px] text-emerald-600 dark:text-emerald-300 hover:underline flex items-center gap-0.5"
                  >
                    <Plus className="h-3 w-3" /> New Party
                  </button>
                </div>
                <Select value={receiptForm.party_id} onValueChange={(val) => setReceiptForm((f) => ({ ...f, party_id: val }))}>
                  <SelectTrigger className="h-9 text-xs"><SelectValue placeholder="Select party" /></SelectTrigger>
                  <SelectContent>
                    {parties.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>

              <Field label="Receipt Date *">
                <Input required type="date" className="h-9 text-xs" value={receiptForm.receipt_date} onChange={(e) => setReceiptForm((f) => ({ ...f, receipt_date: e.target.value }))} />
              </Field>

              <Field label="Voucher No. *">
                <Input required className="h-9 text-xs font-mono" value={receiptForm.receipt_number} onChange={(e) => setReceiptForm((f) => ({ ...f, receipt_number: e.target.value }))} />
              </Field>

              <Field label="Amount Received (₹) *">
                <Input required type="number" step="0.01" min="0.01" placeholder="0.00" className="h-9 text-xs font-mono font-semibold" value={receiptForm.amount} onChange={(e) => setReceiptForm((f) => ({ ...f, amount: e.target.value }))} />
              </Field>

              <Field label="Payment Mode">
                <Select value={receiptForm.payment_method} onValueChange={(val) => setReceiptForm((f) => ({ ...f, payment_method: val }))}>
                  <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {['Bank Transfer', 'UPI', 'Cash', 'Cheque', 'Card', 'Other'].map((m) => (
                      <SelectItem key={m} value={m}>{m}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>

              <Field label="Linked Invoice No. (Optional)">
                <Input placeholder="e.g. INV-1092" className="h-9 text-xs" value={receiptForm.invoice_number} onChange={(e) => setReceiptForm((f) => ({ ...f, invoice_number: e.target.value }))} />
              </Field>

              <Field label="Reference / UTR / Cheque">
                <Input placeholder="Transaction reference" className="h-9 text-xs font-mono" value={receiptForm.reference_number} onChange={(e) => setReceiptForm((f) => ({ ...f, reference_number: e.target.value }))} />
              </Field>

              <Field label="Notes / Remarks">
                <Input placeholder="Settlement remarks" className="h-9 text-xs" value={receiptForm.notes} onChange={(e) => setReceiptForm((f) => ({ ...f, notes: e.target.value }))} />
              </Field>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t">
              <Button type="button" variant="ghost" size="sm" onClick={() => setIsReceiptModalOpen(false)}>Cancel</Button>
              <Button type="submit" size="sm" disabled={saving || !parties.length} className="bg-emerald-600 dark:text-white hover:bg-emerald-700 text-white">
                <Save className="mr-1.5 h-4 w-4" /> {saving ? 'Saving...' : editingReceiptId ? 'Update Receipt' : 'Save & Post'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* MODAL 2: Quick Inline Party Creation */}
      <Dialog open={isPartyModalOpen} onOpenChange={setIsPartyModalOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-semibold">{editingPartyId ? 'Update Party' : 'Create New Party'}</DialogTitle>
            <DialogDescription className="text-xs">Add a new party directly without losing your current workflow.</DialogDescription>
          </DialogHeader>

          <form onSubmit={saveParty} className="space-y-3 pt-2">
            <Field label="Party Name *">
              <Input required placeholder="Business Name" className="h-9 text-xs" value={partyForm.name} onChange={(e) => setPartyForm((f) => ({ ...f, name: e.target.value }))} />
            </Field>

            <div className="grid grid-cols-2 gap-3">
              <Field label="Contact Person">
                <Input placeholder="Contact Name" className="h-9 text-xs" value={partyForm.contact_person} onChange={(e) => setPartyForm((f) => ({ ...f, contact_person: e.target.value }))} />
              </Field>
              <Field label="Phone">
                <Input placeholder="Phone Number" className="h-9 text-xs" value={partyForm.phone} onChange={(e) => setPartyForm((f) => ({ ...f, phone: e.target.value }))} />
              </Field>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <Field label="GSTIN">
                <Input placeholder="GST Number" className="h-9 text-xs uppercase" value={partyForm.gstin} onChange={(e) => setPartyForm((f) => ({ ...f, gstin: e.target.value }))} />
              </Field>
              <Field label="Opening Balance">
                <Input type="number" step="0.01" min="0" placeholder="0.00" className="h-9 text-xs font-mono" value={partyForm.opening_balance} onChange={(e) => setPartyForm((f) => ({ ...f, opening_balance: e.target.value }))} />
              </Field>
            </div>

            <Field label="Address">
              <Textarea rows={2} placeholder="Office or billing address" className="text-xs" value={partyForm.address} onChange={(e) => setPartyForm((f) => ({ ...f, address: e.target.value }))} />
            </Field>

            <div className="flex items-center justify-end gap-2 pt-2 border-t">
              <Button type="button" variant="ghost" size="sm" onClick={() => setIsPartyModalOpen(false)}>Cancel</Button>
              <Button type="submit" size="sm" disabled={saving}>{saving ? 'Saving...' : 'Save Party'}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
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

function ReceiptTable({
  receipts,
  parties,
  loading,
  onEdit,
  onDelete,
  onViewLedger,
}: {
  receipts: PaymentReceipt[];
  parties: Party[];
  loading: boolean;
  onEdit: (receipt: PaymentReceipt) => void;
  onDelete: (receipt: PaymentReceipt) => void;
  onViewLedger: (partyId: string) => void;
}) {
  const partyMap = useMemo(() => new Map(parties.map((p) => [p.id, p.name])), [parties]);
  const [rowsPerPage, setRowsPerPage] = useState<number | 'all'>(25);
  const [currentPage, setCurrentPage] = useState(1);
  const [searchQuery, setSearchQuery] = useState('');

  const filteredReceipts = useMemo(() => {
    return receipts.filter((r) => {
      const party = partyMap.get(r.party_id) || '';
      return (
        r.receipt_number.toLowerCase().includes(searchQuery.toLowerCase()) ||
        party.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (r.invoice_number && r.invoice_number.toLowerCase().includes(searchQuery.toLowerCase())) ||
        (r.reference_number && r.reference_number.toLowerCase().includes(searchQuery.toLowerCase()))
      );
    });
  }, [receipts, partyMap, searchQuery]);

  const totalItems = filteredReceipts.length;
  const totalPages = rowsPerPage === 'all' ? 1 : Math.max(1, Math.ceil(totalItems / rowsPerPage));

  const displayedReceipts = useMemo(() => {
    if (rowsPerPage === 'all') return filteredReceipts;
    const startIndex = (currentPage - 1) * rowsPerPage;
    return filteredReceipts.slice(startIndex, startIndex + rowsPerPage);
  }, [filteredReceipts, rowsPerPage, currentPage]);

  const handleExport = () => {
    const headers = ['Date', 'Receipt No.', 'Party', 'Invoice No.', 'Method', 'Reference No.', 'Notes', 'Amount'];
    const csvData = filteredReceipts.map((r) => [
      r.receipt_date,
      r.receipt_number,
      partyMap.get(r.party_id) || 'Unknown Party',
      r.invoice_number || '',
      r.payment_method || '',
      r.reference_number || '',
      r.notes || '',
      amount(r.amount),
    ].map((val) => `"${String(val).replace(/"/g, '""')}"`).join(','));

    const csvContent = [headers.join(','), ...csvData].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `payment_report_${today()}.csv`;
    link.click();
  };

  return (
    <div className="overflow-hidden rounded-lg border bg-card shadow-sm">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b px-4 py-3 gap-3">
        <div className="relative w-full sm:w-64">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search voucher, party, invoice..."
            className="pl-8 h-8 text-xs"
            value={searchQuery}
            onChange={(e) => { setSearchQuery(e.target.value); setCurrentPage(1); }}
          />
        </div>

        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <span>Rows:</span>
            <Select value={String(rowsPerPage)} onValueChange={(val) => { setRowsPerPage(val === 'all' ? 'all' : Number(val)); setCurrentPage(1); }}>
              <SelectTrigger className="h-8 w-[70px] text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="25">25</SelectItem>
                <SelectItem value="50">50</SelectItem>
                <SelectItem value="all">All</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <Button variant="outline" size="sm" className="h-8 text-xs" onClick={handleExport} disabled={totalItems === 0}>
            <Download className="mr-1.5 h-3.5 w-3.5" /> Export CSV
          </Button>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-xs text-left">
          <thead className="bg-muted/50 border-b text-muted-foreground font-semibold uppercase tracking-wider">
            <tr>
              <th className="px-4 py-2.5">Date</th>
              <th className="px-4 py-2.5">Receipt No.</th>
              <th className="px-4 py-2.5">Party</th>
              <th className="px-4 py-2.5">Invoice</th>
              <th className="px-4 py-2.5">Method</th>
              <th className="px-4 py-2.5">Reference</th>
              <th className="px-4 py-2.5">Notes</th>
              <th className="px-4 py-2.5 text-right">Amount (₹)</th>
              <th className="px-4 py-2.5 text-center w-24">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {displayedReceipts.map((receipt) => (
              <tr key={receipt.id} className="hover:bg-background transition-colors">
                <td className="px-4 py-2.5 whitespace-nowrap text-muted-foreground">{formatDate(receipt.receipt_date)}</td>
                <td className="px-4 py-2.5 font-mono font-medium text-foreground">{receipt.receipt_number}</td>
                <td className="px-4 py-2.5 font-medium text-foreground">
                  <button
                    type="button"
                    onClick={() => onViewLedger(receipt.party_id)}
                    className="hover:underline text-left text-foreground font-semibold"
                    title="Click to view statement"
                  >
                    {partyMap.get(receipt.party_id) || 'Deleted party'}
                  </button>
                </td>
                <td className="px-4 py-2.5 text-muted-foreground">{receipt.invoice_number || '—'}</td>
                <td className="px-4 py-2.5 text-muted-foreground">{receipt.payment_method}</td>
                <td className="px-4 py-2.5 font-mono text-muted-foreground">{receipt.reference_number || '—'}</td>
                <td className="px-4 py-2.5 text-muted-foreground max-w-[150px] truncate" title={receipt.notes || ''}>{receipt.notes || '—'}</td>
                <td className="px-4 py-2.5 text-right font-mono font-bold text-emerald-600 dark:text-emerald-300">{formatCurrency(amount(receipt.amount))}</td>
                <td className="px-4 py-2.5 text-center">
                  <div className="flex items-center justify-center gap-1">
                    <Button size="icon" variant="ghost" className="h-7 w-7 text-blue-600 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/50" onClick={() => onEdit(receipt)}>
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button size="icon" variant="ghost" className="h-7 w-7 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/50" onClick={() => onDelete(receipt)}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
            {!displayedReceipts.length && (
              <tr><td colSpan={9} className="py-8 text-center text-muted-foreground">{loading ? 'Loading...' : 'No payment receipts found.'}</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {rowsPerPage !== 'all' && totalPages > 1 && (
        <div className="flex items-center justify-between border-t px-4 py-2.5 bg-muted/20 text-xs text-muted-foreground">
          <span>Showing {(currentPage - 1) * (rowsPerPage as number) + 1} to {Math.min(currentPage * (rowsPerPage as number), totalItems)} of {totalItems}</span>
          <div className="flex gap-1">
            <Button variant="outline" size="icon" className="h-7 w-7" disabled={currentPage === 1} onClick={() => setCurrentPage((p) => p - 1)}>
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button variant="outline" size="icon" className="h-7 w-7" disabled={currentPage === totalPages} onClick={() => setCurrentPage((p) => p + 1)}>
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
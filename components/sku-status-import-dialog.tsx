'use client';
import { useEffect, useRef, useState } from 'react';
import { parseStatusRows, type StatusImportRow } from '@/lib/sku-status-import';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from '@/hooks/use-toast';

export function SkuStatusImportDialog({ open, onOpenChange, companyId, onSaved }: { open: boolean; onOpenChange: (open: boolean) => void; companyId: string; onSaved: () => void }) {
  const [rows, setRows] = useState<StatusImportRow[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [fileName, setFileName] = useState('');
  const version = useRef(0);
  useEffect(() => { version.current++; setRows([]); setError(''); setFileName(''); setBusy(false); }, [open, companyId]);
  async function template() {
    try {
      const XLSX = await import('xlsx');
      const workbook = XLSX.utils.book_new();
      const sheet = XLSX.utils.aoa_to_sheet([['sku_code', 'color', 'amazon_status', 'flipkart_status']]);
      sheet['!cols'] = [{ wch: 24 }, { wch: 20 }, { wch: 22 }, { wch: 22 }];
      XLSX.utils.book_append_sheet(workbook, sheet, 'SKU Status');
      XLSX.writeFile(workbook, 'sku_status_template.xlsx');
    } catch { setError('Could not download the template. Try again.'); }
  }
  async function read(file: File) {
    const request = ++version.current;
    setRows([]); setError(''); setFileName(file.name); setBusy(true);
    try {
      if (!/\.(xlsx|xls|csv)$/i.test(file.name)) throw new Error('Choose an Excel (.xlsx / .xls) or CSV file.');
      if (file.size > 10 * 1024 * 1024) throw new Error('File must be smaller than 10 MB.');
      const XLSX = await import('xlsx');
      const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array', sheetRows: 5002, raw: true });
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      if (!sheet) throw new Error('The first worksheet is empty.');
      if (XLSX.utils.decode_range(sheet['!fullref'] || sheet['!ref'] || 'A1').e.r > 5000) throw new Error('The worksheet exceeds 5,000 rows. Split it into smaller files.');
      const data = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '', raw: false });
      const parsed = parseStatusRows(data);
      if (request === version.current) setRows(parsed);
    } catch (error) { if (request === version.current) setError((error as Error).message); }
    finally { if (request === version.current) setBusy(false); }
  }
  async function save() {
    const request = ++version.current;
    setBusy(true); setError('');
    try {
      const response = await fetch('/api/skus/status-import', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ companyId, items: rows }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || 'Status import failed.');
      if (request !== version.current) return;
      toast({ title: 'SKU statuses imported', description: `${body.updated} updated · ${body.unchanged} unchanged` });
      onSaved(); onOpenChange(false);
    } catch (error) { if (request === version.current) setError((error as Error).message); }
    finally { if (request === version.current) setBusy(false); }
  }
  return <Dialog open={open} onOpenChange={value => { if (!busy) onOpenChange(value); }}><DialogContent className="max-h-[85vh] max-w-3xl overflow-auto"><DialogHeader><DialogTitle>Bulk marketplace status import</DialogTitle><DialogDescription>Update Amazon and Flipkart listing statuses for existing SKUs in the selected company.</DialogDescription></DialogHeader>
    <div className="space-y-3 text-sm"><Button variant="outline" onClick={template} disabled={busy}>Download Excel template</Button><p>Fill <strong>sku_code</strong>, <strong>amazon_status</strong> and/or <strong>flipkart_status</strong>. Use Active / Inactive, Yes / No or 1 / 0. Blank cells keep the existing status; Unknown clears it to Not verified.</p><p className="text-muted-foreground">Use color when a SKU has multiple variants. Keep SKU codes as text to preserve leading zeros. Only the first worksheet is imported. Maximum 5,000 rows / 10 MB.</p>
      <Input key={`${open}-${companyId}`} aria-label="Status Excel file" type="file" accept=".xlsx,.xls,.csv" disabled={busy} onChange={event => { const file = event.target.files?.[0]; if (file) void read(file); event.target.value = ''; }} />
      {error && <p role="alert" className="text-destructive">{error}</p>}
      {!!rows.length && <><p>{fileName} · {rows.length} rows ready. Preview of first {Math.min(20, rows.length)} rows:</p><div className="overflow-x-auto rounded border"><table className="w-full text-left text-xs"><thead><tr>{['SKU', 'Color', 'Amazon', 'Flipkart'].map(label => <th key={label} className="p-2">{label}</th>)}</tr></thead><tbody>{rows.slice(0, 20).map((row, index) => <tr key={index} className="border-t"><td className="p-2">{row.sku_code}</td><td className="p-2">{row.color || 'Auto-match'}</td><td className="p-2">{row.amazon_status || 'Keep existing'}</td><td className="p-2">{row.flipkart_status || 'Keep existing'}</td></tr>)}</tbody></table></div></>}
      <p className="text-xs text-muted-foreground">Only listing statuses change. Missing, ambiguous or duplicate SKUs stop the entire import; prices and product details remain unchanged.</p><div className="flex justify-end gap-2"><Button variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>Cancel</Button><Button disabled={busy || !rows.length} onClick={save}>{busy ? 'Processing…' : 'Import statuses'}</Button></div>
    </div></DialogContent></Dialog>;
}

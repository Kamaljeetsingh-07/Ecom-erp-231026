'use client';
import { ErpMetric } from '@/components/erp-metric';

import { ChangeEvent, useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  FileText,
  Pencil,
  CheckCircle2,
  AlertCircle,
  Clock,
  Upload,
  FileSpreadsheet,
  XCircle,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { useApp } from '@/lib/app-context';
import { useSkus, formatDate } from '@/lib/hooks';
import { PLATFORMS } from '@/lib/platforms';
import { normalizeContentNewlines, splitContentLines } from '@/lib/content-lines';
import { toast } from '@/hooks/use-toast';
import {
  supabase,
  type Sku,
  type CmsContent,
  type CmsReview,
} from '@/lib/supabase';
import { hasPermission } from '@/lib/permissions';
import { canModule } from '@/lib/module-permissions';
import {
  DataGrid,
  type GridColumn,
} from '@/components/data-grid';
import { CmsEditorDialog } from '@/components/cms-editor-dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import {
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
} from '@/components/ui/tabs';

const reviewKey = (skuId: string, platform: string) => `${skuId}:${platform}`;

export default function CmsPage() {
  const { currentCompanyId, session } = useApp();
  const { skus, loading, refresh } = useSkus(currentCompanyId);

  const [globalFilter, setGlobalFilter] = useState('');
  const [activePlatform, setActivePlatform] = useState('amazon');
  const [reviewFilter, setReviewFilter] = useState<'all' | 'pending' | 'approved' | 'disapproved'>('all');
  const [cmsMap, setCmsMap] = useState<Record<string, Record<string, CmsContent>>>({});
  const [reviews, setReviews] = useState<Record<string, CmsReview>>({});
  const [reviewingSku, setReviewingSku] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingSku, setEditingSku] = useState<Sku | null>(null);
  
  // Import States & Refs
  const [importing, setImporting] = useState(false);
  const excelInputRef = useRef<HTMLInputElement>(null);

  const canEdit = hasPermission(session, 'edit_content');
  const canReview = canModule(session, 'cms', 'approve');

  const fetchCmsData = useCallback(async () => {
    if (!currentCompanyId) return;

    const { data } = await supabase
      .from('cms_content')
      .select('*')
      .eq('company_id', currentCompanyId);

    const { data: reviewData } = await supabase.from('cms_reviews').select('*').eq('company_id', currentCompanyId);
    const reviewMap: Record<string, CmsReview> = {};
    (reviewData as CmsReview[] | null)?.forEach((review) => { reviewMap[reviewKey(review.sku_id, review.platform)] = review; });
    setReviews(reviewMap);

    const map: Record<string, Record<string, CmsContent>> = {};

    (data as CmsContent[])?.forEach((c) => {
      if (!map[c.sku_id]) {
        map[c.sku_id] = {};
      }
      // CMS reads are newest first; keep that same record in the editor/grid.
      if (!map[c.sku_id][c.platform]) map[c.sku_id][c.platform] = c;
    });

    setCmsMap(map);
  }, [currentCompanyId]);

  const handleReview = async (sku: Sku, status: 'approved' | 'disapproved') => {
    if (!currentCompanyId || !canReview || reviewingSku) return;
    const remarks = status === 'disapproved' ? window.prompt('Disapproval reason (required):') : '';
    if (status === 'disapproved' && (remarks == null || !remarks.trim())) return;
    setReviewingSku(sku.id);
    try {
      const response = await fetch('/api/cms/review', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId: currentCompanyId, skuId: sku.id, platform: activePlatform, status, remarks }) });
      const result = await response.json();
      if (!response.ok || result.error) throw new Error(result.error || 'Could not save review.');
      setReviews((current) => ({ ...current, [reviewKey(sku.id, activePlatform)]: result.data }));
      toast({ title: status === 'approved' ? 'SKU content approved' : 'SKU content disapproved' });
    } catch (error) {
      toast({ title: 'Review failed', description: error instanceof Error ? error.message : 'Please try again.', variant: 'destructive' });
    } finally { setReviewingSku(null); }
  };

  useEffect(() => {
    fetchCmsData();
  }, [fetchCmsData]);

  const platformConfig = PLATFORMS.find((p) => p.key === activePlatform)!;

  const columns = useMemo<GridColumn<Sku>[]>(() => {
    const base: GridColumn<Sku>[] = [
      {
        id: 'sku_code',
        header: 'SKU Code',
        accessorKey: 'sku_code',
        frozen: true,
        size: 175,
        cell: (row) => {
          const review = reviews[reviewKey(row.id, activePlatform)];
          const status = review?.approval_status ?? 'pending';
          const badgeStyle = status === 'approved' ? 'border-green-200 dark:border-green-800 bg-green-50 dark:bg-green-950/50 text-green-700 dark:text-green-300'
            : status === 'disapproved' ? 'border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300'
            : 'border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300';
          return <div className="space-y-1 py-1">
            <span className="font-mono font-medium text-primary">{row.sku_code}</span>
            <div><Badge variant="outline" className={badgeStyle}>{status === 'approved' ? <CheckCircle2 className="mr-1 h-3 w-3" /> : status === 'disapproved' ? <XCircle className="mr-1 h-3 w-3" /> : <AlertCircle className="mr-1 h-3 w-3" />}{status === 'approved' ? 'Approved' : status === 'disapproved' ? 'Disapproved' : 'Pending approval'}</Badge></div>
            {review?.approval_remarks && <p className="max-w-[165px] truncate text-[11px] text-muted-foreground" title={review.approval_remarks}>{review.approval_remarks}</p>}
          </div>;
        },
      },
      { id: 'prayag_code', header: 'Prayag Code', accessorKey: 'prayag_code', size: 130 },
      { id: 'description', header: 'Description', accessorKey: 'description', size: 200 },
      { id: 'color', header: 'Color', accessorKey: 'color', size: 100 },
      { id: 'product_type', header: 'Type', accessorKey: 'product_type', size: 100 },
      { id: 'sub_type', header: 'Sub Type', accessorKey: 'sub_type', size: 100 },
      { id: 'product_series', header: 'Series', accessorKey: 'product_series', size: 100 },
      { id: 'product_segment', header: 'Segment', accessorKey: 'product_segment', size: 100 },
    ];

    platformConfig.fields.forEach((field) => {
      base.push({
        id: field.key,
        header: field.label,
        size: 180,
        accessorFn: (row) => {
          const cms = cmsMap[row.id]?.[activePlatform];
          const val = cms?.content?.[field.key];
          if (!val || (Array.isArray(val) && val.length === 0)) return '';
          return Array.isArray(val) ? val.filter(Boolean).join(', ') : String(val);
        },
          cell: (row) => {
          const cms = cmsMap[row.id]?.[activePlatform];
          const val = cms?.content?.[field.key];

          if (
            val === undefined || 
            val === null || 
            val === '' || 
            (Array.isArray(val) && val.length === 0)
          ) {
            return (
              <span className="text-muted-foreground/40">
                —
              </span>
            );
          }

          let display: string;

          // ✅ FIX: Dropdown values ko unke asil label se match karke dikhana
          if (field.type === 'select' && field.options) {
            const matchedOption = field.options.find(
              (opt) => opt.toLowerCase() === String(val).trim().toLowerCase()
            );
            // Agar option mila toh sahi format dikhao, warna jo raw data hai wahi dikha do
            display = matchedOption || String(val);
          } 
          else if (Array.isArray(val)) {
            display = val.filter(Boolean).join(', ');
          } 
          else if (field.type === 'multiline') {
            display = String(val).split('\n')[0] + (String(val).includes('\n') ? ' …' : '');
          } 
          else {
            display = String(val);
          }

          return (
            <span className="line-clamp-2 text-sm">
              {display}
            </span>
          );
        },
        exportValue: (row) => {
          const cms = cmsMap[row.id]?.[activePlatform];
          const val = cms?.content?.[field.key];
          if (!val || (Array.isArray(val) && val.length === 0)) return '';
          
          let strValue = Array.isArray(val) ? val.filter(Boolean).join('\n') : String(val);
          if (strValue.includes(',') || strValue.includes('\n') || strValue.includes('"')) {
            return `"${strValue.replace(/"/g, '""')}"`;
          }
          return strValue;
        },
      });
    });

    base.push({
      id: 'status',
      header: 'Status',
      size: 110,
      accessorFn: (row) => (cmsMap[row.id]?.[activePlatform] ? 'Done' : 'Pending'),
      cell: (row) => {
        const cms = cmsMap[row.id]?.[activePlatform];
        if (!cms) {
          return (
            <Badge variant="outline" className="text-muted-foreground">
              <AlertCircle className="mr-1 h-3 w-3" /> Pending
            </Badge>
          );
        }
        return (
          <Badge className="bg-success/10 text-success border-success/20">
            <CheckCircle2 className="mr-1 h-3 w-3" /> Done
          </Badge>
        );
      },
    });

    base.push({
      id: 'updated_at',
      header: 'Last Updated',
      size: 130,
      accessorFn: (row) => {
        const cms = cmsMap[row.id]?.[activePlatform];
        return cms ? formatDate(cms.updated_at) : '';
      },
      cell: (row) => {
        const cms = cmsMap[row.id]?.[activePlatform];
        return cms ? (
          <span className="text-xs text-muted-foreground">{formatDate(cms.updated_at)}</span>
        ) : '—';
      },
    });

    return base;
  }, [activePlatform, cmsMap, platformConfig, reviews]);

  const stats = useMemo(() => {
    const total = skus.length;
    const done = skus.filter((s) => cmsMap[s.id]?.[activePlatform]).length;
    const pending = total - done;
    return { total, done, pending };
  }, [skus, cmsMap, activePlatform]);

  const reviewCounts = useMemo(() => {
    const counts = { all: skus.length, pending: 0, approved: 0, disapproved: 0 };
    skus.forEach((sku) => {
      const status = reviews[reviewKey(sku.id, activePlatform)]?.approval_status ?? 'pending';
      counts[status]++;
    });
    return counts;
  }, [skus, reviews, activePlatform]);

  const filteredSkus = useMemo(() => skus.filter((sku) => {
    if (reviewFilter === 'all') return true;
    return (reviews[reviewKey(sku.id, activePlatform)]?.approval_status ?? 'pending') === reviewFilter;
  }), [skus, reviews, activePlatform, reviewFilter]);

  const handleSaved = async (record?: CmsContent) => {
    if (record) {
      if (record.company_id !== currentCompanyId) return;
      setCmsMap((previous) => ({
        ...previous,
        [record.sku_id]: { ...previous[record.sku_id], [record.platform]: record },
      }));
      const key = reviewKey(record.sku_id, record.platform);
      setReviews((previous) => previous[key]
        ? { ...previous, [key]: { ...previous[key], approval_status: 'pending', approval_remarks: null, reviewed_by: null, reviewed_at: null } }
        : previous);
      return;
    }
    await refresh();
    await fetchCmsData();
  };

  const handleRowClick = (row: Sku) => {
    if (!canEdit) return;
    setEditingSku(row);
    setEditorOpen(true);
  };

  // Import Export Logic
  const downloadImportTemplate = () => {
    const baseHeaders = ['SKU Code']; // Identifying key
    const platformHeaders = platformConfig.fields.map(f => f.label);
    const headers = [...baseHeaders, ...platformHeaders];
    
    const sheet = XLSX.utils.aoa_to_sheet([headers]);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, 'CMS Import Data');
    XLSX.writeFile(workbook, `cms-${activePlatform}-template.xlsx`);
  };

  const openImport = () => {
    if (excelInputRef.current) excelInputRef.current.click();
  };

  const importExcel = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !currentCompanyId) return;

    try {
      setImporting(true);
      const workbook = XLSX.read(await file.arrayBuffer(), { cellDates: true });
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '', raw: false });
      if (!rawRows.length) throw new Error('The excel sheet is empty');

      // Transform raw excel rows into mapped content based on platform config
      const formattedRows = rawRows.map(row => {
        // Find SKU Code dynamically ignoring spaces and case
        const skuCodeEntry = Object.entries(row).find(([k]) => k.toLowerCase().replace(/\s/g, '') === 'skucode');
        const skuCode = skuCodeEntry ? String(skuCodeEntry[1]).trim() : '';

        const content: Record<string, any> = {};
        platformConfig.fields.forEach(field => {
          const matchingKey = Object.keys(row).find(k => k.toLowerCase().trim() === field.label.toLowerCase().trim());
          if (matchingKey) {
            const val = String(row[matchingKey] || '').trim();
            if (field.type === 'repeater') {
              content[field.key] = splitContentLines(val);
            } else if (field.type === 'multiline') {
              content[field.key] = normalizeContentNewlines(val);
            } else {
              content[field.key] = val;
            }
          }
        });

        return { skuCode, content };
      }).filter(r => r.skuCode); // Remove empty rows without SKU code

      if (!formattedRows.length) throw new Error('Could not find valid SKU Codes in the file');

      const response = await fetch('/api/cms/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          companyId: currentCompanyId,
          platform: activePlatform,
          rows: formattedRows,
          userEmail: session?.email
        })
      });

      const result = await response.json();
      if (!response.ok || result.error) throw new Error(result.error || 'Excel import failed');

      toast({ title: `${result.data.imported} records imported successfully for ${platformConfig.label}` });
      await handleSaved(); // Refresh data
    } catch (error) {
      toast({ 
        title: 'Excel import failed', 
        description: error instanceof Error ? error.message : 'Please check the file and try again', 
        variant: 'destructive' 
      });
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-5">
      <input type="file" className="hidden" ref={excelInputRef} accept=".xlsx,.xls" onChange={importExcel} />

      <div>
        <h1 className="text-2xl font-bold tracking-tight">Content Management (CMS)</h1>
        <p className="text-sm text-muted-foreground">Platform-wise listing content. Identity fields auto-pull from SKU Master as read-only.</p>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatCard icon={FileText} label="Total SKUs" value={stats.total} accent="primary" />
        <StatCard icon={CheckCircle2} label="Content Done" value={stats.done} accent="success" />
        <StatCard icon={Clock} label="Pending" value={stats.pending} accent="warning" />
      </div>

      <Tabs value={activePlatform} onValueChange={setActivePlatform}>
        <div className="flex flex-col sm:flex-row justify-between sm:items-center mb-2 gap-4">
          <TabsList>
            {PLATFORMS.map((p) => (
              <TabsTrigger key={p.key} value={p.key} className="gap-2">
                {p.label}
                <Badge variant="secondary" className="ml-1 text-xs">
                  {skus.filter((s) => cmsMap[s.id]?.[p.key]).length}/{skus.length}
                </Badge>
              </TabsTrigger>
            ))}
          </TabsList>

          {/* Action Buttons */}
          {canEdit && (
            <div className="flex gap-2">
              <Button type="button" variant="outline" size="sm" onClick={downloadImportTemplate}>
                <FileSpreadsheet className="mr-1.5 h-4 w-4" /> Template
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={openImport} disabled={importing}>
                <Upload className="mr-1.5 h-4 w-4" /> {importing ? 'Importing...' : 'Import'}
              </Button>
            </div>
          )}
        </div>

        {canEdit && (
          <p className="mb-2 text-xs text-muted-foreground">
            Excel import: enter "No Changes" (or "No Chnages") to keep a field’s existing data. Blank cells clear the field. Separate bullet points, features and other list items with {'\\n'} or an in-cell line break (Alt+Enter). Commas and semicolons stay within the same item.
          </p>
        )}

        {PLATFORMS.map((p) => (
          <TabsContent key={p.key} value={p.key}>
            <Card>
              <CardContent className="p-4">
                <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Filter content by review status">
                  {([
                    ['all', 'All SKUs'],
                    ['pending', 'Pending approval'],
                    ['approved', 'Approved'],
                    ['disapproved', 'Disapproved'],
                  ] as const).map(([value, label]) => (
                    <Button key={value} size="sm" variant={reviewFilter === value ? 'default' : 'outline'}
                      aria-pressed={reviewFilter === value} onClick={() => setReviewFilter(value)}>
                      {label}<span className="ml-2 rounded bg-foreground/10 px-1.5 py-0.5 text-[11px] tabular-nums">{loading ? '—' : reviewCounts[value]}</span>
                    </Button>
                  ))}
                </div>
                {loading ? (
                  <div className="flex h-64 items-center justify-center text-muted-foreground">Loading…</div>
                ) : (
                  <DataGrid
                    data={filteredSkus}
                    columns={columns}
                    getRowId={(row) => row.id}
                    globalFilter={globalFilter}
                    onGlobalFilterChange={setGlobalFilter}
                    onRowClick={handleRowClick}
                    exportFilename={`cms_${activePlatform}_${new Date().toISOString().slice(0, 10)}.csv`}
                    rowActions={(row) => <div className="flex items-center gap-1">
                      {canEdit && <Button variant="ghost" size="icon" className="h-7 w-7" onClick={(e) => { e.stopPropagation(); setEditingSku(row); setEditorOpen(true); }}><Pencil className="h-3.5 w-3.5" /></Button>}
                      {canReview && <>
                        <Button variant="ghost" size="icon" className="h-7 w-7 text-green-700" title="Approve SKU content" disabled={!!reviewingSku} onClick={(e) => { e.stopPropagation(); void handleReview(row, 'approved'); }}><CheckCircle2 className="h-4 w-4" /></Button>
                        <Button variant="ghost" size="icon" className="h-7 w-7 text-red-700" title="Disapprove SKU content" disabled={!!reviewingSku} onClick={(e) => { e.stopPropagation(); void handleReview(row, 'disapproved'); }}><XCircle className="h-4 w-4" /></Button>
                      </>}
                    </div>}
                  />
                )}
              </CardContent>
            </Card>
          </TabsContent>
        ))}
      </Tabs>

      <CmsEditorDialog open={editorOpen} onOpenChange={setEditorOpen} sku={editingSku} platform={activePlatform} onSaved={handleSaved}
        onReviewUpdated={(review) => setReviews((current) => ({ ...current, [reviewKey(review.sku_id, review.platform)]: review }))} />
    </div>
  );
}

function StatCard({ icon: Icon, label, value, accent }: { icon: typeof FileText; label: string; value: number; accent: 'primary' | 'success' | 'warning'; }) {
  return <ErpMetric label={label} value={value} icon={<Icon />} tone={accent} />;
}

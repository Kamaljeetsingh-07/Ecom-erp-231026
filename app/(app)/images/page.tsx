'use client';
import { ErpMetric } from '@/components/erp-metric';
import { canModule } from '@/lib/module-permissions';

import { useState, useEffect, useMemo } from 'react';
import { Image as ImageIcon, AlertCircle, CheckCircle2, Camera, Edit, ShoppingCart, FileText, Sparkles, Download } from 'lucide-react';
import { useApp } from '@/lib/app-context';
import { useSkus } from '@/lib/hooks';
import { supabase, type Sku, type ImageRecord } from '@/lib/supabase';
import { DataGrid, type GridColumn } from '@/components/data-grid';
import { ImageViewerDialog } from '@/components/image-viewer-dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { toast } from '@/hooks/use-toast';

type ImageCounts = Record<string, { amazon: number; a_amazon: number;  raw_photo: number; total: number }>;
type ImageUrls = Record<string, { amazon: string[]; a_amazon: string[]; raw_photo: string[] }>;

type ImageContents = Record<string, string[]>; 
type AImageContents = Record<string, string[]>; 

type ApprovalCounts = { pending: number; approved: number; disapproved: number };

type ZipEntry = { name: string; data: Uint8Array };
const crc32 = (bytes: Uint8Array) => {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
};

function makeZip(entries: ZipEntry[]) {
  const encoder = new TextEncoder();
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  const put16 = (view: DataView, at: number, value: number) => view.setUint16(at, value, true);
  const put32 = (view: DataView, at: number, value: number) => view.setUint32(at, value, true);
  for (const entry of entries) {
    const name = encoder.encode(entry.name);
    const crc = crc32(entry.data);
    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    put32(lv, 0, 0x04034b50); put16(lv, 4, 20); put16(lv, 6, 0x0800); put16(lv, 8, 0);
    put32(lv, 14, crc); put32(lv, 18, entry.data.length); put32(lv, 22, entry.data.length);
    put16(lv, 26, name.length); local.set(name, 30);
    locals.push(local, entry.data);

    const central = new Uint8Array(46 + name.length);
    const cv = new DataView(central.buffer);
    put32(cv, 0, 0x02014b50); put16(cv, 4, 20); put16(cv, 6, 20); put16(cv, 8, 0x0800); put16(cv, 10, 0);
    put32(cv, 16, crc); put32(cv, 20, entry.data.length); put32(cv, 24, entry.data.length);
    put16(cv, 28, name.length); put32(cv, 42, offset); central.set(name, 46);
    centrals.push(central);
    offset += local.length + entry.data.length;
  }
  const centralSize = centrals.reduce((size, part) => size + part.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  put32(ev, 0, 0x06054b50); put16(ev, 8, entries.length); put16(ev, 10, entries.length);
  put32(ev, 12, centralSize); put32(ev, 16, offset);
  return new Blob([...locals, ...centrals, end], { type: 'application/zip' });
}

const safePathPart = (value: string) => value.replace(/[\\/:*?"<>|]/g, '_').trim() || 'SKU';
const approvalSummary = (counts?: ApprovalCounts, total = 0) => {
  if (!counts || counts.pending + counts.approved + counts.disapproved === 0) return total > 0 ? 'Approval not required' : 'No images';
  if (counts.disapproved > 0) return 'Needs changes';
  if (counts.pending > 0) return 'Needs approval';
  return 'All approved';
};

const stripHtml = (html: string) => (html ? html.replace(/<[^>]*>?/gm, '').trim() : '');

export default function ImagesPage() {
  const { currentCompanyId, currentRole, session } = useApp();
  const { skus, loading } = useSkus(currentCompanyId);
  const [globalFilter, setGlobalFilter] = useState('');
  const [activePlatform, setActivePlatform] = useState<'all' | 'amazon' | 'a_amazon' |  'raw_photo'>('all');
  
  const [imageCounts, setImageCounts] = useState<ImageCounts>({});
  const [approvalCounts, setApprovalCounts] = useState<Record<string, ApprovalCounts>>({});
  const [imageUrls, setImageUrls] = useState<ImageUrls>({});
  const [imageContents, setImageContents] = useState<ImageContents>({}); 
  const [aimageContents, setAImageContents] = useState<AImageContents>({}); 
  
  const [reviewFilter, setReviewFilter] = useState('all');
  const [imagesLoading, setImagesLoading] = useState(true);
  const [imagesError, setImagesError] = useState(false);

  const [viewerOpen, setViewerOpen] = useState(false);
  const [selectedSku, setSelectedSku] = useState<Sku | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [downloadPlatform, setDownloadPlatform] = useState<'amazon' | 'a_amazon' | 'raw_photo'>('amazon');
  const [selectedRows, setSelectedRows] = useState<Sku[]>([]);
  
  const [imagesVersion, setImagesVersion] = useState(0);

  const canEdit = canModule(session, 'images', 'edit');
  const isContentExec = currentRole === 'content_executive';

  useEffect(() => {
    if (!currentCompanyId) return;
    let cancelled = false;
    setImagesLoading(true);
    setImagesError(false);
    (async () => {
      try {
      const { data, error } = await supabase
        .from('images')
        .select('sku_id, platform, storage_path, image_content, aimage_content, approval_status')
        .eq('company_id', currentCompanyId);
      if (cancelled) return;
      if (error) throw new Error(error.message);
        
      const counts: ImageCounts = {};
      const approvals: typeof approvalCounts = {};
      const urls: ImageUrls = {};
      const contents: ImageContents = {};
      const acontents: AImageContents = {};

      (data as ImageRecord[])?.forEach((r) => {
        if (!counts[r.sku_id]) counts[r.sku_id] = { amazon: 0, a_amazon: 0, raw_photo: 0, total: 0 };
        
        const isPhysicalImage = ['amazon', 'a_amazon', 'raw_photo'].includes(r.platform);
        const requiresApproval = ['amazon', 'a_amazon'].includes(r.platform);

        if (r.platform in counts[r.sku_id]) {
          (counts[r.sku_id] as any)[r.platform]++;
        }
        
        if (isPhysicalImage) {
          counts[r.sku_id].total++;
        }
        if (requiresApproval) {
          approvals[r.sku_id] ??= { pending: 0, approved: 0, disapproved: 0 };
          approvals[r.sku_id][r.approval_status || 'pending']++;
        }
        
        if (!urls[r.sku_id]) urls[r.sku_id] = { amazon: [], a_amazon: [], raw_photo: [] };
        if (r.platform in urls[r.sku_id] && r.storage_path && r.storage_path !== 'text-content-only') {
          const publicUrl = supabase.storage.from('product-images').getPublicUrl(r.storage_path).data.publicUrl;
          (urls[r.sku_id] as any)[r.platform].push(publicUrl);
        }

        if (!contents[r.sku_id]) contents[r.sku_id] = [];
        if (r.image_content) {
          contents[r.sku_id].push(r.image_content);
        }

        if (!acontents[r.sku_id]) acontents[r.sku_id] = [];
        if (r.aimage_content) {
          acontents[r.sku_id].push(r.aimage_content);
        }
      });
      
      setImageCounts(counts);
      setApprovalCounts(approvals);
      setImageUrls(urls);
      setImageContents(contents);
      setAImageContents(acontents);
      } catch {
        if (!cancelled) setImagesError(true);
      } finally { if (!cancelled) setImagesLoading(false); }
    })();
    return () => { cancelled = true; };
  }, [currentCompanyId, imagesVersion]); 

  const handleImagesSaved = (record?: ImageRecord) => {
    if (record) {
      if (record.company_id !== currentCompanyId) return;
      if (record.platform === 'content') {
        setImageContents((previous) => ({ ...previous, [record.sku_id]: record.image_content ? [record.image_content] : [] }));
      } else if (record.platform === 'aimage_content') {
        setAImageContents((previous) => ({ ...previous, [record.sku_id]: record.aimage_content ? [record.aimage_content] : [] }));
      }
      return;
    }
    setImagesVersion((v) => v + 1); 
  };

  const filteredSkus = useMemo(() => skus.filter((sku) => {
    if (activePlatform !== 'all' && !(imageCounts[sku.id]?.[activePlatform] > 0)) return false;
    const counts = approvalCounts[sku.id];
    if (reviewFilter === 'action') return !!counts && counts.pending + counts.disapproved > 0;
    if (reviewFilter === 'pending') return (counts?.pending ?? 0) > 0;
    if (reviewFilter === 'disapproved') return (counts?.disapproved ?? 0) > 0;
    if (reviewFilter === 'approved') return approvalSummary(counts, imageCounts[sku.id]?.total ?? 0) === 'All approved';
    if (reviewFilter === 'missing') return approvalSummary(counts, imageCounts[sku.id]?.total ?? 0) === 'No images';
    return true;
  }), [skus, activePlatform, imageCounts, approvalCounts, reviewFilter]);

  const columns = useMemo<GridColumn<Sku>[]>(() => [
    {
      id: 'sku_code',
      header: 'SKU Code',
      accessorKey: 'sku_code',
      frozen: true,
      size: 230,
      cell: (row) => {
        const counts = approvalCounts[row.id];
        const label = approvalSummary(counts, imageCounts[row.id]?.total ?? 0);
        const color = label === 'Needs changes' ? 'border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300'
          : label === 'Needs approval' ? 'border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300'
          : label === 'All approved' ? 'border-green-200 dark:border-green-800 bg-green-50 dark:bg-green-950/50 text-green-700 dark:text-green-300' : 'text-muted-foreground';
        return <div className="space-y-1 py-1">
          <span className="font-mono font-medium text-primary">{row.sku_code}</span>
          <div><Badge variant="outline" className={color}>
            {label === 'All approved' ? <CheckCircle2 className="mr-1 h-3 w-3" /> : <AlertCircle className="mr-1 h-3 w-3" />}{label}
          </Badge></div>
          {!!counts && counts.pending + counts.disapproved > 0 && <p className="text-[11px] text-muted-foreground">
            {counts.pending} pending · {counts.disapproved} disapproved
          </p>}
        </div>;
      },
    },
    { id: 'prayag_code', header: 'Prayag Code', accessorKey: 'prayag_code', size: 130 },
    { id: 'description', header: 'Description', accessorKey: 'description', size: 200 },
    { id: 'product_type', header: 'Type', accessorKey: 'product_type', size: 100 },
    { id: 'sub_type', header: 'Sub Type', accessorKey: 'sub_type', size: 100 },
    { id: 'product_series', header: 'Series', accessorKey: 'product_series', size: 100 },
    { id: 'product_segment', header: 'Segment', accessorKey: 'product_segment', size: 100 },
    {
      id: 'image_content',
      header: 'Image Content',
      size: 200,
      accessorFn: (row) => (imageContents[row.id] || []).map(stripHtml).join(' | '),
      cell: (row) => {
        const skuContents = (imageContents[row.id] || []).map(stripHtml);
        const displayContent = skuContents.length > 0 ? skuContents.join(' | ') : '';
        return (
          <div className="truncate max-w-[200px]" title={displayContent}>
            {displayContent ? (
              <span>{displayContent}</span>
            ) : (
              <span className="text-muted-foreground italic text-xs">No content</span>
            )}
          </div>
        );
      },
      exportValue: (row) => (imageContents[row.id] || []).map(stripHtml).join(' | '),
    },
    {
      id: 'aimage_content',
      header: 'A+ Image Content',
      size: 200,
      accessorFn: (row) => (aimageContents[row.id] || []).map(stripHtml).join(' | '),
      cell: (row) => {
        const skuContents = (aimageContents[row.id] || []).map(stripHtml);
        const displayContent = skuContents.length > 0 ? skuContents.join(' | ') : '';
        return (
          <div className="truncate max-w-[200px]" title={displayContent}>
            {displayContent ? (
              <span>{displayContent}</span>
            ) : (
              <span className="text-muted-foreground italic text-xs">No content</span>
            )}
          </div>
        );
      },
      exportValue: (row) => (aimageContents[row.id] || []).map(stripHtml).join(' | '),
    },
    {
      id: 'amazon_count',
      header: 'Amazon',
      size: 80,
      accessorFn: (row) => imageCounts[row.id]?.amazon ?? 0,
      cell: (row) => {
        const c = imageCounts[row.id]?.amazon ?? 0;
        return <Badge variant={c > 0 ? 'default' : 'outline'} className={c > 0 ? 'bg-amber-100 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300' : 'text-muted-foreground'}>{c}</Badge>;
      },
      exportValue: (row) => imageCounts[row.id]?.amazon ?? 0,
    },
    {
      id: 'a_amazon_count',
      header: 'A+ Amazon',
      size: 80,
      accessorFn: (row) => imageCounts[row.id]?.a_amazon ?? 0,
      cell: (row) => {
        const c = imageCounts[row.id]?.a_amazon ?? 0;
        return <Badge variant={c > 0 ? 'default' : 'outline'} className={c > 0 ? 'bg-amber-100 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300' : 'text-muted-foreground'}>{c}</Badge>;
      },
      exportValue: (row) => imageCounts[row.id]?.a_amazon ?? 0,
    },
    {
      id: 'raw_photo_count',
      header: 'Raw Photo',
      size: 80,
      accessorFn: (row) => imageCounts[row.id]?.raw_photo ?? 0,
      cell: (row) => {
        const c = imageCounts[row.id]?.raw_photo ?? 0;
        return <Badge variant={c > 0 ? 'default' : 'outline'} className={c > 0 ? 'bg-emerald-100 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300' : 'text-muted-foreground'}>{c}</Badge>;
      },
      exportValue: (row) => imageCounts[row.id]?.raw_photo ?? 0,
    },
    {
      id: 'total_count',
      header: 'Total',
      size: 80,
      accessorFn: (row) => imageCounts[row.id]?.total ?? 0,
      cell: (row) => <span className="font-bold">{imageCounts[row.id]?.total ?? 0}</span>,
      exportValue: (row) => imageCounts[row.id]?.total ?? 0,
    },
    {
      id: 'status',
      header: 'Status',
      size: 110,
      accessorFn: (row) => approvalSummary(approvalCounts[row.id], imageCounts[row.id]?.total ?? 0),
      cell: (row) => <span>{approvalSummary(approvalCounts[row.id], imageCounts[row.id]?.total ?? 0)}</span>,
      exportValue: (row) => approvalSummary(approvalCounts[row.id], imageCounts[row.id]?.total ?? 0),
    },
    ...(['pending', 'approved', 'disapproved'] as const).map((status): GridColumn<Sku> => ({
      id: `approval_${status}`,
      header: status === 'pending' ? 'Pending Approval' : status === 'approved' ? 'Approved' : 'Disapproved',
      accessorFn: (row) => approvalCounts[row.id]?.[status] ?? 0,
      cell: (row) => <span>{approvalCounts[row.id]?.[status] ?? 0}</span>,
      exportValue: (row) => approvalCounts[row.id]?.[status] ?? 0,
    })),
  ], [imageCounts, imageContents, aimageContents, approvalCounts]);

  const exportImagesCSV = (rows: Sku[]) => {
    const platforms = ['amazon', 'a_amazon', 'raw_photo'] as const;

    const maxPerPlatform: Record<string, number> = { amazon: 0, a_amazon: 0,raw_photo: 0 };
    rows.forEach((row) => {
      platforms.forEach((p) => {
        const cnt = imageUrls[row.id]?.[p]?.length ?? 0;
        if (cnt > maxPerPlatform[p]) maxPerPlatform[p] = cnt;
      });
    });

    const baseHeaders = [
      'SKU Code', 'Prayag Code', 'Description', 'Image Content', 'A+ Image Content', 'Product Type', 'Series', 'Segment',
      'Amazon Count', 'A+ Amazon Count', 'Raw Photo Count', 'Total Count', 'Status',
      'Pending Approval', 'Approved', 'Disapproved',
    ];
    const platformLabels: Record<string, string> = { amazon: 'Amazon', a_amazon: 'A+ Amazon',  raw_photo: 'Raw Photo' };
    
    platforms.forEach((p) => {
      for (let i = 1; i <= maxPerPlatform[p]; i++) {
        baseHeaders.push(`${platformLabels[p]} Image ${i}`);
      }
    });

    const csvRows = rows.map((row) => {
      const counts = imageCounts[row.id] ?? { amazon: 0, a_amazon: 0, raw_photo: 0, total: 0 };
      const status = approvalSummary(approvalCounts[row.id], imageCounts[row.id]?.total ?? 0);
      const skuContent = (imageContents[row.id] || []).map(stripHtml).join(' | ');
      const a_skuContent = (aimageContents[row.id] || []).map(stripHtml).join(' | ');
      
      const cells: (string | number)[] = [
        row.sku_code, row.prayag_code ?? '', row.description ?? '', skuContent, a_skuContent,
        row.product_type ?? '', row.product_series ?? '', row.product_segment ?? '',
        counts.amazon, counts.a_amazon,  counts.raw_photo, counts.total, status,
        approvalCounts[row.id]?.pending ?? 0, approvalCounts[row.id]?.approved ?? 0, approvalCounts[row.id]?.disapproved ?? 0,
      ];
      
      platforms.forEach((p) => {
        const urls = imageUrls[row.id]?.[p] ?? [];
        for (let i = 0; i < maxPerPlatform[p]; i++) {
          cells.push(urls[i] ?? '');
        }
      });
      return cells.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',');
    });

    return [baseHeaders.map((h) => `"${h}"`).join(','), ...csvRows].join('\n');
  };

  const stats = useMemo(() => {
    const total = skus.length;
    const withAmazonImages = skus.filter((s) => (imageCounts[s.id]?.amazon ?? 0) > 0).length;
    const withRawPhotos = skus.filter((s) => (imageCounts[s.id]?.raw_photo ?? 0) > 0).length;
    const totalImages = Object.values(imageCounts).reduce((a, c) => a + c.total, 0);

    const imageContentsCount = skus.filter(
      (s) => (imageContents[s.id]?.length ?? 0) > 0
    ).length;
    const aimageContentsCount = skus.filter(
      (s) => (aimageContents[s.id]?.length ?? 0) > 0
    ).length;

    return { 
      total, 
      withAmazonImages, 
      withRawPhotos, 
      totalImages, 
      imageContentsCount, 
      aimageContentsCount 
    };
  }, [skus, imageCounts, imageContents, aimageContents]);

  const reviewCounts = useMemo(() => {
    const counts = { all: 0, action: 0, pending: 0, disapproved: 0, approved: 0, missing: 0 };
    for (const sku of skus) {
      if (activePlatform !== 'all' && !(imageCounts[sku.id]?.[activePlatform] > 0)) continue;
      counts.all++;
      const review = approvalCounts[sku.id];
      if ((review?.pending ?? 0) > 0) counts.pending++;
      if ((review?.disapproved ?? 0) > 0) counts.disapproved++;
      if ((review?.pending ?? 0) + (review?.disapproved ?? 0) > 0) counts.action++;
      const status = approvalSummary(review, imageCounts[sku.id]?.total ?? 0);
      if (status === 'All approved') counts.approved++;
      if (status === 'No images') counts.missing++;
    }
    return counts;
  }, [skus, activePlatform, imageCounts, approvalCounts]);

  const downloadSelectedImages = async () => {
    if (!currentCompanyId || !selectedRows.length) return;
    setDownloading(true);
    try {
      const selectedIds = selectedRows.map((row) => row.id);
      const { data, error } = await supabase.from('images')
        .select('sku_id, platform, storage_path')
        .eq('company_id', currentCompanyId);
      if (error) throw error;
      const skuById = new Map(selectedRows.map((row) => [row.id, row]));
      const images = ((data ?? []) as Pick<ImageRecord, 'sku_id' | 'platform' | 'storage_path'>[])
        .filter((image) => selectedIds.includes(image.sku_id) && image.platform === downloadPlatform && image.storage_path && image.storage_path !== 'text-content-only');
      if (!images.length) {
        toast({ title: 'No images found', description: 'The selected SKUs do not have downloadable images.' });
        return;
      }
      const entries: ZipEntry[] = [];
      for (const image of images) {
        const sku = skuById.get(image.sku_id);
        if (!sku) continue;
        const response = await fetch(supabase.storage.from('product-images').getPublicUrl(image.storage_path).data.publicUrl);
        if (!response.ok) throw new Error(`Could not download an image for ${sku.sku_code}`);
        const originalName = image.storage_path.split('/').pop() || `${image.platform}.jpg`;
        entries.push({
          name: `${safePathPart(sku.sku_code)}/${safePathPart(image.platform)}/${safePathPart(originalName)}`,
          data: new Uint8Array(await response.arrayBuffer()),
        });
      }
      const url = URL.createObjectURL(makeZip(entries));
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `sku-images-${downloadPlatform}-${new Date().toISOString().slice(0, 10)}.zip`;
      anchor.click();
      URL.revokeObjectURL(url);
      toast({ title: 'Images downloaded', description: `${entries.length} image${entries.length === 1 ? '' : 's'} from ${selectedRows.length} selected SKU(s).` });
    } catch (error) {
      toast({ title: 'Download failed', description: error instanceof Error ? error.message : 'Could not download selected images.', variant: 'destructive' });
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Image Management</h1>
        <p className="text-sm text-muted-foreground">
          Platform-wise image sets per SKU.
        </p>
      </div>

      {/* Image and content summary */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-3 lg:grid-cols-5">

        <StatCard icon={ImageIcon} label="Total Images" value={stats.totalImages} accent="primary" />
        <StatCard icon={ShoppingCart} label="SKU w/ Amazon" value={stats.withAmazonImages} accent="warning" />
        <StatCard icon={CheckCircle2} label="SKU w/ Raw Photo" value={stats.withRawPhotos} accent="success" />
        <StatCard icon={FileText} label="Image Content" value={stats.imageContentsCount} accent="success" />
        <StatCard icon={Sparkles} label="A+ Content" value={stats.aimageContentsCount} accent="success" />
      </div>

      <Tabs value={activePlatform} onValueChange={(v) => setActivePlatform(v as any)}>
        <TabsList>
          <TabsTrigger value="all">All</TabsTrigger>
          <TabsTrigger value="amazon">Amazon</TabsTrigger>
          <TabsTrigger value="a_amazon">A+ Amazon</TabsTrigger>
          <TabsTrigger value="raw_photo">Raw Photo</TabsTrigger>
        </TabsList>
        <TabsContent value={activePlatform}>
          <Card>
            <CardContent className="p-4">
              <div className="mb-4 space-y-2">
                <div className="flex flex-wrap gap-2" role="group" aria-label="Filter SKUs by image review status">
                  {([
                    ['all', 'All SKUs'], ['action', 'Needs action'], ['pending', 'Pending approval'],
                    ['disapproved', 'Needs changes'], ['approved', 'All approved'], ['missing', 'No images'],
                  ] as const).map(([value, label]) => (
                    <Button key={value} size="sm" variant={reviewFilter === value ? 'default' : 'outline'}
                      aria-pressed={reviewFilter === value} onClick={() => setReviewFilter(value)}>
                      {label}<span className="ml-2 rounded bg-foreground/10 px-1.5 py-0.5 text-[11px] tabular-nums">{loading || imagesLoading || imagesError ? '—' : reviewCounts[value]}</span>
                    </Button>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground">Counts show SKUs in the selected platform. Review covers Amazon and A+ images; raw photos do not require approval.</p>
              </div>
              {imagesError ? <div className="flex items-center gap-3 py-8 text-sm" role="alert">Could not load image review status.<Button variant="outline" size="sm" onClick={() => setImagesVersion((version) => version + 1)}>Retry</Button></div> : loading || imagesLoading ? (
                <div className="flex h-64 items-center justify-center text-muted-foreground">Loading…</div>
              ) : (
                <DataGrid
                  data={filteredSkus}
                  columns={columns}
                  getRowId={(row) => row.id}
                  globalFilter={globalFilter}
                  onGlobalFilterChange={setGlobalFilter}
                  exportFilename={`images_${activePlatform}_${new Date().toISOString().slice(0,10)}.csv`}
                  customExport={exportImagesCSV}
                  onSelectionChange={setSelectedRows}
                  toolbarActions={selectedRows.length > 0 ? (
                    <div className="flex items-center gap-2">
                      <label htmlFor="image-download-platform" className="sr-only">Choose image platform to download</label>
                      <select
                        id="image-download-platform"
                        aria-label="Choose image platform to download"
                        className="h-9 rounded-md border border-input bg-background px-3 text-sm"
                        value={downloadPlatform}
                        onChange={(event) => setDownloadPlatform(event.target.value as typeof downloadPlatform)}
                        disabled={downloading}
                      >
                        <option value="amazon">Amazon</option>
                        <option value="a_amazon">A+ Amazon</option>
                        <option value="raw_photo">Raw Photo</option>
                      </select>
                      <Button size="sm" onClick={downloadSelectedImages} disabled={downloading || imagesLoading}>
                        <Download className="mr-2 h-4 w-4" />{downloading ? 'Preparing ZIP…' : `Download ${selectedRows.length}`}
                      </Button>
                    </div>
                  ) : null}
                  onRowClick={(row) => { setSelectedSku(row); setViewerOpen(true); }}
                  rowActions={(row) => (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7"
                      onClick={(e) => { e.stopPropagation(); setSelectedSku(row); setViewerOpen(true); }}
                    >
                      {isContentExec ? (
                        <>
                          <Edit className="mr-1 h-3.5 w-3.5" />
                          Content
                        </>
                      ) : (
                        <>
                          <Camera className="mr-1 h-3.5 w-3.5" />
                          Manage
                        </>
                      )}
                    </Button>
                  )}
                />
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <ImageViewerDialog
        open={viewerOpen}
        onOpenChange={setViewerOpen}
        sku={selectedSku}
        onSaved={handleImagesSaved} 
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
  icon: typeof ImageIcon;
  label: string;
  value: number;
  accent: 'primary' | 'success' | 'warning';
}) {
  return <ErpMetric label={label} value={value} icon={<Icon />} tone={accent} />;
}

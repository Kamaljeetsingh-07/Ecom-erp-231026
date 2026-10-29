'use client';
import { useContentAutosave } from '@/lib/use-content-autosave';
import { saveContentRecord } from '@/lib/save-content';
import { canModule } from '@/lib/module-permissions';

import { useState, useEffect, useCallback, useRef } from 'react';
import { 
  Upload, Trash2, X, Image as ImageIcon, Loader2, UploadCloud, FileText, Download,
  Bold, Italic, Underline, List, ListOrdered, RemoveFormatting, ExternalLink
} from 'lucide-react';
import { supabase, type Sku, type ImageRecord } from '@/lib/supabase';
import { IMAGE_PLATFORMS } from '@/lib/platforms';
import { useApp } from '@/lib/app-context';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { toast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';

type Props = {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  sku: Sku | null;
  onSaved: (record?: ImageRecord) => void;
};

// ==========================================
// CUSTOM RICH TEXT EDITOR (Word to HTML)
// ==========================================
function RichTextEditor({ 
  value, 
  onChange, 
  maxLength,
  disabled = false
}: { 
  value: string; 
  onChange: (val: string) => void; 
  maxLength?: number; 
  disabled?: boolean;
}) {
  const editorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (editorRef.current && value !== editorRef.current.innerHTML) {
      // Set to empty paragraph tag by default if empty
      editorRef.current.innerHTML = value || '<p><br></p>';
    }
  }, [value]);

  // Force paragraph mode on focus
  const handleFocus = () => {
    document.execCommand('defaultParagraphSeparator', false, 'p');
  };

  // Enforce strictly <p> tag on Enter
  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter') {
      document.execCommand('formatBlock', false, 'p');
    }
  };

  // Strip colors and fonts on paste (Only Plain Text)
  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault();
    const text = e.clipboardData.getData('text/plain');
    document.execCommand('insertText', false, text);
  };

  const handleInput = (e: React.FormEvent<HTMLDivElement>) => {
    let html = e.currentTarget.innerHTML;
    
    // Convert hidden browser divs to p tags
    html = html.replace(/<div/gi, '<p').replace(/<\/div>/gi, '</p>');
    
    onChange(html);
  };

  const executeCommand = (e: React.MouseEvent, command: string) => {
    e.preventDefault(); 
    if (disabled) return;
    document.execCommand(command, false, '');
    if (editorRef.current) {
      editorRef.current.focus();
      handleInput({ currentTarget: editorRef.current } as React.FormEvent<HTMLDivElement>);
    }
  };

  return (
    <div className={cn("border rounded-md overflow-hidden bg-background flex flex-col flex-1 min-h-0", disabled && "opacity-70 bg-muted/50")}>
      {/* TOOLBAR */}
      <div className="flex flex-wrap gap-1 border-b p-1 bg-muted/50">
        <Button type="button" variant="ghost" size="sm" className="h-8 w-8 p-0" onMouseDown={(e) => executeCommand(e, 'bold')} title="Bold" disabled={disabled}>
          <Bold className="h-4 w-4" />
        </Button>
        <Button type="button" variant="ghost" size="sm" className="h-8 w-8 p-0" onMouseDown={(e) => executeCommand(e, 'italic')} title="Italic" disabled={disabled}>
          <Italic className="h-4 w-4" />
        </Button>
        <Button type="button" variant="ghost" size="sm" className="h-8 w-8 p-0" onMouseDown={(e) => executeCommand(e, 'underline')} title="Underline" disabled={disabled}>
          <Underline className="h-4 w-4" />
        </Button>
        <div className="w-[1px] bg-border my-1 mx-1" />
        <Button type="button" variant="ghost" size="sm" className="h-8 w-8 p-0" onMouseDown={(e) => executeCommand(e, 'insertUnorderedList')} title="Bullet List" disabled={disabled}>
          <List className="h-4 w-4" />
        </Button>
        <Button type="button" variant="ghost" size="sm" className="h-8 w-8 p-0" onMouseDown={(e) => executeCommand(e, 'insertOrderedList')} title="Numbered List" disabled={disabled}>
          <ListOrdered className="h-4 w-4" />
        </Button>
        <div className="w-[1px] bg-border my-1 mx-1" />
        <Button type="button" variant="ghost" size="sm" className="h-8 w-8 p-0 text-destructive hover:text-destructive" onMouseDown={(e) => executeCommand(e, 'removeFormat')} title="Clear Formatting" disabled={disabled}>
          <RemoveFormatting className="h-4 w-4" />
        </Button>
      </div>
      
      {/* EDITING AREA */}
      <div
        ref={editorRef}
        contentEditable={!disabled}
        onFocus={handleFocus}
        onKeyDown={handleKeyDown}
        onPaste={handlePaste}
        onInput={handleInput}
        onBlur={handleInput}
        className="flex-1 min-h-0 overflow-y-auto p-4 text-sm focus:outline-none 
                   [&_ul]:list-disc [&_ul]:ml-6 [&_ol]:list-decimal [&_ol]:ml-6 [&_p]:mb-3 [&_b]:font-bold [&_i]:italic [&_u]:underline"
      />
      
      {/* CHARACTER COUNT */}
      {maxLength && (
        <div className={`text-xs text-right p-1.5 px-3 font-medium bg-muted/20 border-t ${value.length >= maxLength ? 'text-destructive' : 'text-muted-foreground'}`}>
          {value.length} / {maxLength} (Includes HTML Tags)
        </div>
      )}
    </div>
  );
}
// ==========================================

export function ImageViewerDialog(props: Props) {
  const { currentCompanyId, session } = useApp();
  if (!props.open || !props.sku) return null;
  return <ImageViewerSession key={`${session?.userId}:${currentCompanyId}:${props.sku.id}`} {...props} />;
}

function formatIndiaDateTime(value: string) {
  const raw = value?.trim();
  if (!raw) return value;

  // Supabase/Postgres timestamps can sometimes arrive without an explicit
  // timezone suffix. Treat those values as UTC before converting to IST.
  const hasTimezone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw);
  const normalized = hasTimezone
    ? raw
    : `${raw.replace(' ', 'T')}Z`;

  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return value;

  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  }).format(date);
}

function ImageViewerSession({ open, onOpenChange, sku, onSaved }: Props) {
  const { currentCompanyId, session, currentRole } = useApp();
  const skuId = sku?.id;
  const [images, setImages] = useState<ImageRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const initialized = useRef(false);
  const [activePlatform, setActivePlatform] = useState<'amazon' | 'a_amazon'| 'raw_photo' | 'content' | 'aimage_content'>('amazon');
  const [uploading, setUploading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [remarks, setRemarks] = useState('');
  const dragCounter = useRef(0);

  const [textContent, setTextContent] = useState('');
  const [aTextContent, setATextContent] = useState('');
  
  const canEditImages = canModule(session, 'images', 'edit');
  // Text Content / A+ Content requires CMS edit access as well as image access.
  const canEditContentText = canEditImages && canModule(session, 'cms', 'edit');
  const canApprove = canModule(session, 'images', 'approve');
  const canDelete = canModule(session, 'images', 'delete');
  const visibleImagePlatforms = IMAGE_PLATFORMS.filter((p) => p.key !== 'flipkart');
  const saveText = (platform: 'content' | 'aimage_content') => async (value: string) => {
    if (!currentCompanyId || !sku || !canEditContentText) throw new Error('Permission denied');
    const saved = await saveContentRecord('images', currentCompanyId, sku.id, platform, {
      [platform === 'content' ? 'image_content' : 'aimage_content']: value,
      storage_path: 'text-content-only', uploaded_by: session?.fullName,
    });
    onSaved(saved.record as ImageRecord);
  };
  const draftKey = `image-draft:${session?.userId}:${currentCompanyId}:${sku?.id}`;
  const textAutosave = useContentAutosave<string>(draftKey + ':content', saveText('content'));
  const aTextAutosave = useContentAutosave<string>(draftKey + ':aimage_content', saveText('aimage_content'));
  const activeAutosave = activePlatform === 'aimage_content' ? aTextAutosave : textAutosave;
  const savingContent = activeAutosave.status === 'saving';
  const close = () => {
    void textAutosave.controller.flush();
    void aTextAutosave.controller.flush();
    onOpenChange(false);
  };

  const loadImages = useCallback(async (isCancelled: () => boolean) => {
    if (!skuId) return;
    setLoading(true);
    try {
    const { data, error } = await supabase
      .from('images')
      .select('*')
      .eq('company_id', currentCompanyId)
      .eq('sku_id', skuId)
      .order('sort_order');
    if (isCancelled()) return;
    if (error) throw new Error(error.message);
    
    const fetchedImages = (data as ImageRecord[]) || [];
    setImages(fetchedImages);
    
    // Image refreshes must never replace text being edited or awaiting a save.
    if (!initialized.current) {
      const text = fetchedImages.find((img) => img.platform === 'content')?.image_content || '';
      const aText = fetchedImages.find((img) => img.platform === 'aimage_content')?.aimage_content || '';
      setTextContent(canEditContentText ? textAutosave.controller.restore(text) : text);
      setATextContent(canEditContentText ? aTextAutosave.controller.restore(aText) : aText);
      initialized.current = true;
    }
    setLoadError(false);
    } catch { if (!isCancelled()) setLoadError(true); }
    finally { if (!isCancelled()) setLoading(false); }
  }, [skuId, currentCompanyId, canEditContentText, textAutosave.controller, aTextAutosave.controller]);

  useEffect(() => {
    let cancelled = false;
    if (skuId && open) void loadImages(() => cancelled);
    return () => { cancelled = true; };
  }, [skuId, open, loadImages, refreshKey]);

  const handleDownload = async (url: string, fileName: string) => {
    try {
      const res = await fetch(url);
      const blob = await res.blob();
      const blobUrl = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = fileName || 'image.jpg';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(blobUrl);
    } catch (err) {
      toast({ title: 'Download failed', variant: 'destructive' });
    }
  };

  const triggerRefresh = useCallback(() => {
    setRefreshKey((k) => k + 1);
    onSaved();
  }, [onSaved]);

  if (!sku) return null;

  const handleReview = async (img: ImageRecord, status: 'approved' | 'disapproved') => {

    if (img.platform === 'raw_photo' ) return;
    if (!canApprove || reviewingId) return;
    if (status === 'disapproved' && !remarks.trim()) {
      toast({ title: 'Please enter disapproval remarks', variant: 'destructive' });
      return;
    }
    setReviewingId(img.id);
    try {
      const response = await fetch('/api/images/review', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId: currentCompanyId, imageId: img.id, status, remarks: status === 'disapproved' ? remarks : '' }),
      });
      const result = await response.json();
      if (!response.ok || result.error) throw new Error(result.error || 'Review could not be saved.');
      setImages((previous) => previous.map((image) => image.id === img.id ? result.data : image));
      setRejectingId(null);
      setRemarks('');
      onSaved();
      toast({ title: status === 'approved' ? 'Image approved' : 'Image disapproved' });
    } catch (error: any) {
      toast({ title: 'Review failed', description: error.message, variant: 'destructive' });
    } finally { setReviewingId(null); }
  };

  const handleUpload = async (files: FileList | File[]) => {
    // Prevent upload on BOTH text tabs
    if (!canEditImages || !currentCompanyId || !sku || activePlatform === 'content' || activePlatform === 'aimage_content') return;
    const fileArr = Array.from(files);
    if (fileArr.length === 0) return;

    setUploading(true);
    try {
      const { count } = await supabase
        .from('images')
        .select('*', { count: 'exact', head: true })
        .eq('sku_id', sku.id)
        .eq('platform', activePlatform);

      const baseSort = count ?? images.length;

      for (let i = 0; i < fileArr.length; i++) {
        const file = fileArr[i];
        const ext = file.name.split('.').pop();
        const path = `${currentCompanyId}/${sku.sku_code}/${activePlatform}/${Date.now()}-${i}.${ext}`;
        const { error: upErr } = await supabase.storage
          .from('product-images')
          .upload(path, file, { cacheControl: '3600', upsert: false });
        if (upErr) throw upErr;

        const { error: dbErr } = await supabase.from('images').insert({
          sku_id: sku.id,
          company_id: currentCompanyId,
          platform: activePlatform,
          storage_path: path,
          file_name: file.name,
          file_size: file.size,
          mime_type: file.type,
          sort_order: baseSort + i,
          uploaded_by: session?.fullName,
        });
        if (dbErr) throw dbErr;
      }
      toast({ title: `${fileArr.length} image(s) uploaded to ${activePlatform}` });
      triggerRefresh();
    } catch (err: any) {
      toast({ title: 'Upload failed', description: err.message, variant: 'destructive' });
    } finally {
      setUploading(false);
    }
  };

  const handleSaveContent = async () => {
    if (!canEditContentText || !initialized.current) return;
    await activeAutosave.controller.flush();
  };

  const handleDelete = async (img: ImageRecord) => {
    if (!canDelete) return;
    try {
      const { error } = await supabase.from('images').delete().eq('id', img.id);
      if (error) throw error;
      triggerRefresh();
      if (img.storage_path && img.storage_path !== 'text-content-only') {
        const { error: storageError } = await supabase.storage.from('product-images').remove([img.storage_path]);
        if (storageError) throw storageError;
      }
      toast({ title: 'Image deleted' });
    } catch (err: any) {
      toast({ title: 'Delete failed', description: err.message, variant: 'destructive' });
    }
  };

  // Prevent drag and drop on both content tabs
  const isTextTab = activePlatform === 'content' || activePlatform === 'aimage_content';

  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault(); e.stopPropagation();
    if (isTextTab) return; 
    dragCounter.current += 1;
    if (e.dataTransfer.items && e.dataTransfer.items.length > 0) setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault(); e.stopPropagation();
    if (isTextTab) return;
    dragCounter.current -= 1;
    if (dragCounter.current === 0) setIsDragging(false);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault(); e.stopPropagation();
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault(); e.stopPropagation();
    if (isTextTab) return;
    dragCounter.current = 0;
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleUpload(e.dataTransfer.files);
      e.dataTransfer.clearData();
    }
  };

  const filtered = images.filter((img) => img.platform === activePlatform);

  // Sirf physical images hi count mein aani chahiye
  const physicalImages = images.filter((i) => i.platform !== 'content' && i.platform !== 'aimage_content');
  
  const counts = {
    amazon: physicalImages.filter((i) => i.platform === 'amazon').length,
    a_amazon: physicalImages.filter((i) => i.platform === 'a_amazon').length,
    raw_photo: physicalImages.filter((i) => i.platform === 'raw_photo').length,
  };

  return (
    <Dialog open={open} onOpenChange={(value) => value ? onOpenChange(true) : close()}>
      <DialogContent
        className="max-w-7xl h-[90dvh] min-h-0 max-h-[calc(100dvh-2rem)] flex flex-col overflow-y-auto p-0"
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <DialogHeader className="p-4 pr-10 pb-3 border-b shrink-0">
          <DialogTitle className="flex items-center gap-2 flex-wrap">
            Image Management
            <Badge variant="outline" className="font-mono text-xs">{sku.sku_code}</Badge>
            <span className="text-sm font-normal text-muted-foreground">{sku.description}</span>
          </DialogTitle>
        </DialogHeader>

        <div className="px-4 py-3 border-b shrink-0">
          <Tabs value={activePlatform} onValueChange={(v) => { void activeAutosave.controller.flush(); setActivePlatform(v as any); }}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <TabsList>
                {visibleImagePlatforms.map((p) => (
                  <TabsTrigger key={p.key} value={p.key} className="gap-2">
                    {p.label}
                    <Badge variant="secondary" className="text-xs">{counts[p.key as keyof typeof counts]}</Badge>
                  </TabsTrigger>
                ))}
                <TabsTrigger value="content" className="gap-2 text-indigo-600 dark:text-indigo-300 data-[state=active]:text-indigo-700 dark:data-[state=active]:text-indigo-300">
                  <FileText className="h-4 w-4" />
                  Content Text
                </TabsTrigger>
                <TabsTrigger value="aimage_content" className="gap-2 text-indigo-600 dark:text-indigo-300 data-[state=active]:text-indigo-700 dark:data-[state=active]:text-indigo-300">
                  <FileText className="h-4 w-4" />
                  A+ Content Text
                </TabsTrigger>
              </TabsList>

              {!isTextTab && (
                <label>
                  <input
                    type="file"
                    multiple
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => e.target.files && handleUpload(e.target.files)}
                  />
                  <Button asChild disabled={uploading} size="sm">
                    <span className="cursor-pointer">
                      {uploading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}
                      Upload to {IMAGE_PLATFORMS.find((p) => p.key === activePlatform)?.label}
                    </span>
                  </Button>
                </label>
              )}

            </div>
          </Tabs>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto scrollbar-thin flex flex-col relative">
          
          {loading ? (
            <div className="flex flex-1 items-center justify-center text-muted-foreground">
              <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading data…
            </div>
          ) : loadError ? (
            <p role="alert" className="p-6">Could not load data. Close and reopen to retry.</p>
          ) : isTextTab ? (
            
            // ================= CONTENT SECTION (Dono Text Tabs Ke Liye Ek Hi Template) =================
            <div className="p-5 flex-1 min-h-0 flex flex-col gap-4 max-w-7xl">
              <div className="flex items-center justify-between shrink-0">
                <div>
                  <h3 className="text-lg font-semibold">
                    {activePlatform === 'aimage_content' ? 'A+ SKU Image Content' : 'SKU Image Content'}
                  </h3>
                  <p className="text-sm text-muted-foreground">
                    Changes autosave within 300 ms and are exported alongside physical images.
                  </p>
                </div>
                {canEditContentText && (
                  <Button onClick={handleSaveContent} disabled={savingContent}>
                    {savingContent ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileText className="mr-2 h-4 w-4" />}
                    Save Content
                  </Button>
                )}
              </div>
              
              {canEditContentText && <p role="status" aria-live="polite" className="text-xs text-muted-foreground">{activeAutosave.message}</p>}
              <div className="flex-1 min-h-0 flex flex-col">
                <RichTextEditor 
                  value={activePlatform === 'aimage_content' ? aTextContent : textContent}
                  onChange={(val) => {
                    if (!canEditContentText || !initialized.current) return;
                    if (activePlatform === 'aimage_content') setATextContent(val);
                    else setTextContent(val);
                    activeAutosave.controller.change(val);
                  }}
                  disabled={!canEditContentText}
                />
              </div>

              {!canEditContentText && (
                <p className="text-xs text-amber-600 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 p-2 rounded border border-amber-200 dark:border-amber-800 inline-block self-start mt-2">
                  Only users with CMS edit access can edit this information.
                </p>
              )}
            </div>
            // ===================================================

          ) : (
            // ================= IMAGE GRID SECTION =================
            <div className="p-6">
              {filtered.length === 0 ? (
                <div
                  className="flex h-48 flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-muted-foreground/30 text-muted-foreground transition-colors hover:border-primary/50 hover:bg-primary/5"
                >
                  <ImageIcon className="h-10 w-10 opacity-40" />
                  <p className="text-sm font-medium">No images for {activePlatform} yet</p>
                  <p className="text-xs">Drag & drop images here or click &quot;Upload&quot; above</p>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
                  {filtered.map((img) => {
                    const url = supabase.storage.from('product-images').getPublicUrl(img.storage_path).data.publicUrl;
                    return (
                      <div key={img.id} className="group relative overflow-hidden rounded-lg border bg-muted/30">
                        
                        {/* 🔥 LINK ADDED HERE FOR CLICK-TO-VIEW 🔥 */}
                        <a 
                          href={url} 
                          target="_blank" 
                          rel="noopener noreferrer" 
                          className="block aspect-square cursor-pointer"
                          title="Click to view full image"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img 
                            src={url} 
                            alt={img.file_name ?? ''} 
                            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-110" 
                          />
                        </a>
                        
                        <div className="p-2">
                          <p className="truncate text-xs font-medium">{img.file_name}</p>
                          <p className="text-[10px] text-muted-foreground">
                            {img.file_size ? `${(img.file_size / 1024).toFixed(0)} KB` : ''} · {img.uploaded_by ?? '—'}
                          </p>
                          {img.platform !== 'raw_photo'  && (
                            <>
                              <Badge variant="outline" className={cn('mt-2', img.approval_status === 'approved' ? 'border-green-200 dark:border-green-800 bg-green-50 dark:bg-green-950/50 text-green-700 dark:text-green-300' : img.approval_status === 'disapproved' ? 'border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300' : 'border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300')}>
                                {img.approval_status === 'approved' ? 'Approved' : img.approval_status === 'disapproved' ? 'Disapproved' : 'Pending approval'}
                              </Badge>
                              {img.approval_remarks && <p className="mt-2 whitespace-pre-wrap break-words text-xs text-red-700 dark:text-red-300"><strong>Remarks:</strong> {img.approval_remarks}</p>}
                              {img.reviewed_by && <p className="mt-1 break-words text-[10px] text-muted-foreground">Reviewed by {img.reviewed_by}{img.reviewed_at ? ` · ${formatIndiaDateTime(img.reviewed_at)} IST` : ''}</p>}
                              {canApprove && <div className="mt-2 space-y-2">
                                <div className="flex flex-wrap gap-1">
                                  <Button size="sm" variant="outline" disabled={!!reviewingId || img.approval_status === 'approved'} onClick={() => void handleReview(img, 'approved')}>Approve</Button>
                                  <Button size="sm" variant="outline" disabled={!!reviewingId} onClick={() => { setRejectingId(img.id); setRemarks(img.approval_remarks || ''); }}>Disapprove</Button>
                                </div>
                                {rejectingId === img.id && <div className="space-y-2">
                                  <label htmlFor={`remarks-${img.id}`} className="text-xs font-medium">Disapproval remarks (required)</label>
                                  <textarea id={`remarks-${img.id}`} className="w-full rounded border bg-background p-2 text-xs" rows={3} maxLength={2000} value={remarks} disabled={!!reviewingId} onChange={(event) => setRemarks(event.target.value)} />
                                  <div className="flex flex-wrap gap-1">
                                    <Button size="sm" variant="destructive" disabled={!!reviewingId || !remarks.trim()} onClick={() => void handleReview(img, 'disapproved')}>{reviewingId === img.id ? 'Saving…' : 'Save disapproval'}</Button>
                                    <Button size="sm" variant="ghost" disabled={!!reviewingId} onClick={() => setRejectingId(null)}>Cancel</Button>
                                  </div>
                                </div>}
                              </div>}
                            </>
                          )}
                        </div>
                        
                        <div className="absolute right-1.5 top-1.5 flex gap-1.5 opacity-100 sm:opacity-0 transition-opacity sm:group-hover:opacity-100 focus-within:opacity-100">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDownload(url, img.file_name ?? 'image.jpg');
                            }}
                            className="rounded-md bg-black/70 p-1.5 text-white hover:bg-black"
                            title="Download image"
                          >
                            <Download className="h-3.5 w-3.5" />
                          </button>
                          {canDelete && <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDelete(img);
                            }}
                            className="rounded-md bg-destructive/90 p-1.5 text-white hover:bg-destructive"
                            title="Delete image"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>}
                        </div>
                        
                        {/* External link icon indicator on hover */}
                        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 opacity-0 pointer-events-none transition-opacity group-hover:opacity-100">
                          <div className="bg-black/20 p-3 rounded-full text-white backdrop-blur-sm">
                            <ExternalLink className="h-6 w-6" />
                          </div>
                        </div>

                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            // ===================================================
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 p-4 border-t bg-muted/30 text-sm shrink-0">
          <span className="text-muted-foreground">
            Total: <strong className="text-foreground">{counts.amazon + counts.a_amazon + counts.raw_photo}</strong> images
          </span>
          <span className="text-muted-foreground">
            Amazon: <strong className="text-foreground">{counts.amazon}</strong> ·
            A+ Amazon: <strong className="text-foreground">{counts.a_amazon}</strong> ·
            Raw Photo: <strong className="text-foreground">{counts.raw_photo}</strong>
          </span>
        </div>

        {isDragging && !isTextTab && (
          <div className="absolute inset-0 z-[60] flex flex-col items-center justify-center gap-3 bg-primary/10 backdrop-blur-sm border-4 border-dashed border-primary pointer-events-none m-4 rounded-lg">
            <UploadCloud className="h-16 w-16 text-primary animate-bounce" />
            <p className="text-lg font-semibold text-primary text-center px-4">
              Drop images to upload to {IMAGE_PLATFORMS.find((p) => p.key === activePlatform)?.label}
            </p>
            <p className="text-sm text-muted-foreground">Release mouse to upload</p>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

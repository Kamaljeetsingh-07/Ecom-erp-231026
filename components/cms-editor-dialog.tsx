'use client';

import { useState, useEffect, useRef } from 'react';
import { supabase, type Sku, type CmsContent, type CmsReview } from '@/lib/supabase';
import { useContentAutosave } from '@/lib/use-content-autosave';
import { saveContentRecord } from '@/lib/save-content';
import { PLATFORMS } from '@/lib/platforms';
import { splitContentLines } from '@/lib/content-lines';
import { useApp } from '@/lib/app-context';
import { hasPermission } from '@/lib/permissions';
import { canModule } from '@/lib/module-permissions';
import { toast } from '@/hooks/use-toast';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { RepeaterField } from '@/components/repeater-field';
import { 
  Lock, 
  Bold, 
  Italic, 
  Underline, 
  List, 
  ListOrdered, 
  RemoveFormatting,
  CheckCircle2,
  XCircle,
} from 'lucide-react';

type ContentValue = string | string[];
type ContentRecord = Record<string, ContentValue>;

type Props = {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  sku: Sku | null;
  platform: string;
  onSaved: (record: CmsContent) => void;
  onReviewUpdated?: (review: CmsReview) => void;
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
      // Empty hone par by default paragraph tag set karna
      editorRef.current.innerHTML = value || '<p><br></p>';
    }
  }, [value]);

  // Focus aate hi browser ko paragraph mode pe daalna
  const handleFocus = () => {
    document.execCommand('defaultParagraphSeparator', false, 'p');
  };

  // Enter dabane par strictly <p> tag enforce karna
  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter') {
      document.execCommand('formatBlock', false, 'p');
    }
  };

  // Kahi se bhi Paste karne par colors aur alag fonts ko strip karna (Only Plain Text)
  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault();
    const text = e.clipboardData.getData('text/plain');
    document.execCommand('insertText', false, text);
  };

  const handleInput = (e: React.FormEvent<HTMLDivElement>) => {
    let html = e.currentTarget.innerHTML;
    
    // Agar browser ne chupke se <div> banaya ho, toh usko pakad ke <p> me convert kar dena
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
    <div className="border rounded-md overflow-hidden bg-background">
      {/* TOOLBAR */}
      <div className="flex flex-wrap gap-1 border-b p-1 bg-muted/50">
        <Button variant="ghost" size="sm" className="h-8 w-8 p-0" onMouseDown={(e) => executeCommand(e, 'bold')} title="Bold">
          <Bold className="h-4 w-4" />
        </Button>
        <Button variant="ghost" size="sm" className="h-8 w-8 p-0" onMouseDown={(e) => executeCommand(e, 'italic')} title="Italic">
          <Italic className="h-4 w-4" />
        </Button>
        <Button variant="ghost" size="sm" className="h-8 w-8 p-0" onMouseDown={(e) => executeCommand(e, 'underline')} title="Underline">
          <Underline className="h-4 w-4" />
        </Button>
        <div className="w-[1px] bg-border my-1 mx-1" />
        <Button variant="ghost" size="sm" className="h-8 w-8 p-0" onMouseDown={(e) => executeCommand(e, 'insertUnorderedList')} title="Bullet List">
          <List className="h-4 w-4" />
        </Button>
        <Button variant="ghost" size="sm" className="h-8 w-8 p-0" onMouseDown={(e) => executeCommand(e, 'insertOrderedList')} title="Numbered List">
          <ListOrdered className="h-4 w-4" />
        </Button>
        <div className="w-[1px] bg-border my-1 mx-1" />
        <Button variant="ghost" size="sm" className="h-8 w-8 p-0 text-destructive hover:text-destructive" onMouseDown={(e) => executeCommand(e, 'removeFormat')} title="Clear Formatting">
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
        className="min-h-[150px] max-h-[300px] overflow-y-auto p-3 text-sm focus:outline-none 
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

export function CmsEditorDialog(props: Props) {
  const { currentCompanyId, session } = useApp();
  if (!props.open || !props.sku) return null;
  return <CmsEditorSession key={`${session?.userId}:${currentCompanyId}:${props.sku.id}:${props.platform}`} {...props} />;
}

function CmsEditorSession({ open, onOpenChange, sku, platform, onSaved, onReviewUpdated }: Props) {
  const { currentCompanyId, session } = useApp();
  const skuId = sku?.id;
  const platformConfig = PLATFORMS.find((p) => p.key === platform);
  const [content, setContent] = useState<ContentRecord>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [review, setReview] = useState<CmsReview | null>(null);
  const [reviewRemarks, setReviewRemarks] = useState('');
  const [reviewing, setReviewing] = useState(false);
  const contentRef = useRef<ContentRecord>({});
  const canEdit = hasPermission(session, 'edit_content');
  const canReview = canModule(session, 'cms', 'approve');
  const autosave = useContentAutosave<ContentRecord>(
    `content-draft:${session?.userId}:${currentCompanyId}:${sku?.id}:${platform}`,
    async (value) => {
      if (!currentCompanyId || !sku || !canEdit) throw new Error('Permission denied');
      const contentToSave = { ...value };
      if (typeof contentToSave._labels === 'string') {
        contentToSave.labels = contentToSave._labels.split(',').map((s) => s.trim()).filter(Boolean);
        delete contentToSave._labels;
      }
      const saved = await saveContentRecord('cms_content', currentCompanyId, sku.id, platform, {
        content: contentToSave, updated_by: session?.fullName, updated_at: new Date().toISOString(),
      });
      void supabase.from('audit_log').insert({ company_id: currentCompanyId, table_name: 'cms_content',
        record_id: saved.id, action: saved.action, changed_by: session?.fullName }).execute().catch(() => {});
      onSaved(saved.record as CmsContent);
      setReview((current) => current ? { ...current, approval_status: 'pending', approval_remarks: null, reviewed_by: null, reviewed_at: null } : null);
      setReviewRemarks('');
    },
  );

  useEffect(() => {
    if (!skuId || !open || !platformConfig) return;
    let cancelled = false;
    (async () => {
      try {
      const { data, error } = await supabase
        .from('cms_content')
        .select('*')
        .eq('company_id', currentCompanyId)
        .eq('sku_id', skuId)
        .eq('platform', platform)
        .maybeSingle();
      
      if (cancelled) return;
      if (error) throw new Error(error.message);

      const { data: reviewData } = await supabase.from('cms_reviews').select('*')
        .eq('company_id', currentCompanyId).eq('sku_id', skuId).eq('platform', platform).maybeSingle();
      if (cancelled) return;
      setReview((reviewData as CmsReview | null) ?? null);
      setReviewRemarks((reviewData as CmsReview | null)?.approval_remarks ?? '');
      
      // ✅ FIX: Enhanced Data normalization for Repeater and Select
      const rawContent = (data as CmsContent)?.content ?? {};
      const normalizedContent: ContentRecord = { ...rawContent };

      platformConfig.fields.forEach((field) => {
        const rawVal = rawContent[field.key];
        
        if (field.type === 'multiline') {
           normalizedContent[field.key] = Array.isArray(rawVal) ? rawVal.join('\n') : (rawVal ?? '');
        } else if (field.type === 'repeater') {
           if (typeof rawVal === 'string') {
               normalizedContent[field.key] = splitContentLines(rawVal);
           } else {
               normalizedContent[field.key] = Array.isArray(rawVal) ? rawVal : [];
           }
        } else if (field.type === 'select') {
           // Dropdown ke liye exact case match chahiye (lowercase & trimmed)
           normalizedContent[field.key] = typeof rawVal === 'string' ? rawVal.trim().toLowerCase() : '';
        } else {
           normalizedContent[field.key] = rawVal ?? '';
        }
      });

      const initial = canEdit ? autosave.controller.restore(normalizedContent) : normalizedContent;
      contentRef.current = initial;
      setContent(initial);
      setLoading(false);
      } catch {
        if (!cancelled) { setLoadError(true); setLoading(false); }
      }
    })();
    return () => { cancelled = true; };
  }, [skuId, platform, open, platformConfig, currentCompanyId, canEdit, autosave.controller]);

  
  if (!sku || !platformConfig) return null;

  const setField = (key: string, value: ContentValue) => {
    if (loading || loadError || !canEdit) return;
    const next = { ...contentRef.current, [key]: value };
    contentRef.current = next;
    setContent(next);
    autosave.controller.change(next);
  };
  const handleReview = async (status: 'approved' | 'disapproved') => {
    if (!currentCompanyId || !canReview || reviewing) return;
    if (status === 'disapproved' && !reviewRemarks.trim()) {
      toast({ title: 'Disapproval reason is required', variant: 'destructive' });
      return;
    }
    setReviewing(true);
    try {
      const response = await fetch('/api/cms/review', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId: currentCompanyId, skuId: sku.id, platform, status, remarks: reviewRemarks }) });
      const result = await response.json();
      if (!response.ok || result.error) throw new Error(result.error || 'Could not save review.');
      setReview(result.data);
      setReviewRemarks(result.data.approval_remarks ?? '');
      onReviewUpdated?.(result.data as CmsReview);
      toast({ title: status === 'approved' ? 'SKU content approved' : 'SKU content disapproved' });
    } catch (error) {
      toast({ title: 'Review failed', description: error instanceof Error ? error.message : 'Please try again.', variant: 'destructive' });
    } finally { setReviewing(false); }
  };
  const close = () => { void autosave.controller.flush(); onOpenChange(false); };
  const handleSave = async () => { if (await autosave.controller.flush()) close(); };

  return (
    <Dialog open={open} onOpenChange={(value) => value ? onOpenChange(true) : close()}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto scrollbar-thin">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {platformConfig.label} Content
            <Badge variant="outline" className="font-mono text-xs">{sku.sku_code}</Badge>
          </DialogTitle>
        </DialogHeader>

        {/* Read-only fields */}
        <div className="rounded-lg border bg-muted/30 p-4">
          <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <Lock className="h-3 w-3" />
            Auto-pulled from SKU Master (read-only)
          </div>
          <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-3">
            <ReadOnlyField label="SKU Code" value={sku.sku_code} />
            <ReadOnlyField label="Prayag Code" value={sku.prayag_code} />
            <ReadOnlyField label="Description" value={sku.description} />
            <ReadOnlyField label="Product Type" value={sku.product_type} />
            <ReadOnlyField label="Series" value={sku.product_series} />
            <ReadOnlyField label="Segment" value={sku.product_segment} />
          </div>
        </div>

        <div className="rounded-lg border p-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-medium">SKU Content Approval
              {(() => { const status = review?.approval_status ?? 'pending'; const style = status === 'approved' ? 'border-green-200 bg-green-50 text-green-700 dark:border-green-800 dark:bg-green-950/50 dark:text-green-300' : status === 'disapproved' ? 'border-red-200 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950/50 dark:text-red-300' : 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300'; return <Badge variant="outline" className={style}>{status === 'approved' ? 'Approved' : status === 'disapproved' ? 'Disapproved' : 'Pending approval'}</Badge>; })()}
            </div>
            {review?.reviewed_by && <span className="text-xs text-muted-foreground">Reviewed by {review.reviewed_by}{review.reviewed_at ? ` · ${review.reviewed_at}` : ''}</span>}
          </div>
          {canReview && <div className="space-y-2">
            <Textarea aria-label="Disapproval reason" placeholder="Disapproval reason (required when disapproving)" rows={2} maxLength={2000} value={reviewRemarks} disabled={reviewing} onChange={(event) => setReviewRemarks(event.target.value)} />
            {review?.approval_remarks && <p className="text-xs text-red-700 dark:text-red-300">Current reason: {review.approval_remarks}</p>}
            <div className="flex gap-2">
              <Button size="sm" variant="outline" disabled={reviewing || review?.approval_status === 'approved'} onClick={() => void handleReview('approved')}><CheckCircle2 className="mr-1 h-4 w-4" />Approve SKU</Button>
              <Button size="sm" variant="destructive" disabled={reviewing || !reviewRemarks.trim()} onClick={() => void handleReview('disapproved')}><XCircle className="mr-1 h-4 w-4" />{reviewing ? 'Saving…' : 'Disapprove SKU'}</Button>
            </div>
          </div>}
        </div>

        <Separator />

        {/* Editable platform-specific fields */}
        <fieldset disabled={loading || loadError || !canEdit} className="space-y-4">
          {platformConfig.fields.map((field) => {
            const val = content[field.key];
            const valString = (val as string) ?? '';
            const maxLength = (field as any).maxLength;

            return (
              <div key={field.key} className="space-y-1.5">
                <Label>
                  {field.label}
                  {field.required && <span className="ml-1 text-destructive">*</span>}
                </Label>
                
                {field.key === 'description' ? (
                  // Yahan Normal Textarea ki jagah Rich Text Editor aa jayega!
                  <RichTextEditor 
                    value={valString}
                    disabled={loading || loadError || !canEdit}
                    onChange={(v) => setField(field.key, v)}
                    maxLength={maxLength}
                  />
                ) : field.type === 'textarea' ? (
                  <div>
                    <Textarea
                      value={valString}
                      onChange={(e) => setField(field.key, e.target.value)}
                      placeholder={field.placeholder}
                      maxLength={maxLength}
                      rows={6}
                    />
                    {maxLength && (
                      <div className={`text-xs text-right mt-1 font-medium ${valString.length >= maxLength ? 'text-destructive' : 'text-muted-foreground'}`}>
                        {valString.length} / {maxLength}
                      </div>
                    )}
                  </div>
                ) : field.type === 'multiline' ? (
                  <div>
                    <Textarea
                      value={valString}
                      onChange={(e) => setField(field.key, e.target.value)}
                      placeholder={field.placeholder ?? 'One item per line'}
                      maxLength={maxLength}
                      rows={3}
                    />
                    {maxLength && (
                      <div className={`text-xs text-right mt-1 font-medium ${valString.length >= maxLength ? 'text-destructive' : 'text-muted-foreground'}`}>
                        {valString.length} / {maxLength}
                      </div>
                    )}
                  </div>
                ) : field.type === 'repeater' ? (
                  <RepeaterField
  values={Array.isArray(val) ? val : (typeof val === 'string' && val ? [val] : [])}
  onChange={(items) => setField(field.key, items)}
  placeholder={field.placeholder}
/>
                ) : field.type === 'select' ? (
                  <Select
                    // ✅ Ensure selected value is lowercase so it matches exactly
                    value={valString ? valString.toLowerCase() : 'none'}
                    onValueChange={(v) => setField(field.key, v === 'none' ? '' : v)}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder={`Select ${field.label.toLowerCase()}`} />
                    </SelectTrigger>
                    <SelectContent>
                      {/* Deselect / Clear Option */}
                      <SelectItem value="none" className="text-muted-foreground italic">
                        -- Clear Selection --
                      </SelectItem>
                      {field.options?.map((opt) => (
                        <SelectItem key={opt} value={opt.toLowerCase()}>{opt}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <div>
                    <Input
                      value={valString}
                      onChange={(e) => setField(field.key, e.target.value)}
                      placeholder={field.placeholder}
                      maxLength={maxLength}
                    />
                    {maxLength && (
                      <div className={`text-xs text-right mt-1 font-medium ${valString.length >= maxLength ? 'text-destructive' : 'text-muted-foreground'}`}>
                        {valString.length} / {maxLength}
                      </div>
                    )}
                  </div>
                )}
                
                {field.helpText && (
                  <p className="text-xs text-muted-foreground">{field.helpText}</p>
                )}
              </div>
            );
          })}
        </fieldset>

        <DialogFooter>
          <p role="status" aria-live="polite" className="mr-auto text-xs text-muted-foreground">
            {loading ? 'Loading content…' : loadError ? 'Could not load content. Close and reopen to retry.' : canEdit ? autosave.message : 'Read-only'}
          </p>
          <Button variant="outline" onClick={close}>Close</Button>
          <Button onClick={handleSave} disabled={loading || loadError || !canEdit || autosave.status === 'saving'}>
            {autosave.status === 'saving' ? 'Saving…' : 'Save Content'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ReadOnlyField({ label, value }: { label: string; value: string | null }) {
  return (
    <div>
      <span className="text-xs text-muted-foreground">{label}</span>
      <p className="font-medium">{value ?? '—'}</p>
    </div>
  );
}

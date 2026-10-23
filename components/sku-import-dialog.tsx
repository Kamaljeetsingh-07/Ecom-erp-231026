'use client';

import { useState, useRef } from 'react';
import Papa from 'papaparse';
import { Upload, FileText, Loader2, Download } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { toast } from '@/hooks/use-toast';

interface SkuImportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companyId: string;
  onSuccess: () => void;
}

interface SkuCsvRow {
  sku_code: string;
  prayag_code?: string;
  description?: string;
  color?: string;
  product_type?: string;
  product_series?: string;
  product_segment?: string;
  current_mrp?: string | number;
  current_selling_price?: string | number;
}

export function SkuImportDialog({
  open,
  onOpenChange,
  companyId,
  onSuccess,
}: SkuImportDialogProps) {
  const [file, setFile] = useState<File | null>(null);
  const [parsedData, setParsedData] = useState<SkuCsvRow[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    if (!selectedFile) return;

    setFile(selectedFile);

    Papa.parse<SkuCsvRow>(selectedFile, {
      header: true,
      skipEmptyLines: true,
      transformHeader: (h) => h.trim().toLowerCase().replace(/\s+/g, '_'),
      complete: (results) => {
        setParsedData(results.data);
      },
      error: (error) => {
        toast({
          title: 'Error reading CSV',
          description: error.message,
          variant: 'destructive',
        });
      },
    });
  };

  const handleImport = async () => {
    if (!parsedData.length || !companyId) return;

    setIsUploading(true);
    try {
      // Validate and clean rows
      const sanitizedRows = parsedData
        .filter((row) => row.sku_code && String(row.sku_code).trim() !== '')
        .map((row) => ({
          sku_code: String(row.sku_code).trim(),
          prayag_code: row.prayag_code ? String(row.prayag_code).trim() : null,
          description: row.description ? String(row.description).trim() : null,
          color: row.color ? String(row.color).trim() : null,
          product_type: row.product_type ? String(row.product_type).trim() : null,
          product_series: row.product_series ? String(row.product_series).trim() : null,
          product_segment: row.product_segment ? String(row.product_segment).trim() : null,
          current_mrp: row.current_mrp ? Number(row.current_mrp) : null,
          current_selling_price: row.current_selling_price ? Number(row.current_selling_price) : null,
        }));

      if (sanitizedRows.length === 0) {
        toast({
          title: 'No Valid Records',
          description: 'No valid rows found with a non-empty sku_code.',
          variant: 'destructive',
        });
        setIsUploading(false);
        return;
      }

      const response = await fetch('/api/skus/bulk-import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: sanitizedRows,
          companyId,
        }),
      });

      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Import failed');

      toast({
        title: 'Import Successful',
        description: `Imported ${sanitizedRows.length} SKUs into MySQL.`,
      });

      onSuccess();
      onOpenChange(false);
      setFile(null);
      setParsedData([]);
    } catch (err: any) {
      toast({
        title: 'Import Failed',
        description: err.message,
        variant: 'destructive',
      });
    } finally {
      setIsUploading(false);
    }
  };

  const downloadSampleCsv = () => {
    const headers = [
      'sku_code',
      'prayag_code',
      'description',
      'color',
      'product_type',
      'product_series',
      'product_segment',
      'current_mrp',
      'current_selling_price',
    ];
    const sampleRow = [
      'SKU1001',
      'PRY-201',
      'Brass Basin Tap',
      'Chrome',
      'Faucet',
      'Fusion Series',
      'Premium',
      '1499.00',
      '1299.00',
    ];

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), sampleRow.join(',')].join('\n');
    const link = document.createElement('a');
    link.href = encodeURI(csvContent);
    link.download = 'sku_import_template.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle>Bulk Import SKUs</DialogTitle>
          <DialogDescription>
            Upload a CSV file matching your SKU database columns.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div
            onClick={() => fileInputRef.current?.click()}
            className="flex flex-col items-center justify-center border-2 border-dashed rounded-lg p-6 cursor-pointer hover:border-primary/50 transition-colors bg-muted/20"
          >
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleFileChange}
              accept=".csv"
              className="hidden"
            />
            {file ? (
              <div className="flex flex-col items-center gap-2 text-center">
                <FileText className="h-10 w-10 text-primary" />
                <p className="text-sm font-medium">{file.name}</p>
                <p className="text-xs text-muted-foreground">
                  {parsedData.length} records parsed
                </p>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-2 text-center">
                <Upload className="h-10 w-10 text-muted-foreground" />
                <p className="text-sm font-medium">Click to select CSV file</p>
                <p className="text-xs text-muted-foreground">Comma-separated values (.csv)</p>
              </div>
            )}
          </div>

          <div className="flex justify-between items-center text-xs">
            <span className="text-muted-foreground">Need standard template?</span>
            <Button
              variant="outline"
              size="sm"
              onClick={downloadSampleCsv}
              className="h-7 text-xs gap-1"
            >
              <Download className="h-3 w-3" />
              Download Template
            </Button>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isUploading}>
            Cancel
          </Button>
          <Button onClick={handleImport} disabled={!parsedData.length || isUploading}>
            {isUploading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Import {parsedData.length > 0 ? `(${parsedData.length})` : ''}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
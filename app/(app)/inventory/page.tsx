'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import { Search, Package, RefreshCcw } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { toast } from '@/hooks/use-toast';
import { useApp } from '@/lib/app-context'; // <-- Context Import Kiya

type InventoryRow = {
  sku: string;
  color: string;
  product_type: string;
  product_series: string;
  product_segment: string;
  net_stock: number;
};

export default function InventoryPage() {
  const { currentCompanyId } = useApp(); // <-- Company ID yahan se milegi
  const [data, setData] = useState<InventoryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');

  // fetchInventory ko useCallback me wrap kiya taaki currentCompanyId change hone pe chal sake
  const fetchInventory = useCallback(async () => {
    if (!currentCompanyId) return;

    setLoading(true);
    try {
      const res = await fetch('/api/inventory', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ companyId: currentCompanyId }),
      });
      
      const json = await res.json();
      
      if (!res.ok || json.error) throw new Error(json.error || 'Failed to fetch');
      
      console.log("Frontend Received Data:", json.data); // F12 console me dekhna
      
      const normalizedData = (json.data || []).map((row: any) => {
        const lowerRow: Record<string, any> = {};
        for (const key in row) {
          lowerRow[key.toLowerCase()] = row[key];
        }

        return {
          sku: lowerRow.sku || '',
          color: lowerRow.color || '',
          product_type: lowerRow.product_type || '',
          product_series: lowerRow.product_series || '',
          product_segment: lowerRow.product_segment || '',
          net_stock: Number(lowerRow.net_stock || 0),
        };
      });

      setData(normalizedData);
    } catch (error: any) {
      toast({ title: 'Error loading stock', description: error.message, variant: 'destructive' });
      console.error("Fetch Error:", error);
    } finally {
      setLoading(false);
    }
  }, [currentCompanyId]);
  
  // Jab page load ho ya Company switch ho, toh inventory wapas fetch hogi
  useEffect(() => {
    fetchInventory();
  }, [fetchInventory]);

  const filteredData = useMemo(() => {
    if (!searchQuery.trim()) return data;
    const lowerQuery = searchQuery.toLowerCase();
    return data.filter(row => [row.sku, row.color, row.product_type, row.product_series, row.product_segment]
      .some(value => value?.toLowerCase().includes(lowerQuery)));
  }, [data, searchQuery]);

  const totalNetStock = useMemo(() => filteredData.reduce((total, row) => total + (Number(row.net_stock) || 0), 0), [filteredData]);

  return (
    <div className="space-y-4">
      {/* Header Section */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2 text-foreground">
            <Package className="h-6 w-6 text-blue-600 dark:text-blue-300" />
            Live Inventory
          </h1>
          <p className="text-xs text-muted-foreground mt-1">
            Real-time stock monitoring from barcode logistics.
          </p>
        </div>
        
        <div className="flex items-center gap-2 w-full sm:w-auto">
          <div className="relative w-full sm:w-72">
            <Search className="absolute left-2.5 top-2 h-4 w-4 text-muted-foreground" />
            <Input 
              type="text" 
              placeholder="Search SKU..." 
              className="h-8 pl-8 text-xs bg-card"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          <Button variant="outline" size="sm" className="h-8 px-2" onClick={fetchInventory} disabled={loading}>
            <RefreshCcw className={`h-4 w-4 ${loading ? 'animate-spin text-muted-foreground' : 'text-muted-foreground'}`} />
          </Button>
        </div>
      </div>

      {/* Dense Data Grid */}
      <Card className="border shadow-sm overflow-hidden">
        <div className="overflow-x-auto max-h-[70vh] scrollbar-thin">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-muted text-muted-foreground sticky top-0 shadow-sm z-10">
              <tr>
                <th className="px-3 py-2 font-semibold border-b border-r w-[22%] uppercase tracking-wider text-[10px]">SKU Code</th>
                <th className="px-3 py-2 font-semibold border-b border-r w-[15%] uppercase tracking-wider text-[10px]">Color</th>
                <th className="px-3 py-2 font-semibold border-b border-r w-[15%] uppercase tracking-wider text-[10px]">Type</th>
                <th className="px-3 py-2 font-semibold border-b border-r w-[18%] uppercase tracking-wider text-[10px]">Series</th>
                <th className="px-3 py-2 font-semibold border-b border-r w-[18%] uppercase tracking-wider text-[10px]">Segment</th>
                <th className="px-3 py-2 font-semibold border-b text-right w-[12%] uppercase tracking-wider text-[10px] bg-muted/50">Net Stock</th>
              </tr>
            </thead>
            
            <tbody className="divide-y divide-border">
              {loading ? (
                <tr><td colSpan={6} className="text-center py-10 text-muted-foreground">Loading live stock...</td></tr>
              ) : filteredData.length === 0 ? (
                <tr><td colSpan={6} className="text-center py-10 text-muted-foreground">No SKUs found for this company.</td></tr>
              ) : (
                filteredData.map((row, i) => (
                  <tr key={row.sku || i} className="hover:bg-blue-50/50 dark:hover:bg-blue-950/50 transition-colors group">
                    <td className="px-3 py-1.5 border-r font-medium text-foreground font-mono">
                      {row.sku}
                    </td>
                    <td className="px-3 py-1.5 border-r text-muted-foreground">{row.color || '—'}</td>
                    <td className="px-3 py-1.5 border-r text-muted-foreground">{row.product_type || '—'}</td>
                    <td className="px-3 py-1.5 border-r text-muted-foreground">{row.product_series || '—'}</td>
                    <td className="px-3 py-1.5 border-r text-muted-foreground">{row.product_segment || '—'}</td>
                    <td className={`px-3 py-1.5 text-right font-bold font-mono ${
                      Number(row.net_stock) <= 5 ? 'text-red-600 dark:text-red-300 bg-red-50/50 dark:bg-red-950/50' :
                      Number(row.net_stock) <= 20 ? 'text-orange-600 dark:text-orange-300' : 'text-emerald-700 dark:text-emerald-300'
                    }`}>
                      {row.net_stock || 0}
                    </td>
                  </tr>
                ))
              )}
            </tbody>

            {!loading && filteredData.length > 0 && (
              <tfoot className="bg-background sticky bottom-0 border-t-2 border-input shadow-[0_-2px_10px_rgba(0,0,0,0.05)]">
                <tr>
                  <td colSpan={5} className="px-3 py-2 border-r font-bold text-foreground text-right uppercase text-[10px] tracking-wider">
                    Total ({filteredData.length} SKUs)
                  </td>
                  <td className="px-3 py-2 text-right font-bold font-mono text-foreground text-sm bg-muted/50">{totalNetStock}</td>
                </tr>
              </tfoot>
            )}

          </table>
        </div>
      </Card>
    </div>
  );
}

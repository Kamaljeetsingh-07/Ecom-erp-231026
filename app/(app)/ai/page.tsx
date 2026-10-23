'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { 
  BarChart3, 
  Database, 
  Download, 
  MessageSquare, 
  Play, 
  RefreshCcw, 
  Sparkles, 
  TableProperties 
} from 'lucide-react';
import Chart from 'chart.js/auto';
import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { saveAs } from 'file-saver';

import { toast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useTheme } from 'next-themes';
import { useApp } from '@/lib/app-context';

// Formatting helper
const formatCurrency = (value: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(value);

export default function AIDataSearchPage() {
  const { session, currentCompanyId } = useApp();
  const [query, setQuery] = useState('');
  const [companyScope, setCompanyScope] = useState(currentCompanyId || '');
  const [loading, setLoading] = useState(false);
  
  const [data, setData] = useState<any[]>([]);
  const [aiResult, setAiResult] = useState('');
  const [generatedSQL, setGeneratedSQL] = useState('');
  const [chartsConfig, setChartsConfig] = useState<any[]>([]);
  
  const [activeTab, setActiveTab] = useState('summary');
  const [rawPageSize, setRawPageSize] = useState('100');
  const [rawPage, setRawPage] = useState(1);
  const [searchTerm, setSearchTerm] = useState('');

  useEffect(() => { if (currentCompanyId) setCompanyScope(currentCompanyId); }, [currentCompanyId]);

  // Reset pagination when data changes
  useEffect(() => { setRawPage(1); }, [data, rawPageSize, searchTerm]);

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!query.trim()) return;

    setLoading(true);
    setData([]);
    setAiResult('');
    setGeneratedSQL('');
    setChartsConfig([]);

    try {
      const response = await fetch('/api/ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          naturalLanguageQuery: query,
          companyIds: companyScope === 'all' ? session?.availableCompanies.map((company) => company.company_id) : [companyScope],
          combinedCompanies: companyScope === 'all',
        }),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || 'Server error');
      }

      const fetchedData = Array.isArray(result.data) ? result.data : [];
      setData(fetchedData);

      if (result.generatedSQL) setGeneratedSQL(result.generatedSQL);
      setAiResult(result.aiResult || 'AI summary not available.');

      if (fetchedData.length > 0) {
        let finalCharts = Array.isArray(result.charts) ? result.charts : [];
        if (result.chart) finalCharts = [result.chart];
        
        if (finalCharts.length === 0) {
          finalCharts = buildClientFallbackCharts(fetchedData);
        }
        
        setChartsConfig(finalCharts);
        setActiveTab('summary');
        toast({ title: 'Success', description: 'Data fetched and analyzed successfully.' });
      } else {
        toast({ title: 'No Data', description: 'No records found for this query.', variant: 'default' });
      }
    } catch (error: any) {
      toast({ title: 'Query Failed', description: error.message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  };

  // Fallback Chart Generator
  const buildClientFallbackCharts = (dataArr: any[]) => {
    if (!Array.isArray(dataArr) || dataArr.length === 0) return [];
    const columns = Object.keys(dataArr[0]);
    const numericColumns = columns.filter(col => dataArr.some(row => !isNaN(parseFloat(row[col]))));
    
    let labelColumn = columns.find(col => !numericColumns.includes(col)) || columns[0];
    let valueColumn = numericColumns[0];

    if (!valueColumn) return [];

    const grouped = new Map();
    dataArr.forEach(row => {
      const label = row[labelColumn] ? String(row[labelColumn]) : 'Blank';
      const value = parseFloat(row[valueColumn]) || 0;
      grouped.set(label, (grouped.get(label) || 0) + value);
    });

    const sorted = Array.from(grouped.entries()).sort((a, b) => b[1] - a[1]).slice(0, 30);
    if (sorted.length === 0) return [];

    return [{
      title: `${valueColumn} by ${labelColumn}`,
      type: 'bar',
      labels: sorted.map(item => item[0]),
      datasets: [{ label: valueColumn, data: sorted.map(item => Number(item[1].toFixed(2))) }]
    }];
  };

  // Local Search & Pagination
  const filteredData = data.filter(row => {
    if (!searchTerm) return true;
    const lowerQuery = searchTerm.toLowerCase();
    return Object.values(row).some(val => String(val).toLowerCase().includes(lowerQuery));
  });

  const pageSize = rawPageSize === 'all' ? Math.max(1, filteredData.length) : Number(rawPageSize);
  const totalPages = Math.max(1, Math.ceil(filteredData.length / pageSize));
  const visibleRows = filteredData.slice((rawPage - 1) * pageSize, rawPage * pageSize);
  const headers = data.length > 0 ? Object.keys(data[0]) : [];

  // Exports
  const getTimestamp = () => new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');

  const exportToExcel = () => {
    if (!filteredData.length) return toast({ title: 'No data', variant: 'destructive' });
    const worksheet = XLSX.utils.json_to_sheet(filteredData);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Data');
    XLSX.writeFile(workbook, `ai-export-${getTimestamp()}.xlsx`);
  };

  const exportToCSV = () => {
    if (!filteredData.length) return toast({ title: 'No data', variant: 'destructive' });
    const worksheet = XLSX.utils.json_to_sheet(filteredData);
    const csv = XLSX.utils.sheet_to_csv(worksheet);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    saveAs(blob, `ai-export-${getTimestamp()}.csv`);
  };

  const exportToPDF = () => {
  try {
    if (!filteredData || !filteredData.length) {
      return toast({ title: 'No data to export', variant: 'destructive' });
    }

    const orientation = 'landscape';
    const unit = 'pt';
    const size = headers.length > 8 ? 'a3' : 'a4';
    const doc = new jsPDF(orientation, unit, size);

    const rows = filteredData.map((row: any) => 
      headers.map((h: string) => (row[h] !== undefined && row[h] !== null ? String(row[h]) : ''))
    );

    // autoTable function call
    autoTable(doc, {
      head: [headers],
      body: rows,
      startY: 25,
      theme: 'striped',
      styles: { 
        fontSize: 8, 
        cellPadding: 4, 
        overflow: 'linebreak' 
      },
      headStyles: { 
        fillColor: [15, 23, 42], 
        textColor: 255 
      },
    });

    const timestamp = typeof getTimestamp === 'function' 
      ? getTimestamp() 
      : new Date().toISOString().replace(/[:.]/g, '-');

    doc.save(`ai-export-${timestamp}.pdf`);
  } catch (error) {
    console.error('PDF Export Error:', error);
    toast({ title: 'Export failed', description: 'Failed to generate PDF', variant: 'destructive' });
  }
};

  return (
    <div className="bg-background/50 min-h-full text-sm pb-4">
      
      {/* HEADER */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-4 pb-4 border-b">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-foreground flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-blue-600 dark:text-blue-300" /> AI Data Search
          </h1>
          <p className="text-xs text-muted-foreground mt-1">Ask your ERP database in normal language to get tables, AI summaries, and charts.</p>
        </div>
      </div>

      {/* SEARCH PANEL */}
      <div className="bg-card border rounded-md shadow-sm mb-4 p-4">
        <form onSubmit={handleSubmit} className="flex flex-col lg:flex-row item-start gap-3">
          <div className="w-full lg:w-52">
            <ERPField label="Report company">
              <Select value={companyScope} onValueChange={setCompanyScope} disabled={loading}>
                <SelectTrigger className="h-9 text-xs bg-background"><SelectValue placeholder="Select company" /></SelectTrigger>
                <SelectContent>
                  {session?.availableCompanies.map((company) => <SelectItem key={company.company_id} value={company.company_id}>{company.company_name}</SelectItem>)}
                  {(session?.availableCompanies.length || 0) > 1 && <SelectItem value="all">All companies (combined)</SelectItem>}
                </SelectContent>
              </Select>
            </ERPField>
          </div>
          <div className="flex-1 w-full">
            <ERPField label="Natural Language Query">
              <Input 
                className="h-9 text-xs bg-background border-border focus-visible:ring-blue-500"
                placeholder="Example: Monthly sales trend for the last year..." 
                value={query} 
                onChange={(e) => setQuery(e.target.value)}
                disabled={loading}
              />
            </ERPField>
            <div className="mt-2 flex flex-wrap gap-2">
              {['Monthly sales trend', 'Payment received party-wise', 'Purchase vs sales comparison', 'Top products and low performers'].map((suggestion) => <button className="rounded-full border bg-background px-2 py-1 text-[10px] text-muted-foreground hover:bg-muted" key={suggestion} type="button" onClick={() => setQuery(suggestion)}>{suggestion}</button>)}
            </div>
          </div>
          <Button 
            type="submit" 
            disabled={loading || !query.trim()} 
            className="h-9 text-xs bg-blue-600 dark:text-white hover:bg-blue-700 text-white w-full sm:w-auto"
          >
            {loading ? <RefreshCcw className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Play className="mr-1.5 h-3.5 w-3.5" />}
            {loading ? 'Analyzing Database...' : 'Generate Insights'}
          </Button>
        </form>
      </div>

      {data.length > 0 && (
        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
          
          {/* TAB LIST */}
          <TabsList className="bg-transparent border-b w-full justify-start rounded-none p-0 h-auto gap-4 overflow-x-auto">
            <TabsTrigger value="summary" className="rounded-none border-b-2 border-transparent data-[state=active]:border-blue-600 data-[state=active]:bg-transparent px-2 py-3 shadow-none font-medium text-xs data-[state=active]:text-blue-700 dark:data-[state=active]:text-blue-300">
              <MessageSquare className="mr-1.5 h-3.5 w-3.5" /> AI Summary & SQL
            </TabsTrigger>
            {chartsConfig.length > 0 && (
              <TabsTrigger value="charts" className="rounded-none border-b-2 border-transparent data-[state=active]:border-blue-600 data-[state=active]:bg-transparent px-2 py-3 shadow-none font-medium text-xs data-[state=active]:text-blue-700 dark:data-[state=active]:text-blue-300">
                <BarChart3 className="mr-1.5 h-3.5 w-3.5" /> Visualizations
              </TabsTrigger>
            )}
            <TabsTrigger value="data" className="rounded-none border-b-2 border-transparent data-[state=active]:border-blue-600 data-[state=active]:bg-transparent px-2 py-3 shadow-none font-medium text-xs data-[state=active]:text-blue-700 dark:data-[state=active]:text-blue-300">
              <TableProperties className="mr-1.5 h-3.5 w-3.5" /> Data Table
            </TabsTrigger>
          </TabsList>

          {/* TAB: SUMMARY */}
          <TabsContent value="summary" className="grid gap-4 xl:grid-cols-full">
            <MasterCard title="AI Analysis & Insights">
              <div className="p-4 text-sm text-foreground whitespace-pre-wrap leading-relaxed">
                {aiResult || <Empty />}
              </div>
            </MasterCard>
            
          </TabsContent>

          {/* TAB: CHARTS */}
          {chartsConfig.length > 0 && (
            <TabsContent value="charts">
              <div className="grid gap-4 grid-cols-1 lg:grid-cols-2 xl:grid-cols-3">
                {chartsConfig.map((config, idx) => (
                  <MasterCard key={idx} title={config.title || `Chart ${idx + 1}`}>
                    <div className="p-4 h-[300px] w-full relative">
                      <AIChart config={config} />
                    </div>
                  </MasterCard>
                ))}
              </div>
            </TabsContent>
          )}

          {/* TAB: DATA TABLE */}
          <TabsContent value="data">
            <MasterCard 
              title="Query Result Data"
              actions={
                <>
                  <Input 
                    className="h-7 text-xs w-40 bg-card"
                    placeholder="Search in results..." 
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                  />
                  <Select value={rawPageSize} onValueChange={(val) => { setRawPageSize(val); }}>
                    <SelectTrigger className="h-7 text-xs w-28 bg-card"><SelectValue placeholder="Rows" /></SelectTrigger>
                    <SelectContent className="text-xs">
                      <SelectItem value="50">50 Rows</SelectItem>
                      <SelectItem value="100">100 Rows</SelectItem>
                      <SelectItem value="250">250 Rows</SelectItem>
                      <SelectItem value="all">All Rows</SelectItem>
                    </SelectContent>
                  </Select>
                  <Select onValueChange={(val) => {
                    if(val === 'csv') exportToCSV();
                    if(val === 'excel') exportToExcel();
                    if(val === 'pdf') exportToPDF();
                  }}>
                    <SelectTrigger className="h-7 text-xs w-28 bg-slate-800 dark:text-white text-white border-0 hover:bg-slate-700">
                      <Download className="mr-1.5 h-3 w-3" /> Export
                    </SelectTrigger>
                    <SelectContent className="text-xs">
                      <SelectItem value="excel">Excel (.xlsx)</SelectItem>
                      <SelectItem value="csv">CSV File</SelectItem>
                      <SelectItem value="pdf">PDF Document</SelectItem>
                    </SelectContent>
                  </Select>
                </>
              }
            >
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-background border-b text-muted-foreground uppercase tracking-wider text-[10px]">
                    <tr>
                      {headers.map((heading) => (
                        <th className="whitespace-nowrap px-4 py-3 font-semibold text-left" key={heading}>
                          {heading.replace(/_/g, ' ')}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {visibleRows.length === 0 ? (
                      <tr><td colSpan={headers.length || 1} className="p-10 text-center text-muted-foreground">No data found matching your search.</td></tr>
                    ) : (
                      visibleRows.map((row, i) => (
                        <tr className="hover:bg-background transition-colors" key={i}>
                          {headers.map((col) => {
                            const val = row[col];
                            // Apply basic formatting if it looks like money or numbers
                            const isNum = typeof val === 'number';
                            const displayVal = typeof val === 'object' && val !== null ? JSON.stringify(val) : String(val ?? '—');
                            
                            return (
                              <td className={`px-4 py-2.5 ${isNum ? 'font-mono' : 'text-muted-foreground'}`} key={col}>
                                {displayVal}
                              </td>
                            );
                          })}
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              
              {/* Pagination Footer */}
              {filteredData.length > pageSize && (
                <div className="flex items-center justify-between px-4 py-2 border-t text-xs text-muted-foreground bg-background">
                  <span>Showing {(rawPage - 1) * pageSize + 1}–{Math.min(rawPage * pageSize, filteredData.length)} of {filteredData.length} records</span>
                  <div className="flex gap-1">
                    <Button type="button" variant="outline" size="sm" className="h-7 text-xs px-2" disabled={rawPage === 1} onClick={() => setRawPage((p) => p - 1)}>Prev</Button>
                    <span className="flex items-center px-2 font-medium">Pg {rawPage} / {totalPages}</span>
                    <Button type="button" variant="outline" size="sm" className="h-7 text-xs px-2" disabled={rawPage === totalPages} onClick={() => setRawPage((p) => p + 1)}>Next</Button>
                  </div>
                </div>
              )}
            </MasterCard>
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}

// ============================================================================
// SUB-COMPONENTS & UTILS
// ============================================================================

// Dedicated component to safely render Chart.js inside React Tabs
function AIChart({ config }: { config: any }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const chartInstance = useRef<Chart | null>(null);
  const { resolvedTheme } = useTheme();

  useEffect(() => {
    if (canvasRef.current) {
      if (chartInstance.current) chartInstance.current.destroy();
      
      const ctx = canvasRef.current.getContext('2d');
      const styles = getComputedStyle(document.documentElement);
      const chartText = `hsl(${styles.getPropertyValue('--muted-foreground')})`;
      const chartBorder = `hsl(${styles.getPropertyValue('--border')})`;
      if (ctx) {
        chartInstance.current = new Chart(ctx, {
          type: config.type || 'bar',
          data: {
            labels: config.labels || [],
            datasets: config.datasets || [],
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
              legend: { display: true, position: 'bottom', labels: { color: chartText, boxWidth: 12, font: { size: 10 } } },
              tooltip: { enabled: true },
            },
            scales: (config.type === 'pie' || config.type === 'doughnut') ? {} : {
              y: { beginAtZero: true, grid: { color: chartBorder }, ticks: { font: { size: 10 }, color: chartText } },
              x: { grid: { display: false }, ticks: { font: { size: 10 }, color: chartText } }
            },
          },
        });
      }
    }
    return () => { if (chartInstance.current) chartInstance.current.destroy(); };
  }, [config, resolvedTheme]);

  return <canvas ref={canvasRef} />;
}

// Custom ERP Style Utilities
function ERPField({ label, children }: { label: string; children: React.ReactNode }) { 
  return (
    <div className="space-y-1">
      <Label className="text-[10px] text-muted-foreground font-medium uppercase tracking-wider">{label}</Label>
      {children}
    </div>
  ); 
}

function MasterCard({ title, actions, children }: { title: string; actions?: React.ReactNode; children: React.ReactNode }) { 
  return (
    <div className="bg-card border rounded-md shadow-sm h-full flex flex-col overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border-b bg-background">
        <h2 className="font-semibold text-foreground text-xs uppercase tracking-wider">{title}</h2>
        {actions && <div className="flex items-center gap-2">{actions}</div>}
      </div>
      <div className="flex-1 overflow-x-auto flex flex-col">
        {children}
      </div>
    </div>
  ); 
}

function Empty() { 
  return <div className="flex h-full items-center justify-center py-10 text-xs text-muted-foreground">No data to display.</div>;
}

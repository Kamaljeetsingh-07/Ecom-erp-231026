'use client';
import { ErpMetric } from '@/components/erp-metric';

import { useCallback, useEffect, useState } from 'react';
import { Activity, ArrowDownRight, ArrowUpRight, BarChart3, Calendar, CreditCard, RefreshCcw, ChartLine , ShoppingCart, Scale, TrendingUp, Wallet, PieChart as PieChartIcon } from 'lucide-react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useApp } from '@/lib/app-context';
import { formatCurrency, formatDate } from '@/lib/hooks';
import { toast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

// Safe Local Date Formatting
const pad = (n: number) => n.toString().padStart(2, '0');
const formatLocal = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

const getTodayStr = () => formatLocal(new Date());
const getThisMonthStartStr = () => { const d = new Date(); d.setDate(1); return formatLocal(d); };
const getLastMonthStartStr = () => { const d = new Date(); d.setMonth(d.getMonth() - 1); d.setDate(1); return formatLocal(d); };
const getLastMonthEndStr = () => { const d = new Date(); d.setDate(0); return formatLocal(d); };

// FINANCIAL YEAR: Starts April 1st
const getThisFYStartStr = () => { 
  const d = new Date(); 
  const fyYear = d.getMonth() < 3 ? d.getFullYear() - 1 : d.getFullYear();
  return `${fyYear}-04-01`; 
};

interface DashboardData {
  kpis: {
    totalSales: number; totalPurchases: number;
    totalInflow: number; totalOutflow: number;
    outstandingPayable: number; outstandingReceivable: number;
    avgOrderValue: number; totalOrders: number;
    firstOrderDate: string | null;
  };
  financialTrend: { date: string; sales: number; purchases: number }[];
  cashflowTrend: { date: string; inflow: number; outflow: number }[];
  topVendors: { name: string; amount: number }[];
  salesBySegment: { segment: string; amount: number }[];
}

const CHART_COLORS = ['#3b82f6', '#8b5cf6', '#ec4899', '#f59e0b', '#10b981'];

export default function OverallAnalysisPage() {
  const { currentCompanyId } = useApp();
  const [loading, setLoading] = useState(true);
  
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [data, setData] = useState<DashboardData | null>(null);

  const refresh = useCallback(async () => {
    if (!currentCompanyId) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/analysis/overall?companyId=${currentCompanyId}&from=${fromDate}&to=${toDate}`);
      if (!res.ok) throw new Error('Failed to fetch dashboard data');
      setData(await res.json());
    } catch (error: any) {
      toast({ title: 'Data load failed', description: error.message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  }, [currentCompanyId, fromDate, toDate]);

  useEffect(() => { void refresh(); }, [refresh]);

  const applyQuickFilter = (preset: 'allTime' | 'today' | 'thisMonth' | 'lastMonth' | 'thisFY') => {
    const t = getTodayStr();
    if (preset === 'allTime') { setFromDate(''); setToDate(''); }
    else if (preset === 'today') { setFromDate(t); setToDate(t); }
    else if (preset === 'thisMonth') { setFromDate(getThisMonthStartStr()); setToDate(t); }
    else if (preset === 'lastMonth') { setFromDate(getLastMonthStartStr()); setToDate(getLastMonthEndStr()); }
    else if (preset === 'thisFY') { setFromDate(getThisFYStartStr()); setToDate(t); }
  };

  const maxVendorAmount = data?.topVendors.length ? Math.max(...data.topVendors.map(v => v.amount)) : 0;
  const netGross = data ? data.kpis.totalSales - data.kpis.totalPurchases : 0;
  const netCashflow = data ? data.kpis.totalInflow - data.kpis.totalOutflow : 0;

  // Day calculations for averages
  let daysDiff = 1;
  let avgOrdersPerDay = '0.0';
  let avgDailyInflow = 0;
  
  if (data) {
    const startDateStr = fromDate || data.kpis.firstOrderDate || getTodayStr();
    const endDateStr = toDate || getTodayStr();
    const start = new Date(startDateStr);
    const end = new Date(endDateStr);
    daysDiff = Math.max(1, Math.ceil((end.getTime() - start.getTime()) / (1000 * 3600 * 24)));
    
    if (data.kpis.totalOrders > 0) {
      avgOrdersPerDay = (data.kpis.totalOrders / daysDiff).toFixed(0);
    }
    avgDailyInflow = data.kpis.totalInflow / daysDiff;
  }

  const collectionEfficiency = data && data.kpis.totalSales > 0 
  ? ((data.kpis.totalInflow / data.kpis.totalSales) * 100).toFixed(1) 
  : '0.0';

  return (
    <div className="bg-background min-h-full text-sm pb-4">
      
      {/* HEADER AREA */}
      <div className="bg-card rounded-md px-4 py-3 mb-4 shadow-sm">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 max-w-screen-2xl mx-auto w-full">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-foreground">Dashboard</h1>
            <p className="text-sm text-muted-foreground mt-1">Holistic view of your business performance, liquidity, and obligations.</p>
          </div>
          <div className="flex items-center gap-3">
             <div className="flex bg-muted p-1 rounded-md border border-border overflow-x-auto">
                <Button type="button" variant="ghost" size="sm" className={`h-7 text-xs px-3 ${!fromDate && !toDate ? 'bg-card shadow-sm font-semibold text-foreground' : 'text-muted-foreground'}`} onClick={() => applyQuickFilter('allTime')}>All Time</Button>
                <Button type="button" variant="ghost" size="sm" className="h-7 text-xs px-3 text-muted-foreground hover:bg-card hover:shadow-sm" onClick={() => applyQuickFilter('thisMonth')}>This Month</Button>
                <Button type="button" variant="ghost" size="sm" className="h-7 text-xs px-3 text-muted-foreground hover:bg-card hover:shadow-sm" onClick={() => applyQuickFilter('lastMonth')}>Last Month</Button>
                <Button type="button" variant="ghost" size="sm" className="h-7 text-xs px-3 text-muted-foreground hover:bg-card hover:shadow-sm" onClick={() => applyQuickFilter('thisFY')}>This Fin. Year</Button>
             </div>
            <Button onClick={refresh} disabled={loading} size="sm" className="h-9 px-4 bg-slate-900 dark:text-white hover:bg-slate-800 text-white shadow-sm">
              <RefreshCcw className={`mr-2 h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Sync Data
            </Button>
          </div>
        </div>

        {/* DATE FILTERS */}
        <div className="flex items-end gap-4 max-w-screen-2xl mx-auto w-full mt-6">
          <ERPField label="Analysis Start Date"><Input className="h-9 text-xs w-44 bg-background border-border" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} /></ERPField>
          <ERPField label="Analysis End Date"><Input className="h-9 text-xs w-44 bg-background border-border" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} /></ERPField>
        </div>
      </div>

      <div className="max-w-screen-2xl mx-auto px-6">
        {!data ? (
          <div className="h-[400px] flex items-center justify-center bg-card rounded-md border border-border shadow-sm">
            <div className="flex flex-col items-center text-muted-foreground">
               <RefreshCcw className="h-8 w-8 animate-spin mb-3 text-slate-300" />
               <p>Compiling report...</p>
            </div>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
              <ModernMetric label="Total Sales Billed" value={formatCurrency(data.kpis.totalSales)} icon={<ChartLine className="h-5 w-5 text-blue-600 dark:text-blue-300"/>} trend="Revenue Generated" colorClass="bg-blue-50 dark:bg-blue-950/50 border-blue-100 dark:border-blue-800" />
              <ModernMetric label="Total Purchases" value={formatCurrency(data.kpis.totalPurchases)} icon={<ShoppingCart className="h-5 w-5 text-orange-600 dark:text-orange-300"/>} trend="Inventory & Expenses" colorClass="bg-orange-50 dark:bg-orange-950/50 border-orange-100 dark:border-orange-800" />
              <ModernMetric label="Party Receipts (Inflow)" value={formatCurrency(data.kpis.totalInflow)} icon={<ArrowDownRight className="h-5 w-5 text-emerald-600 dark:text-emerald-300"/>} trend="Cash Collected" colorClass="bg-emerald-50 dark:bg-emerald-950/50 border-emerald-100 dark:border-emerald-800" />
              <ModernMetric label="Vendor Payments (Outflow)" value={formatCurrency(data.kpis.totalOutflow)} icon={<ArrowUpRight className="h-5 w-5 text-rose-600 dark:text-rose-300"/>} trend="Cash Disbursed" colorClass="bg-rose-50 dark:bg-rose-950/50 border-rose-100 dark:border-rose-800" />
            </div>

            <Tabs defaultValue="overview" className="space-y-6">
              <TabsList className="bg-muted/50 p-1 rounded-lg">
                <TabsTrigger value="overview" className="rounded-md px-6 py-2 text-xs font-semibold data-[state=active]:bg-card data-[state=active]:shadow-sm">
                  <BarChart3 className="mr-2 h-4 w-4" /> Performance Overview
                </TabsTrigger>
                <TabsTrigger value="cashflow" className="rounded-md px-6 py-2 text-xs font-semibold data-[state=active]:bg-card data-[state=active]:shadow-sm">
                  <TrendingUp className="mr-2 h-4 w-4" /> Cashflow & Liquidity
                </TabsTrigger>
              </TabsList>

              {/* TAB 1: OVERVIEW */}
              <TabsContent value="overview" className="space-y-6">
                <div className="grid gap-4 grid-cols-1 xl:grid-cols-3">
                  <div className="xl:col-span-2">
                    <MasterCard title="Sales vs Purchase Trend" subtitle="Daily comparison of revenue generated vs inventory procured.">
                      <div className="h-[350px] p-4">
                        {data.financialTrend.length ? (
                          <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={data.financialTrend} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                              <XAxis dataKey="date" tickFormatter={(v) => v.slice(5)} tick={{fontSize: 11, fill: '#64748b'}} axisLine={false} tickLine={false} dy={10} />
                              <YAxis tickFormatter={(v) => `₹${(v / 1000).toFixed(0)}k`} tick={{fontSize: 11, fill: '#64748b'}} axisLine={false} tickLine={false} dx={-10} />
                              <Tooltip cursor={{fill: '#f8fafc'}} contentStyle={{fontSize: '12px', borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)'}} formatter={(v: number) => formatCurrency(v)} labelFormatter={(v) => formatDate(v)} />
                              <Legend iconType="circle" wrapperStyle={{fontSize: '12px', paddingTop: '20px'}}/>
                              <Bar dataKey="sales" name="Sales (Billed)" fill="#3b82f6" radius={[4, 4, 0, 0]} maxBarSize={40} />
                              <Bar dataKey="purchases" name="Purchases" fill="#f97316" radius={[4, 4, 0, 0]} maxBarSize={40} />
                            </BarChart>
                          </ResponsiveContainer>
                        ) : <Empty />}
                      </div>
                    </MasterCard>
                  </div>
                  
                  <div className="flex flex-col gap-4">
                    {/* GROSS NET HIGHLIGHT WITH REDESIGNED PROMINENT AVERAGES */}
                    <div className="bg-card border border-border rounded-md shadow-sm relative flex flex-col justify-between">
                      <div className="p-6 relative overflow-hidden">
                        <div className="absolute top-0 center p-4 font-semibold opacity-100">
                            <p>Orders</p>
                        </div>

                      </div>
                      
                      {/* THIS IS THE FIXED 3-COLUMN GRID - NOW IT WILL NEVER BE CUT OFF */}
                      <div className="bg-background border-t border-border p-4 grid grid-cols-3 gap-3 rounded-b-xl">
                        <div className="bg-card border border-border p-3 rounded-lg text-center shadow-sm">
                          <p className="text-[10px] uppercase text-muted-foreground font-bold mb-1">Total Orders</p>
                          <p className="text-sm font-bold text-foreground">{data.kpis.totalOrders.toLocaleString('en-IN')}</p>
                        </div>
                        <div className="bg-card border border-border p-3 rounded-lg text-center shadow-sm">
                          <p className="text-[10px] uppercase text-muted-foreground font-bold mb-1">Avg Order Val</p>
                          <p className="text-sm font-bold text-foreground">{formatCurrency(data.kpis.avgOrderValue)}</p>
                        </div>
                        <div className="bg-card border border-border p-3 rounded-lg text-center shadow-sm">
                          <p className="text-[10px] uppercase text-muted-foreground font-bold mb-1">Orders/Day</p>
                          <p className="text-sm font-bold text-foreground">{avgOrdersPerDay}</p>
                        </div>
                      </div>
                    </div>

                    <MasterCard title="Segment Distribution" subtitle="Revenue share by product category.">
                      <div className="h-[180px] w-full p-2">
                        {data.salesBySegment.length > 0 ? (
                          <ResponsiveContainer width="100%" height="100%">
                            <PieChart>
                              <Pie data={data.salesBySegment} dataKey="amount" nameKey="segment" cx="50%" cy="50%" innerRadius={50} outerRadius={75} paddingAngle={3} stroke="none" label={false}>
                                {data.salesBySegment.map((entry, index) => <Cell key={`cell-${index}`} fill={CHART_COLORS[index % CHART_COLORS.length]} />)}
                              </Pie>
                              <Tooltip formatter={(v: number) => formatCurrency(v)} contentStyle={{fontSize: '12px', borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)'}} />
                              <Legend verticalAlign="middle" align="right" layout="vertical" iconType="circle" wrapperStyle={{fontSize: '11px', fontWeight: 500}} />
                            </PieChart>
                          </ResponsiveContainer>
                        ) : <Empty />}
                      </div>
                    </MasterCard>
                  </div>
                </div>

                <MasterCard title="Top Vendor Expenses" subtitle="Highest value procurements and vendor dependency.">
                   <div className="overflow-x-auto">
                     <table className="w-full text-xs">
                      <thead className="bg-background border-b border-border text-muted-foreground uppercase tracking-wider text-[10px]">
                        <tr>
                          <th className="px-6 py-3 text-left font-bold">Vendor Entity Name</th>
                          <th className="px-6 py-3 text-left font-bold w-1/2">Purchase Volume Relative Share</th>
                          <th className="px-6 py-3 text-right font-bold">Total Amount</th>
                        </tr>
                      </thead>
                        <tbody className="divide-y divide-border">
                        {data.topVendors.length === 0 ? (
                            <tr><td colSpan={3} className="p-10 text-center text-muted-foreground">No procurement data found.</td></tr>
                        ) : (
                            data.topVendors.map((row, i) => {
                            // Yahan percentage total purchase ke base par nikal rahe hain
                            const percentage = data.kpis.totalPurchases > 0 
                                ? (row.amount / data.kpis.totalPurchases) * 100 
                                : 0;

                            return (
                                <tr className="hover:bg-background/80 transition-colors" key={i}>
                                <td className="px-6 py-4 font-semibold text-foreground">{row.name}</td>
                                <td className="px-6 py-4">
                                    <div className="flex items-center gap-3">
                                    <div className="flex-1 h-2 bg-muted rounded-full overflow-hidden">
                                        <div 
                                        className="h-full bg-orange-400 rounded-full" 
                                        style={{ width: `${percentage}%` }}
                                        ></div>
                                    </div>
                                    <span className="text-[10px] text-muted-foreground font-medium w-8 text-right">
                                        {Math.round(percentage)}%
                                    </span>
                                    </div>
                                </td>
                                <td className="px-6 py-4 text-right font-mono font-bold text-foreground">
                                    {formatCurrency(row.amount)}
                                </td>
                                </tr>
                            );
                            })
                        )}
                        </tbody>
                    </table>
                   </div>
                </MasterCard>
              </TabsContent>

              {/* TAB 2: CASHFLOW */}
              <TabsContent value="cashflow" className="space-y-6">
                 <div className="grid gap-4 grid-cols-1 xl:grid-cols-[1fr_300px]">
                    <MasterCard title="Realized Cashflow Trend" subtitle="Actual money hitting the bank (Party Receipts) vs Leaving the bank (Vendor Payments).">
                      <div className="h-[400px] p-4">
                        {data.cashflowTrend.length ? (
                          <ResponsiveContainer width="100%" height="100%">
                            <AreaChart data={data.cashflowTrend} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                              <defs>
                                <linearGradient id="colorIn" x1="0" y1="0" x2="0" y2="1">
                                  <stop offset="5%" stopColor="#10b981" stopOpacity={0.2}/>
                                  <stop offset="95%" stopColor="#10b981" stopOpacity={0}/>
                                </linearGradient>
                                <linearGradient id="colorOut" x1="0" y1="0" x2="0" y2="1">
                                  <stop offset="5%" stopColor="#f43f5e" stopOpacity={0.2}/>
                                  <stop offset="95%" stopColor="#f43f5e" stopOpacity={0}/>
                                </linearGradient>
                              </defs>
                              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                              <XAxis dataKey="date" tickFormatter={(v) => v.slice(5)} tick={{fontSize: 11, fill: '#64748b'}} axisLine={false} tickLine={false} dy={10} />
                              <YAxis tickFormatter={(v) => `₹${(v / 1000).toFixed(0)}k`} tick={{fontSize: 11, fill: '#64748b'}} axisLine={false} tickLine={false} dx={-10} />
                              <Tooltip cursor={{fill: '#f8fafc'}} contentStyle={{fontSize: '12px', borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)'}} formatter={(v: number) => formatCurrency(v)} labelFormatter={(v) => formatDate(v)} />
                              <Legend iconType="circle" wrapperStyle={{fontSize: '12px', paddingTop: '20px'}}/>
                              <Area type="monotone" dataKey="inflow" name="Party Receipts (In)" stroke="#10b981" strokeWidth={2} fillOpacity={1} fill="url(#colorIn)" />
                              <Area type="monotone" dataKey="outflow" name="Vendor Payments (Out)" stroke="#f43f5e" strokeWidth={2} fillOpacity={1} fill="url(#colorOut)" />
                            </AreaChart>
                          </ResponsiveContainer>
                        ) : <Empty />}
                      </div>
                    </MasterCard>

                    <div className="flex flex-col gap-4">
                        {/* CASH COLLECTION EFFICIENCY */}
                        <div className="bg-indigo-50/50 dark:bg-indigo-950/50 border border-indigo-100 dark:border-indigo-800 rounded-md p-6 relative overflow-hidden flex flex-col justify-center h-full shadow-sm hover:shadow-md transition-shadow">
                        <div className="absolute -right-4 -top-4 opacity-5"><Activity className="h-32 w-32 text-indigo-500" /></div>
                        <div className="flex items-center gap-2 mb-3">
                            <div className="bg-indigo-100 dark:bg-indigo-950/50 p-1.5 rounded-md"><TrendingUp className="h-4 w-4 text-indigo-600 dark:text-indigo-300" /></div>
                            <h3 className="text-xs font-bold text-indigo-700 dark:text-indigo-300 uppercase tracking-widest">Collection Efficiency</h3>
                        </div>
                        <p className="text-3xl font-black text-indigo-700 dark:text-indigo-300 tracking-tight">
                            {collectionEfficiency}%
                        </p>
                        <p className="text-[11px] font-medium text-indigo-600/80 dark:text-indigo-300 mt-3 leading-relaxed">
                            Percentage of total billed sales that has been successfully collected in cash.
                        </p>
                        </div>
                                            

                       {/* AVG DAILY INFLOW */}
                       <div className="bg-emerald-50/50 dark:bg-emerald-950/50 border border-emerald-100 dark:border-emerald-800 rounded-md p-6 relative overflow-hidden flex flex-col justify-center h-full shadow-sm hover:shadow-md transition-shadow">
                          <div className="absolute -right-4 -top-4 opacity-5"><Activity className="h-32 w-32 text-emerald-500" /></div>
                          <div className="flex items-center gap-2 mb-3">
                            <div className="bg-emerald-100 dark:bg-emerald-950/50 p-1.5 rounded-md"><TrendingUp className="h-4 w-4 text-emerald-600 dark:text-emerald-300" /></div>
                            <h3 className="text-xs font-bold text-emerald-700 dark:text-emerald-300 uppercase tracking-widest">Avg Daily Inflow</h3>
                          </div>
                          <p className="text-3xl font-black text-emerald-700 dark:text-emerald-300 tracking-tight">{formatCurrency(avgDailyInflow)}</p>
                          <p className="text-[11px] font-medium text-emerald-600/80 dark:text-emerald-300 mt-3 leading-relaxed">
                            Average cash received per day across the selected time period.
                          </p>
                       </div>
                    </div>
                 </div>
              </TabsContent>

            </Tabs>
          </>
        )}
      </div>
    </div>
  );
}

// -------------------------------------------------------------
// REUSABLE UI COMPONENTS
// -------------------------------------------------------------

function ERPField({ label, children }: { label: string; children: React.ReactNode }) { 
  return (
    <div className="space-y-1.5">
      <Label className="text-[10px] text-muted-foreground font-bold uppercase tracking-widest">{label}</Label>
      {children}
    </div>
  ); 
}

function ModernMetric({ label, value, icon, trend, colorClass }: { label: string; value: string; icon: React.ReactNode; trend: string; colorClass: string }) {
  return <ErpMetric label={label} value={value} icon={icon} detail={trend} />;
}

function MasterCard({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) { 
  return (
    <div className="bg-card border border-border rounded-md shadow-sm h-full flex flex-col overflow-hidden">
      <div className="px-4 py-3 border-b border-border">
        <h2 className="font-bold text-foreground text-sm tracking-wide">{title}</h2>
        {subtitle && <p className="text-xs text-muted-foreground mt-1">{subtitle}</p>}
      </div>
      <div className="flex-1 flex flex-col">
        {children}
      </div>
    </div>
  ); 
}

function Empty() { 
  return (
    <div className="flex flex-col h-full items-center justify-center text-muted-foreground p-10 text-center">
       <PieChartIcon className="h-8 w-8 text-slate-200 mb-3" />
       <p className="text-xs">No transactional data available for the selected period.</p>
    </div>
  ); 
}
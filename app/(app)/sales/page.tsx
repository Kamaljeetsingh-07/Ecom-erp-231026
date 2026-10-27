'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { BarChart3, Calendar, Download, RefreshCcw, TableProperties, TrendingUp } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis, PieChart, Pie, Cell, Legend } from 'recharts';
import { useApp } from '@/lib/app-context';
import { formatCurrency, formatDate } from '@/lib/hooks';
import { supabase, type SalesOrder } from '@/lib/supabase';
import { toast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

const asNumber = (value: string | number | null | undefined) => Number(value || 0);

// Date utility functions for Quick Filters
const getTodayStr = () => new Date().toISOString().slice(0, 10);
const getYesterdayStr = () => {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return d.toISOString().slice(0, 10);
};
const getThisMonthStartStr = () => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), 2).toISOString().slice(0, 10);
};
const getLastMonthStartStr = () => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth() - 1, 2).toISOString().slice(0, 10);
};
const getLastMonthEndStr = () => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), 1).toISOString().slice(0, 10);
};

export default function SalesPage() {
  const { currentCompanyId } = useApp();
  const [requestedState] = useState(() => typeof window === 'undefined' ? '' : new URLSearchParams(window.location.search).get('state') || '');
  const [sales, setSales] = useState<SalesOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [platform, setPlatform] = useState('all');
  const [status, setStatus] = useState('all');
  const [state, setState] = useState('all');
  const [search, setSearch] = useState('');

  const [rawPage, setRawPage] = useState(1);
  const [rawPageSize, setRawPageSize] = useState('100');

  const refresh = useCallback(async () => {
    if (!currentCompanyId) return;
    setLoading(true);
    const { data, error } = await supabase
      .from('sales_orders')
      .select('*')
      .eq('company_id', currentCompanyId)
      .order('order_date', { ascending: false });
    if (error) toast({ title: 'Sales data could not be loaded', description: error.message, variant: 'destructive' });
    else setSales(data || []);
    setLoading(false);
  }, [currentCompanyId]);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => { setRawPage(1); }, [fromDate, toDate, platform, status, state, search, rawPageSize]);

  const platforms = useMemo(() => Array.from(new Set(sales.map((row) => row.platform).filter(Boolean) as string[])).sort(), [sales]);
  const statuses = useMemo(() => Array.from(new Set(sales.map((row) => row.order_status).filter(Boolean) as string[])).sort(), [sales]);
  const states = useMemo(() => Array.from(new Set(sales.map((row) => row.state).filter(Boolean) as string[])).sort(), [sales]);
  useEffect(() => { if (requestedState && states.includes(requestedState)) setState(requestedState); }, [requestedState, states]);

  const filteredSales = useMemo(() => sales.filter((row) => {
    const orderDate = (row.order_date || '').slice(0, 10);
    const query = search.trim().toLowerCase();
    return (!fromDate || orderDate >= fromDate)
      && (!toDate || orderDate <= toDate)
      && (platform === 'all' || row.platform === platform)
      && (status === 'all' || row.order_status === status)
      && (state === 'all' || row.state === state)
      && (!query || [row.order_id, row.sku_code, row.product_name, row.platform, row.state].some((value) => String(value || '').toLowerCase().includes(query)));
  }), [sales, fromDate, toDate, platform, status, state, search]);

  const summary = useMemo(() => {
    const orderIds = new Set<string>();
    const uniqueDates = new Set<string>();
    let quantity = 0;
    let billed = 0;
    let received = 0;

    filteredSales.forEach((row) => {
      if (row.order_id) orderIds.add(row.order_id);
      if (row.order_date) uniqueDates.add(row.order_date.slice(0, 10));
      quantity += asNumber(row.quantity);
      billed += asNumber(row.total_bill_amount);
      received += asNumber(row.total_received_amount);
    });

    const totalOrders = orderIds.size;
    const aov = totalOrders > 0 ? billed / totalOrders : 0;

    // Date diff calculation for active date window
    let daysCount = uniqueDates.size;
    if (fromDate && toDate) {
      const start = new Date(fromDate).getTime();
      const end = new Date(toDate).getTime();
      const diffDays = Math.max(1, Math.round((end - start) / (1000 * 60 * 60 * 24)) + 1);
      daysCount = diffDays;
    } else {
      daysCount = Math.max(1, uniqueDates.size);
    }

    const avgOrdersPerDay = totalOrders > 0 ? totalOrders / daysCount : 0;

    return { 
      orders: totalOrders, 
      quantity, 
      billed, 
      received,
      aov,
      avgOrdersPerDay
    };
  }, [filteredSales, fromDate, toDate]);

  const platformAnalysis = useMemo(() => {
    const groups = new Map<string, { platform: string; orders: Set<string>; units: number; billed: number }>();
    filteredSales.forEach((row) => {
      const key = row.platform || 'Unspecified';
      const group = groups.get(key) || { platform: key, orders: new Set(), units: 0, billed: 0 };
      group.orders.add(row.order_id);
      group.units += asNumber(row.quantity);
      group.billed += asNumber(row.total_bill_amount);
      groups.set(key, group);
    });
    return Array.from(groups.values()).map((group) => ({ ...group, orders: group.orders.size })).sort((a, b) => b.billed - a.billed);
  }, [filteredSales]);

  const topSkus = useMemo(() => {
    const groups = new Map<string, { sku: string; name: string | null; orders: Set<string>; units: number; billed: number }>();
    filteredSales.forEach((row) => {
      const group = groups.get(row.sku_code) || { sku: row.sku_code, name: row.product_name, orders: new Set<string>(), units: 0, billed: 0 };
      if (row.order_id) group.orders.add(row.order_id);
      group.units += asNumber(row.quantity);
      group.billed += asNumber(row.total_bill_amount);
      groups.set(row.sku_code, group);
    });
    return Array.from(groups.values()).map((group) => ({ ...group, orderCount: group.orders.size, valuePerOrder: group.orders.size > 0 ? group.billed / group.orders.size : 0 })).sort((a, b) => b.billed - a.billed).slice(0, 10);
  }, [filteredSales]);

  const stateAnalysis = useMemo(() => {
    const groups = new Map<string, { state: string; orders: Set<string>; billed: number }>();
    filteredSales.forEach((row) => {
      const key = row.state || 'Unspecified';
      const group = groups.get(key) || { state: key, orders: new Set(), billed: 0 };
      group.orders.add(row.order_id);
      group.billed += asNumber(row.total_bill_amount);
      groups.set(key, group);
    });
    return Array.from(groups.values()).map((group) => ({ ...group, orders: group.orders.size, valuePerOrder: group.orders.size > 0 ? group.billed / group.orders.size : 0 })).sort((a, b) => b.billed - a.billed).slice(0, 12);
  }, [filteredSales]);

  const segmentAnalysis = useMemo(() => {
    const groups = new Map<string, { product_segment: string; orders: Set<string>; billed: number }>();
    filteredSales.forEach((row) => {
      const key = row.product_segment || 'Unspecified';
      const group = groups.get(key) || { product_segment: key, orders: new Set(), billed: 0 };
      group.orders.add(row.order_id);
      group.billed += asNumber(row.total_bill_amount);
      groups.set(key, group);
    });
    return Array.from(groups.values()).map((group) => ({ ...group, orders: group.orders.size, valuePerOrder: group.orders.size > 0 ? group.billed / group.orders.size : 0 })).sort((a, b) => b.billed - a.billed).slice(0, 12);
  }, [filteredSales]);

  const dailySales = useMemo(() => {
    const groups = new Map<string, { date: string; billed: number }>();
    filteredSales.forEach((row) => {
      if (!row.order_date) return;
      const date = row.order_date.slice(0, 10);
      const group = groups.get(date) || { date, billed: 0 };
      group.billed += asNumber(row.total_bill_amount);
      groups.set(date, group);
    });
    return Array.from(groups.values()).sort((a, b) => a.date.localeCompare(b.date)).slice(-30);
  }, [filteredSales]);

  const pageSize = rawPageSize === 'all' ? Math.max(1, filteredSales.length) : Number(rawPageSize);
  const totalPages = Math.max(1, Math.ceil(filteredSales.length / pageSize));
  const visibleRawRows = filteredSales.slice((rawPage - 1) * pageSize, rawPage * pageSize);

  const downloadRawCsv = () => {
    if (!filteredSales.length) {
      toast({ title: 'There is no sales data to export', variant: 'destructive' });
      return;
    }
    const headings = ['Order Date', 'Platform', 'Order ID', 'Order Status', 'Fulfillment', 'SKU Code', 'Product Name', 'Quantity', 'Bill Amount', 'Received Amount', 'State', 'Product Type', 'Product Segment'];
    const escape = (value: unknown) => `"${String(value ?? '').replace(/"/g, '""')}"`;
    const rows = filteredSales.map((row) => [row.order_date, row.platform, row.order_id, row.order_status, row.fulfillment, row.sku_code, row.product_name, row.quantity, row.total_bill_amount, row.total_received_amount, row.state, row.product_type, row.product_segment]);
    const url = URL.createObjectURL(new Blob(['\ufeff', [headings, ...rows].map((row) => row.map(escape).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8;' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `sales-raw-data-${fromDate || 'all'}-to-${toDate || 'today'}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const applyQuickFilter = (preset: 'today' | 'yesterday' | 'thisMonth' | 'lastMonth') => {
    const t = getTodayStr();
    if (preset === 'today') { setFromDate(t); setToDate(t); }
    else if (preset === 'yesterday') { const y = getYesterdayStr(); setFromDate(y); setToDate(y); }
    else if (preset === 'thisMonth') { setFromDate(getThisMonthStartStr()); setToDate(t); }
    else if (preset === 'lastMonth') { setFromDate(getLastMonthStartStr()); setToDate(getLastMonthEndStr()); }
  };

  const activeFilterCount = (fromDate ? 1 : 0) + (toDate ? 1 : 0) + (platform !== 'all' ? 1 : 0) + (status !== 'all' ? 1 : 0) + (state !== 'all' ? 1 : 0) + (search ? 1 : 0);

  return (
    <div className="bg-background/50 min-h-full text-sm pb-4">
      {/* HEADER */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-4 pb-4 border-b">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-foreground">Sales Dashboard & Analysis</h1>
          <p className="text-xs text-muted-foreground mt-1">Review synced marketplace orders, analyze performance, and export raw datasets.</p>
        </div>
        <div className="flex gap-2">
          <Button onClick={refresh} variant="outline" size="sm" className="h-8 text-xs bg-card">
            <RefreshCcw className="mr-1.5 h-3.5 w-3.5" /> Refresh Data
          </Button>
        </div>
      </div>

      {/* FILTER PANEL */}
      <div className="bg-card border rounded-md shadow-sm mb-4">
        {/* Quick Filters Banner */}
        <div className="flex items-center gap-4 px-4 py-2 bg-muted/50 border-b overflow-x-auto">
          <span className="text-xs font-semibold text-muted-foreground uppercase flex items-center gap-1.5">
            <Calendar className="h-3.5 w-3.5" /> Quick Selection
          </span>
          <div className="flex gap-2">
            <Button type="button" variant="outline" size="sm" className="h-6 text-[11px] px-3 bg-card" onClick={() => applyQuickFilter('today')}>Today</Button>
            <Button type="button" variant="outline" size="sm" className="h-6 text-[11px] px-3 bg-card" onClick={() => applyQuickFilter('yesterday')}>Yesterday</Button>
            <Button type="button" variant="outline" size="sm" className="h-6 text-[11px] px-3 bg-card" onClick={() => applyQuickFilter('thisMonth')}>This Month</Button>
            <Button type="button" variant="outline" size="sm" className="h-6 text-[11px] px-3 bg-card" onClick={() => applyQuickFilter('lastMonth')}>Last Month</Button>
          </div>
        </div>

        {/* Detailed Filters Form */}
        <div className="flex flex-wrap items-end gap-x-4 gap-y-3 p-4">
          <ERPField label="Posting Date From"><Input className="h-8 text-xs w-36" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} /></ERPField>
          <ERPField label="Posting Date To"><Input className="h-8 text-xs w-36" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} /></ERPField>
          
          <ERPField label="Sales Channel">
            <Select value={platform} onValueChange={setPlatform}>
              <SelectTrigger className="h-8 text-xs w-40 bg-card"><SelectValue /></SelectTrigger>
              <SelectContent className="text-xs">
                <SelectItem value="all">All Channels</SelectItem>
                {platforms.map((value) => <SelectItem value={value} key={value}>{value}</SelectItem>)}
              </SelectContent>
            </Select>
          </ERPField>
          
          <ERPField label="Document Status">
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger className="h-8 text-xs w-44 bg-card"><SelectValue /></SelectTrigger>
              <SelectContent className="text-xs">
                <SelectItem value="all">All Statuses</SelectItem>
                {statuses.map((value) => <SelectItem value={value} key={value}>{value}</SelectItem>)}
              </SelectContent>
            </Select>
          </ERPField>
          
          <ERPField label="Delivery Region">
            <Select value={state} onValueChange={setState}>
              <SelectTrigger className="h-8 text-xs w-40 bg-card"><SelectValue /></SelectTrigger>
              <SelectContent className="text-xs">
                <SelectItem value="all">All Regions</SelectItem>
                {states.map((value) => <SelectItem value={value} key={value}>{value}</SelectItem>)}
              </SelectContent>
            </Select>
          </ERPField>
          
          <ERPField label="Search Term"><Input className="h-8 text-xs w-52 bg-card" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Order, SKU, Title" /></ERPField>
          
          <div className="flex gap-2 ml-auto">
            <Button variant="ghost" size="sm" className="h-8 text-xs text-muted-foreground hover:text-foreground" onClick={() => { setFromDate(''); setToDate(''); setPlatform('all'); setStatus('all'); setState('all'); setSearch(''); }}>
              Clear Filters {activeFilterCount > 0 && `(${activeFilterCount})`}
            </Button>
          </div>
        </div>
        
        {/* Filter Summary Footer */}
        <div className="px-4 py-2 border-t bg-background flex justify-between items-center text-xs text-muted-foreground">
          <span>Active Selection: {filteredSales.length.toLocaleString('en-IN')} documents found</span>
          <span>Data updated from spreadsheet</span>
        </div>
      </div>

      {/* KPI METRICS (ERP STYLE) - With AOV & Avg Orders/Day */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 mb-4">
        <MetricCard label="Total Orders" value={summary.orders.toLocaleString('en-IN')} />
        <MetricCard label="Units Sold" value={summary.quantity.toLocaleString('en-IN')} />
        <MetricCard label="Avg Orders / Day" value={summary.avgOrdersPerDay.toFixed(0)} textColor="text-foreground" />
        <MetricCard label="Avg Order Value" value={formatCurrency(summary.aov)} textColor="text-foreground" />
        <MetricCard label="Total Received" value={formatCurrency(summary.received)} textColor="text-foreground" />
        <MetricCard label="Gross Billed" value={formatCurrency(summary.billed)} textColor="text-foreground" />
      </div>

      <Tabs defaultValue="overview" className="space-y-4">
        <TabsList className="bg-transparent border-b w-full justify-start rounded-none p-0 h-auto gap-4 overflow-x-auto">
          <TabsTrigger value="overview" className="rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent px-2 py-3 shadow-none font-medium text-xs">
            <BarChart3 className="mr-1.5 h-3.5 w-3.5" />Dashboard Overview
          </TabsTrigger>
          <TabsTrigger value="analysis" className="rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent px-2 py-3 shadow-none font-medium text-xs">
            <TrendingUp className="mr-1.5 h-3.5 w-3.5" />Detailed Breakdowns
          </TabsTrigger>
          <TabsTrigger value="raw" className="rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent px-2 py-3 shadow-none font-medium text-xs">
            <TableProperties className="mr-1.5 h-3.5 w-3.5" />Raw Sales
          </TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="grid gap-4 xl:grid-cols-[1.2fr_0.8fr]">
          <MasterCard title="Order Revenue">
            <div className="h-[320px] p-4">
              {dailySales.length ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={dailySales}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                    <XAxis dataKey="date" tickFormatter={(value) => value.slice(5)} tick={{fontSize: 10, fill: '#64748b'}} axisLine={false} tickLine={false} />
                    <YAxis tickFormatter={(value) => `₹${Math.round(value / 1000)}k`} tick={{fontSize: 10, fill: '#64748b'}} axisLine={false} tickLine={false} />
                    <Tooltip cursor={{fill: '#f1f5f9'}} contentStyle={{fontSize: '12px', borderRadius: '6px', border: '1px solid #cbd5e1'}} formatter={(value: number) => formatCurrency(value)} labelFormatter={(value) => formatDate(value)} />
                    <Bar dataKey="billed" name="Billed Amount" fill="#3b82f6" radius={[2, 2, 0, 0]} maxBarSize={40} />
                  </BarChart>
                </ResponsiveContainer>
              ) : <Empty />}
            </div>
          </MasterCard>
          
          <MasterCard title="Performance by Sales Channel">
            <div className="h-[250px] w-full">
              {platformAnalysis.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={platformAnalysis}
                      dataKey="billed"
                      nameKey="platform"
                      cx="50%"
                      cy="50%"
                      innerRadius={60}
                      outerRadius={80}
                      paddingAngle={5}
                      label={({ name, percent }) => `${name} (${(percent * 100).toFixed(0)}%)`}
                    >
                      {platformAnalysis.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={['#f59e0b','#3b82f6', '#10b981', '#ef4444'][index % 4]} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(value: number) => formatCurrency(value)} />
                    <Legend iconType="circle" />
                  </PieChart>
                </ResponsiveContainer>
              ) : (
                <Empty />
              )}
            </div>
            
            <div className="overflow-x-auto border-t">
              <table className="w-full text-xs">
                <thead className="bg-background border-b text-muted-foreground uppercase tracking-wider text-[10px]">
                  <tr>
                    <th className="px-4 py-2 text-left font-semibold">Channel</th>
                    <th className="px-4 py-2 text-right font-semibold">Orders</th>
                    <th className="px-4 py-2 text-right font-semibold">Revenue</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {platformAnalysis.map((row) => (
                    <tr className="hover:bg-background" key={row.platform}>
                      <td className="px-4 py-2.5 font-medium text-foreground">{row.platform}</td>
                      <td className="px-4 py-2.5 text-right font-mono">{row.orders.toLocaleString('en-IN')}</td>
                      <td className="px-4 py-2.5 text-right font-mono font-semibold text-foreground">{formatCurrency(row.billed)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </MasterCard>
        </TabsContent>

        <TabsContent value="analysis" className="grid gap-4 xl:grid-cols-3">
          <MasterCard title="Top 10 Performing SKUs">
            <table className="w-full text-xs">
              <thead className="bg-background border-b text-muted-foreground uppercase tracking-wider text-[10px]">
                <tr><th className="px-4 py-2 text-left font-semibold">SKU</th><th className="px-4 py-2 text-right font-semibold">Qty</th><th className="px-4 py-2 text-right font-semibold">Orders</th><th className="px-4 py-2 text-right font-semibold">Billed</th><th className="px-4 py-2 text-right font-semibold">AOV</th></tr>
              </thead>
              <tbody className="divide-y divide-border">
                {topSkus.length === 0 ? <tr><td colSpan={5} className="p-8 text-center text-muted-foreground">No data available.</td></tr> :
                  topSkus.map((row) => (
                  <tr className="hover:bg-background" key={row.sku}>
                    <td className="px-4 py-2.5">
                      <div className="font-mono font-medium text-blue-600 dark:text-blue-300">{row.sku}</div>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono">{row.units.toLocaleString('en-IN')}</td>
                    <td className="px-4 py-2.5 text-right font-mono">{row.orderCount.toLocaleString('en-IN')}</td>
                    <td className="px-4 py-2.5 text-right font-mono font-semibold text-foreground">{formatCurrency(row.billed)}</td>
                    <td className="px-4 py-2.5 text-right font-mono">{formatCurrency(row.valuePerOrder)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </MasterCard>

          <MasterCard title="Regional Delivery Analysis (Top States)">
            <table className="w-full text-xs">
              <thead className="bg-background border-b text-muted-foreground uppercase tracking-wider text-[10px]">
                <tr><th className="px-4 py-2 text-left font-semibold">Region / State</th><th className="px-4 py-2 text-right font-semibold">Orders</th><th className="px-4 py-2 text-right font-semibold">Billed</th><th className="px-4 py-2 text-right font-semibold">AOV</th></tr>
              </thead>
              <tbody className="divide-y divide-border">
                {stateAnalysis.length === 0 ? <tr><td colSpan={4} className="p-8 text-center text-muted-foreground">No data available.</td></tr> :
                  stateAnalysis.map((row) => (
                  <tr className="hover:bg-background" key={row.state}>
                    <td className="px-4 py-2.5 font-medium text-foreground">{row.state}</td>
                    <td className="px-4 py-2.5 text-right font-mono">{row.orders.toLocaleString('en-IN')}</td>
                    <td className="px-4 py-2.5 text-right font-mono font-semibold text-foreground">{formatCurrency(row.billed)}</td>
                    <td className="px-4 py-2.5 text-right font-mono">{formatCurrency(row.valuePerOrder)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </MasterCard>
          
          <MasterCard title="Segment Analysis">
            <table className="w-full text-xs">
              <thead className="bg-background border-b text-muted-foreground uppercase tracking-wider text-[10px]">
                <tr><th className="px-4 py-2 text-left font-semibold">Product Segment</th><th className="px-4 py-2 text-right font-semibold">Orders</th><th className="px-4 py-2 text-right font-semibold">Billed</th><th className="px-4 py-2 text-right font-semibold">AOV</th></tr>
              </thead>
              <tbody className="divide-y divide-border">
                {segmentAnalysis.length === 0 ? <tr><td colSpan={4} className="p-8 text-center text-muted-foreground">No data available.</td></tr> :
                  segmentAnalysis.map((row) => (
                  <tr className="hover:bg-background" key={row.product_segment}>
                    <td className="px-4 py-2.5 font-medium text-foreground">{row.product_segment}</td>
                    <td className="px-4 py-2.5 text-right font-mono">{row.orders.toLocaleString('en-IN')}</td>
                    <td className="px-4 py-2.5 text-right font-mono font-semibold text-foreground">{formatCurrency(row.billed)}</td>
                    <td className="px-4 py-2.5 text-right font-mono">{formatCurrency(row.valuePerOrder)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </MasterCard>
        </TabsContent>

        <TabsContent value="raw">
          <MasterCard 
            title="Sales Document Ledger"
            actions={
              <>
                <Select value={rawPageSize} onValueChange={(val) => { setRawPageSize(val); setRawPage(1); }}>
                  <SelectTrigger className="h-7 text-xs w-28 bg-card"><SelectValue placeholder="Rows" /></SelectTrigger>
                  <SelectContent className="text-xs">
                    <SelectItem value="50">50 Rows</SelectItem>
                    <SelectItem value="100">100 Rows</SelectItem>
                    <SelectItem value="250">250 Rows</SelectItem>
                    <SelectItem value="500">500 Rows</SelectItem>
                    <SelectItem value="all">All Rows</SelectItem>
                  </SelectContent>
                </Select>
                <Button size="sm" className="h-7 text-xs bg-slate-800 dark:text-white" onClick={downloadRawCsv}>
                  <Download className="mr-1.5 h-3 w-3" />Export CSV
                </Button>
              </>
            }
          >
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1580px] text-xs">
                <thead className="bg-muted border-b text-muted-foreground uppercase tracking-wider text-[10px]">
                  <tr>
                    {['Post Date', 'Channel', 'Order ID', 'Status', 'Fulfillment', 'SKU', 'Product Title', 'Qty', 'Billed', 'Received', 'Region', 'Type', 'Segment'].map((heading) => <th className="whitespace-nowrap px-3 py-2.5 font-semibold text-left" key={heading}>{heading}</th>)}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {loading ? (
                    <tr><td colSpan={13} className="p-10 text-center text-muted-foreground">Loading document flow...</td></tr>
                  ) : visibleRawRows.length === 0 ? (
                    <tr><td colSpan={13} className="p-10 text-center text-muted-foreground">No documents found matching selection.</td></tr>
                  ) : (
                    visibleRawRows.map((row) => (
                      <tr className="hover:bg-amber-50/30 dark:hover:bg-amber-950/30 transition-colors" key={row.id}>
                        <td className="px-3 py-2 text-muted-foreground whitespace-nowrap">{formatDate(row.order_date)}</td>
                        <td className="px-3 py-2 font-medium text-foreground">{row.platform || '—'}</td>
                        <td className="px-3 py-2 font-mono text-blue-600 dark:text-blue-300 font-medium">{row.order_id}</td>
                        <td className="px-3 py-2 text-muted-foreground">{row.order_status || '—'}</td>
                        <td className="px-3 py-2 text-muted-foreground">{row.fulfillment || '—'}</td>
                        <td className="px-3 py-2 font-mono font-medium text-foreground">{row.sku_code}</td>
                        <td className="max-w-[200px] px-3 py-2 text-muted-foreground truncate" title={row.product_name || ''}>{row.product_name || '—'}</td>
                        <td className="px-3 py-2 text-right font-mono">{asNumber(row.quantity)}</td>
                        <td className="px-3 py-2 text-right font-mono font-semibold text-foreground">{formatCurrency(asNumber(row.total_bill_amount))}</td>
                        <td className="px-3 py-2 text-right font-mono text-emerald-700 dark:text-emerald-300">{formatCurrency(asNumber(row.total_received_amount))}</td>
                        <td className="px-3 py-2 text-muted-foreground">{row.state || '—'}</td>
                        <td className="px-3 py-2 text-muted-foreground">{row.product_type || '—'}</td>
                        <td className="px-3 py-2 text-muted-foreground">{row.product_segment || '—'}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            {filteredSales.length > pageSize && (
              <div className="flex items-center justify-between px-4 py-2 border-t text-xs text-muted-foreground bg-background">
                <span>Showing {(rawPage - 1) * pageSize + 1}–{Math.min(rawPage * pageSize, filteredSales.length)} of {filteredSales.length} documents</span>
                <div className="flex gap-1">
                  <Button type="button" variant="outline" size="sm" className="h-7 text-xs px-2" disabled={rawPage === 1} onClick={() => setRawPage((page) => page - 1)}>Prev</Button>
                  <span className="flex items-center px-2 font-medium">Pg {rawPage}/{totalPages}</span>
                  <Button type="button" variant="outline" size="sm" className="h-7 text-xs px-2" disabled={rawPage === totalPages} onClick={() => setRawPage((page) => page + 1)}>Next</Button>
                </div>
              </div>
            )}
          </MasterCard>
        </TabsContent>
      </Tabs>
    </div>
  );
}

function ERPField({ label, children }: { label: string; children: React.ReactNode }) { 
  return <div className="space-y-1"><Label className="text-[10px] text-muted-foreground font-medium uppercase tracking-wider">{label}</Label>{children}</div>;
}

function MetricCard({ label, value, textColor = "text-foreground" }: { label: string; value: string; textColor?: string }) {
  return (
    <div className="bg-card border rounded-md shadow-sm p-3 border-t-2 border-t-slate-300 hover:border-t-blue-500 transition-colors">
      <p className="text-[10px] uppercase text-muted-foreground font-semibold tracking-wide mb-1">{label}</p>
      <p className={`text-lg font-mono font-bold ${textColor}`}>{value}</p>
    </div>
  ); 
}

function MasterCard({ title, actions, children }: { title: string; actions?: React.ReactNode; children: React.ReactNode }) { 
  return (
    <div className="bg-card border rounded-md shadow-sm h-full flex flex-col overflow-hidden">
      <div className="relative flex items-center justify-center px-4 py-2.5 border-b bg-background">
        <h2 className="text-center font-semibold text-foreground text-xs uppercase tracking-wider">{title}</h2>
        {actions && <div className="absolute right-4 flex items-center gap-2">{actions}</div>}
      </div>
      <div className="flex-1 overflow-x-auto flex flex-col">
        {children}
      </div>
    </div>
  ); 
}

function Empty() { 
  return <div className="flex h-full items-center justify-center text-xs text-muted-foreground">No transactional data for this selection.</div>;
}

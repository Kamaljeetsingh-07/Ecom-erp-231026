'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Activity, ArrowDownLeft, ArrowUpRight, BarChart3, CalendarDays, CircleDollarSign, CreditCard, RefreshCw, ShoppingBag, ShoppingCart, Wallet, IndianRupee } from 'lucide-react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useApp } from '@/lib/app-context';
import { formatCurrency, formatDate } from '@/lib/hooks';
import { toast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { IndiaSalesMap } from '@/components/india-sales-map';

const pad = (n: number) => n.toString().padStart(2, '0');
const formatLocal = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const getTodayStr = () => formatLocal(new Date());
const getThisMonthStartStr = () => { const d = new Date(); d.setDate(1); return formatLocal(d); };
const getLastMonthStartStr = () => { const d = new Date(); d.setMonth(d.getMonth() - 1); d.setDate(1); return formatLocal(d); };
const getLastMonthEndStr = () => { const d = new Date(); d.setDate(0); return formatLocal(d); };
const getThisFYStartStr = () => { const d = new Date(); const year = d.getMonth() < 3 ? d.getFullYear() - 1 : d.getFullYear(); return `${year}-04-01`; };
const CHART_COLORS = ['#0070f2', '#107e3e', '#e9730c', '#c0399f', '#5d36ff', '#d04343'];
const chartTooltip = { fontSize: 12, borderRadius: 8, border: '1px solid hsl(var(--border))', background: 'hsl(var(--card))', color: 'hsl(var(--foreground))', boxShadow: '0 4px 12px rgb(0 0 0 / 0.08)' };

interface DashboardData {
  kpis: {
    totalSales: number; totalPurchases: number; totalInflow: number; totalOutflow: number;
    outstandingPayable: number; outstandingReceivable: number; avgOrderValue: number;
    totalOrders: number; firstOrderDate: string | null;
  };
  financialTrend: { date: string; sales: number; purchases: number }[];
  cashflowTrend: { date: string; inflow: number; outflow: number }[];
  topVendors: { name: string; amount: number }[];
  salesBySegment: { segment: string; amount: number }[];
  ordersByState: { state: string; orders: number; billed: number }[];
}

type Period = 'allTime' | 'today' | 'thisMonth' | 'lastMonth' | 'thisFY';

export default function DashboardPage() {
  const { currentCompanyId, session } = useApp();
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [fromDate, setFromDate] = useState(getThisFYStartStr());
  const [toDate, setToDate] = useState('');
  const [data, setData] = useState<DashboardData | null>(null);
  const [activePeriod, setActivePeriod] = useState<Period>('thisFY');

  const refresh = useCallback(async () => {
    if (!currentCompanyId) return;
    setLoading(true);
    try {
      const response = await fetch(`/api/analysis/overall?companyId=${currentCompanyId}&from=${fromDate}&to=${toDate}`);
      if (!response.ok) throw new Error('Failed to fetch dashboard data');
      setData(await response.json());
    } catch (error) {
      toast({ title: 'Data load failed', description: (error as Error).message, variant: 'destructive' });
    } finally { setLoading(false); }
  }, [currentCompanyId, fromDate, toDate]);

  useEffect(() => { void refresh(); }, [refresh]);

  const applyPeriod = (period: Period) => {
    const today = getTodayStr();
    setActivePeriod(period);
    if (period === 'allTime') { setFromDate(''); setToDate(''); }
    if (period === 'today') { setFromDate(today); setToDate(today); }
    if (period === 'thisMonth') { setFromDate(getThisMonthStartStr()); setToDate(today); }
    if (period === 'lastMonth') { setFromDate(getLastMonthStartStr()); setToDate(getLastMonthEndStr()); }
    if (period === 'thisFY') { setFromDate(getThisFYStartStr()); setToDate(today); }
  };

  const days = data ? Math.max(1, Math.ceil((new Date(toDate || getTodayStr()).getTime() - new Date(fromDate || data.kpis.firstOrderDate || getTodayStr()).getTime()) / 86400000)) : 1;
  const avgOrders = data?.kpis.totalOrders ? (data.kpis.totalOrders / days).toFixed(0) : '0';
  const netSales = data ? data.kpis.totalSales - data.kpis.totalPurchases : 0;
  const netCash = data ? data.kpis.totalInflow - data.kpis.totalOutflow : 0;

  return <div className="fiori-dashboard space-y-5 pb-6">
    <section className="dashboard-heading flex flex-col gap-4 rounded-lg border bg-card p-5 shadow-sm xl:flex-row xl:items-center xl:justify-between">
      <div className="flex items-start gap-3">
        <div className="hidden h-11 w-11 items-center justify-center rounded-lg bg-primary/10 text-primary sm:flex"><BarChart3 className="h-5 w-5" /></div>
        <div><p className="mb-1 text-xs font-semibold uppercase tracking-[0.12em] text-primary">Business overview</p><h1 className="text-2xl font-semibold tracking-tight text-foreground">Dashboard</h1><p className="mt-1 text-sm text-muted-foreground">{session?.companyName || 'Company'} · Sales, cash flow and working capital</p></div>
      </div>
      <div className="flex flex-col gap-3 xl:items-end">
        <div className="flex flex-wrap gap-1 rounded-lg border bg-muted/60 p-1">
          {([['allTime', 'All time'], ['today', 'Today'], ['thisMonth', 'This month'], ['lastMonth', 'Last month'], ['thisFY', 'This FY']] as [Period, string][]).map(([period, label]) => <Button key={period} type="button" size="sm" variant="ghost" aria-pressed={activePeriod === period} onClick={() => applyPeriod(period)} className={`h-8 rounded-md px-3 text-xs ${activePeriod === period ? 'bg-card font-semibold text-primary shadow-sm' : 'text-muted-foreground'}`}>{label}</Button>)}
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <DateField label="From" value={fromDate} onChange={(value) => { setFromDate(value); setActivePeriod('allTime'); }} />
          <DateField label="To" value={toDate} onChange={(value) => { setToDate(value); setActivePeriod('allTime'); }} />
          <Button onClick={() => void refresh()} disabled={loading} className="h-9 gap-2 px-4"><RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />Refresh</Button>
        </div>
      </div>
    </section>

    {!data ? <div className="flex min-h-80 flex-col items-center justify-center rounded-lg border bg-card text-muted-foreground"><RefreshCw className="mb-3 h-7 w-7 animate-spin text-primary" /><p className="text-sm">Loading business overview…</p></div> : <>
      <section aria-label="Key performance indicators" className="grid grid-cols-1 gap-3 sm:grid-cols-2 2xl:grid-cols-4">
        <KpiCard label="Sales billed" value={formatCurrency(data.kpis.totalSales)} detail="Revenue in selected period" icon={<IndianRupee />} tone="blue" />
        <KpiCard label="Purchases" value={formatCurrency(data.kpis.totalPurchases)} detail="Procurement in selected period" icon={<ShoppingCart />} tone="orange" />
        <KpiCard label="Cash received" value={formatCurrency(data.kpis.totalInflow)} detail="Receipts posted" icon={<ArrowDownLeft />} tone="green" />
        <KpiCard label="Cash paid" value={formatCurrency(data.kpis.totalOutflow)} detail="Payments posted" icon={<ArrowUpRight />} tone="purple" />
      </section>

      <Panel title="Orders across India" subtitle="State order volume for the selected period · darker states have more orders" trailing={<span className="text-xs text-muted-foreground">{data.ordersByState.reduce((sum, item) => sum + item.orders, 0).toLocaleString('en-IN')} state-mapped orders</span>}>
        <IndiaSalesMap data={data.ordersByState} onStateSelect={(selectedState) => router.push(`/sales?state=${encodeURIComponent(selectedState)}`)} />
      </Panel>


      <section className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Panel title="Sales & purchases" subtitle="Daily value over the selected period" className="xl:col-span-2">
          <div className="h-[320px] px-3 pb-4 pt-5 sm:px-5">
            {data.financialTrend.length ? <ResponsiveContainer width="100%" height="100%"><BarChart data={data.financialTrend} margin={{ top: 6, right: 12, left: 2, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
              <XAxis dataKey="date" tickFormatter={(value) => value.slice(5)} tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} axisLine={false} tickLine={false} />
              <YAxis tickFormatter={(value) => compactCurrency(value)} tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} axisLine={false} tickLine={false} width={62} />
              <Tooltip contentStyle={chartTooltip} formatter={(value: number) => formatCurrency(value)} labelFormatter={(value) => formatDate(value)} />
              <Legend iconType="circle" wrapperStyle={{ fontSize: 12, paddingTop: 12 }} />
              <Bar dataKey="sales" name="Sales" fill="#0070f2" radius={[3, 3, 0, 0]} maxBarSize={28} />
              <Bar dataKey="purchases" name="Purchases" fill="#e9730c" radius={[3, 3, 0, 0]} maxBarSize={28} />
            </BarChart></ResponsiveContainer> : <EmptyState message="No sales or purchase activity for this period." />}
          </div>
        </Panel>
        <Panel title="Sales by segment" subtitle="Revenue contribution by category">
          <div className="flex min-h-[320px] flex-col items-center justify-center gap-1 p-4 sm:flex-row">
            {data.salesBySegment.length ? <>
              <div className="h-[230px] min-w-0 flex-1"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={data.salesBySegment} dataKey="amount" nameKey="segment" cx="50%" cy="50%" innerRadius={58} outerRadius={88} paddingAngle={2} stroke="none">{data.salesBySegment.map((entry, index) => <Cell key={entry.segment} fill={CHART_COLORS[index % CHART_COLORS.length]} />)}</Pie><Tooltip contentStyle={chartTooltip} formatter={(value: number) => formatCurrency(value)} /></PieChart></ResponsiveContainer></div>
              <div className="w-full space-y-2 sm:w-40">{data.salesBySegment.slice(0, 6).map((segment, index) => <div key={segment.segment} className="flex items-center gap-2 text-xs"><span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ backgroundColor: CHART_COLORS[index % CHART_COLORS.length] }} /><span className="min-w-0 flex-1 truncate text-muted-foreground" title={segment.segment}>{segment.segment}</span><span className="font-medium tabular-nums">{formatCurrency(segment.amount)}</span></div>)}</div>
            </> : <EmptyState message="No segment data for this period." />}
          </div>
        </Panel>
      </section>

      <section className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Panel title="Cash flow" subtitle="Receipts compared with payments" className="xl:col-span-2">
          <div className="h-[280px] px-3 pb-4 pt-5 sm:px-5">
            {data.cashflowTrend.length ? <ResponsiveContainer width="100%" height="100%"><AreaChart data={data.cashflowTrend} margin={{ top: 6, right: 12, left: 2, bottom: 0 }}>
              <defs><linearGradient id="inflowFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#107e3e" stopOpacity={0.2} /><stop offset="95%" stopColor="#107e3e" stopOpacity={0} /></linearGradient><linearGradient id="outflowFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#c0399f" stopOpacity={0.16} /><stop offset="95%" stopColor="#c0399f" stopOpacity={0} /></linearGradient></defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
              <XAxis dataKey="date" tickFormatter={(value) => value.slice(5)} tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} axisLine={false} tickLine={false} />
              <YAxis tickFormatter={compactCurrency} tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} axisLine={false} tickLine={false} width={62} />
              <Tooltip contentStyle={chartTooltip} formatter={(value: number) => formatCurrency(value)} labelFormatter={(value) => formatDate(value)} /><Legend iconType="circle" wrapperStyle={{ fontSize: 12, paddingTop: 12 }} />
              <Area type="monotone" dataKey="inflow" name="Received" stroke="#107e3e" strokeWidth={2} fill="url(#inflowFill)" />
              <Area type="monotone" dataKey="outflow" name="Paid" stroke="#c0399f" strokeWidth={2} fill="url(#outflowFill)" />
            </AreaChart></ResponsiveContainer> : <EmptyState message="No cash flow activity for this period." />}
          </div>
        </Panel>
        <Panel title="Order performance" subtitle="Volume and average value">
          <div className="flex h-[280px] flex-col justify-center gap-4 p-5">
            <div className="rounded-lg bg-primary/5 p-4"><p className="text-xs font-medium text-muted-foreground">Orders in period</p><p className="mt-1 text-3xl font-semibold tracking-tight tabular-nums">{data.kpis.totalOrders.toLocaleString('en-IN')}</p><p className="mt-1 text-xs text-muted-foreground">Recorded within the selected period</p></div>
            <div className="grid grid-cols-2 gap-3"><div className="rounded-lg border p-3"><p className="text-[11px] text-muted-foreground">Average order value</p><p className="mt-1 text-base font-semibold tabular-nums">{formatCurrency(data.kpis.avgOrderValue)}</p></div><div className="rounded-lg border p-3"><p className="text-[11px] text-muted-foreground">Average orders per day</p><p className="mt-1 text-base font-semibold tabular-nums">{avgOrders}</p></div></div>
          </div>
        </Panel>
      </section>

      <Panel title="Top vendors" subtitle="Purchase concentration for the selected period" trailing={<span className="text-xs text-muted-foreground">{data.topVendors.length} vendors</span>}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="border-b bg-muted/60 text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground"><th className="px-5 py-3">Vendor</th><th className="min-w-40 px-5 py-3">Share of purchases</th><th className="px-5 py-3 text-right">Purchase value</th></tr></thead>
            <tbody>{data.topVendors.length ? data.topVendors.map((vendor, index) => { const share = data.kpis.totalPurchases > 0 ? Math.min(100, (vendor.amount / data.kpis.totalPurchases) * 100) : 0; return <tr key={`${vendor.name}-${index}`} className="border-b last:border-0 hover:bg-accent/40"><td className="max-w-[20rem] truncate px-5 py-3.5 font-medium" title={vendor.name}><span className="mr-3 inline-flex h-7 w-7 items-center justify-center rounded-full bg-muted text-xs text-muted-foreground">{index + 1}</span>{vendor.name}</td><td className="px-5 py-3.5"><div className="flex items-center gap-3"><div className="h-2 flex-1 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${share}%` }} /></div><span className="w-10 text-right text-xs tabular-nums text-muted-foreground">{share.toFixed(1)}%</span></div></td><td className="px-5 py-3.5 text-right font-semibold tabular-nums">{formatCurrency(vendor.amount)}</td></tr>; }) : <tr><td colSpan={3} className="px-5 py-12 text-center text-sm text-muted-foreground">No procurement data found for this period.</td></tr>}</tbody>
          </table>
        </div>
      </Panel>
    </>}
  </div>;
}

function DateField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return <label className="flex items-center gap-2 rounded-md border bg-card px-2.5"><CalendarDays className="h-4 w-4 text-muted-foreground" /><span className="sr-only">{label}</span><Input aria-label={label} type="date" value={value} onChange={(event) => onChange(event.target.value)} className="h-9 w-36 border-0 bg-transparent px-0 text-xs shadow-none focus-visible:ring-0" /></label>;
}

function KpiCard({ label, value, detail, icon, tone }: { label: string; value: string; detail: string; icon: React.ReactNode; tone: 'blue' | 'orange' | 'green' | 'purple' }) {
  const tones = { blue: 'bg-[#0070f2]/10 text-[#0070f2] border-t-[#0070f2]', orange: 'bg-[#e9730c]/10 text-[#c35500] border-t-[#e9730c]', green: 'bg-[#107e3e]/10 text-[#107e3e] border-t-[#107e3e]', purple: 'bg-[#5d36ff]/10 text-[#5d36ff] border-t-[#5d36ff]' };
  return <article className={`rounded-lg border border-t-[3px] bg-card p-4 shadow-sm ${tones[tone].split(' ').at(-1)}`}>
    <div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="truncate text-sm font-medium text-muted-foreground">{label}</p><p className="mt-3 truncate text-2xl font-semibold tracking-tight tabular-nums" title={value}>{value}</p></div><span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${tones[tone].split(' ').slice(0, 2).join(' ')}`}>{icon}</span></div>
    <p className="mt-3 border-t pt-2.5 text-xs text-muted-foreground">{detail}</p>
  </article>;
}

function SummaryCard({ label, value, icon, tone = 'blue' }: { label: string; value: string; icon: React.ReactNode; tone?: 'blue' | 'green' | 'orange' }) {
  const color = tone === 'green' ? 'text-[#107e3e] bg-[#107e3e]/10' : tone === 'orange' ? 'text-[#c35500] bg-[#e9730c]/10' : 'text-primary bg-primary/10';
  return <article className="flex min-w-0 items-center gap-3 rounded-lg border bg-card px-4 py-3 shadow-sm"><span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-md ${color}`}>{icon}</span><div className="min-w-0"><p className="truncate text-xs text-muted-foreground">{label}</p><p className="mt-0.5 truncate text-base font-semibold tabular-nums" title={value}>{value}</p></div></article>;
}

function Panel({ title, subtitle, children, className = '', trailing }: { title: string; subtitle?: string; children: React.ReactNode; className?: string; trailing?: React.ReactNode }) {
  return <section className={`min-w-0 overflow-hidden rounded-lg border bg-card shadow-sm ${className}`}><header className="flex min-h-[4.25rem] items-center justify-between gap-3 border-b px-5 py-3"><div><h2 className="text-sm font-semibold">{title}</h2>{subtitle && <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>}</div>{trailing}</header>{children}</section>;
}

function EmptyState({ message }: { message: string }) {
  return <div className="flex h-full min-h-44 flex-col items-center justify-center gap-2 text-center text-muted-foreground"><ShoppingBag className="h-7 w-7 opacity-40" /><p className="text-xs">{message}</p></div>;
}

function compactCurrency(value: number) {
  if (Math.abs(value) >= 10000000) return `₹${(value / 10000000).toFixed(1)}Cr`;
  if (Math.abs(value) >= 100000) return `₹${(value / 100000).toFixed(1)}L`;
  if (Math.abs(value) >= 1000) return `₹${(value / 1000).toFixed(0)}k`;
  return `₹${value}`;
}

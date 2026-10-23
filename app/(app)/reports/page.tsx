'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Activity, BarChart3, Calendar, ClipboardList, Download, ArrowRight, Layers, Package, RefreshCcw, Search, SlidersHorizontal, Users } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ErpMetric } from '@/components/erp-metric';
import { useApp } from '@/lib/app-context';
import { canModule } from '@/lib/module-permissions';
import { dateLabel, imageDetails, moduleLabel } from '@/lib/digest-format';
import { dailyReportRecords, type DailyRecord, activityCount, emptyReportFilters, filterReportEvents, groupIdentity, groupReportEvents, reportAction, reportCsv, reportDetails, reportWindow, summarizeReport, type ReportEvent, type ReportFilters, type ReportGroup, type ReportLevel } from '@/lib/activity-report';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';

type Result = { companyId: string; start: string; end: string; team: boolean; events: ReportEvent[] };
const today = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
const levels: { key: ReportLevel; label: string }[] = [{ key: 'user', label: 'User' }, { key: 'sku', label: 'SKU reference' }, { key: 'module', label: 'Module' }, { key: 'day', label: 'Date (IST)' }, { key: 'tab', label: 'Image tab' }, { key: 'action', label: 'Action' }];
const selectClass = 'h-9 w-full rounded-md border border-border bg-background px-2 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
const groupHeaders = ['Group', 'Daily entries', 'Record activities', 'Event entries', 'Contributors', 'SKU references', 'Active dates', 'Actions', 'First activity (IST)', 'Last activity (IST)'];
const groupValues = (group: ReportGroup) => [group.label, group.dailyEntries, group.count, group.entries, group.users, group.skus, group.days, group.actions, dateLabel(group.first), dateLabel(group.last)];
const eventHeaders = ['Time (IST)', 'User', 'Module', 'SKU / Record', 'Image tab', 'Action', 'Record activities', 'File', 'Image uploaded (IST)', 'Raw photos at activity', 'First raw upload (IST)', 'Latest raw upload (IST)', 'Changed fields', 'Review remarks', 'Details'];
function eventValues(event: ReportEvent) {
  const image = imageDetails(event);
  return [dateLabel(event.occurred_at), event.actor_name, moduleLabel(event.module_name), event.reference, groupIdentity(event, 'tab')[1], reportAction(event), activityCount(event), image?.file_name || '', image ? dateLabel(image.image_uploaded_at) : '', image?.raw_photo_count ?? '', image ? dateLabel(image.raw_first_uploaded_at) : '', image ? dateLabel(image.raw_latest_uploaded_at) : '', image?.changed_fields.join(', ') || '', image?.remarks || '', reportDetails(event)];
}
function download(filename: string, text: string, type = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a'); link.href = url; link.download = filename;
  document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function ReportsPage() {
  const { currentCompanyId, session } = useApp();
  const [start, setStart] = useState(() => today().slice(0, 8) + '01');
  const [end, setEnd] = useState(today);
  const [result, setResult] = useState<Result | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [filters, setFilters] = useState<ReportFilters>({ ...emptyReportFilters });
  const [level, setLevel] = useState('overview');
  const [groupBy, setGroupBy] = useState<ReportLevel>('user');
  const [selected, setSelected] = useState<DailyRecord | null>(null);
  const sequence = useRef(0);
  useEffect(() => { sequence.current++; setResult(null); setError(''); setLoading(false); setFilters({ ...emptyReportFilters }); setSelected(null); setLevel('overview'); }, [currentCompanyId]);
  const report = result?.companyId === currentCompanyId ? result : null;
  const filtered = useMemo(() => filterReportEvents(report?.events || [], filters), [report, filters]);
  const dailyRecords = useMemo(() => dailyReportRecords(filtered), [filtered]);
  const summary = useMemo(() => summarizeReport(filtered), [filtered]);
  const groups = useMemo(() => groupReportEvents(filtered, groupBy), [filtered, groupBy]);
  const options = useMemo(() => Object.fromEntries(levels.map(({ key }) => [key, [...new Map((report?.events || []).map(event => groupIdentity(event, key))).entries()].sort((a, b) => a[1].localeCompare(b[1]))])) as Record<ReportLevel, [string, string][]>, [report]);
  const actions = useMemo(() => groupReportEvents(filtered, 'action'), [filtered]);
  const imageTabs = useMemo(() => groupReportEvents(filtered.filter(event => event.module_name === 'images'), 'tab'), [filtered]);
  const filterLabels = levels.filter(({ key }) => filters[key]).map(({ key, label }) => `${label}: ${options[key].find(([value]) => value === filters[key])?.[1] || filters[key]}`);
  if (filters.search.trim()) filterLabels.push(`Search: ${filters.search.trim()}`);
  const filterDescription = filterLabels.join(' · ') || 'All available activity in this report';
  const setFilter = (key: keyof ReportFilters, value: string) => { setFilters(previous => ({ ...previous, [key]: value })); setSelected(null); };
  function drill(key: ReportLevel, value: string) { setFilter(key, value); setLevel('details'); }
  function preset(kind: 'today' | 'week' | 'month') {
    const endDate = today(); setEnd(endDate);
    setStart(kind === 'today' ? endDate : kind === 'month' ? endDate.slice(0, 8) + '01' : new Date(Date.parse(endDate + 'T12:00:00Z') - 6 * 86400000).toISOString().slice(0, 10));
  }
  async function generate() {
    const requestId = ++sequence.current;
    setError(''); setResult(null); setFilters({ ...emptyReportFilters }); setSelected(null); setLevel('overview');
    try {
      reportWindow(start, end);
      if (!currentCompanyId) throw new Error('Select a company.');
      setLoading(true);
      const response = await fetch('/api/reports?' + new URLSearchParams({ companyId: currentCompanyId, start, end }), { cache: 'no-store' });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || 'Could not load report.');
      if (sequence.current === requestId) setResult({ companyId: currentCompanyId, start, end, ...body });
    } catch (error) { if (sequence.current === requestId) setError((error as Error).message); }
    finally { if (sequence.current === requestId) setLoading(false); }
  }
  function exportSummary() {
    if (!report) return;
    const text = [session?.companyName || 'Activity report', `${report.start} to ${report.end} (IST, inclusive)`, report.team ? 'Team report' : 'Personal report', `Filters: ${filterDescription}`, '', summary.narrative, '', ...levels.flatMap(({ key, label }) => [label.toUpperCase(), ...groupReportEvents(filtered, key).map(group => `${group.label}: ${group.dailyEntries} daily entries / ${group.count} activities / ${group.entries} events | ${group.actions}`), '']), 'Counts describe recorded activity, not unique output, working hours or productivity. SKU references are labels captured in events; bulk imports may not identify individual SKUs.', 'Raw Photo dates describe available same-SKU photos at activity time, not verified source-image links.', `${summary.missingImageDetails} image events have no detailed snapshot.`].join('\n');
    download(`activity_summary_${report.start}_${report.end}.txt`, text, 'text/plain;charset=utf-8');
  }
  if (!canModule(session, 'reports')) return <p>You do not have access to Activity Reports.</p>;
  const exportPrefix = report ? `activity_${report.start}_${report.end}` : 'activity';
  const resetKey = JSON.stringify([report?.companyId, report?.start, report?.end, filters, groupBy]);
  return <div className="min-h-full bg-background pb-4 text-sm">
    <div className="mb-4 rounded-md bg-card px-4 py-3 shadow-sm">
      <div className="mx-auto flex w-full max-w-screen-2xl flex-col justify-between gap-4 xl:flex-row xl:items-center">
        <div><h1 className="text-2xl font-extrabold tracking-tight text-foreground">Activity Reports</h1><p className="mt-1 text-sm text-muted-foreground">Track recorded work, explore team activity, and inspect daily history.</p></div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex rounded-md border border-border bg-muted p-1">{([['today', 'Today'], ['week', 'Last 7 days'], ['month', 'This month']] as const).map(([key, label]) => {
            const presetStart = key === 'today' ? today() : key === 'month' ? today().slice(0, 8) + '01' : new Date(Date.parse(today() + 'T12:00:00Z') - 6 * 86400000).toISOString().slice(0, 10);
            const active = start === presetStart && end === today();
            return <Button key={key} size="sm" variant="ghost" aria-pressed={active} className={`h-7 px-3 text-xs ${active ? 'bg-card font-semibold text-foreground shadow-sm' : 'text-muted-foreground hover:bg-card hover:shadow-sm'}`} disabled={loading} onClick={() => preset(key)}>{label}</Button>;
          })}</div>
          <Button className="h-9 bg-slate-900 px-4 text-white shadow-sm hover:bg-slate-800 dark:text-white" size="sm" disabled={loading || !currentCompanyId} onClick={generate}><RefreshCcw className={`mr-2 h-4 w-4 ${loading ? 'animate-spin' : ''}`} />{loading ? 'Generating…' : 'Generate report'}</Button>
        </div>
      </div>
      <div className="mx-auto mt-6 flex w-full max-w-screen-2xl flex-wrap items-end gap-4">
        <label className="space-y-1.5 text-[10px] font-bold uppercase tracking-widest text-muted-foreground">Report start date<Input className="h-9 w-44 bg-background text-xs tracking-normal text-foreground" type="date" value={start} disabled={loading} onChange={event => setStart(event.target.value)} /></label>
        <label className="space-y-1.5 text-[10px] font-bold uppercase tracking-widest text-muted-foreground">Report end date<Input className="h-9 w-44 bg-background text-xs tracking-normal text-foreground" type="date" value={end} min={start} disabled={loading} onChange={event => setEnd(event.target.value)} /></label>
        <p className="flex items-center gap-1.5 pb-2 text-xs text-muted-foreground"><Calendar className="h-3.5 w-3.5" />Both dates included · IST · Up to 366 days</p>
      </div>
    </div>
    <div className="mx-auto max-w-screen-2xl space-y-4 px-2 sm:px-6">
    {error && <div role="alert" className="rounded-md border border-destructive/20 bg-destructive/5 p-4 text-sm text-destructive">{error}</div>}
    {loading && <div role="status" className="flex min-h-[320px] flex-col items-center justify-center rounded-md border border-border bg-card text-muted-foreground shadow-sm"><RefreshCcw className="mb-3 h-8 w-8 animate-spin text-muted-foreground/50" /><p>Loading recorded activity…</p></div>}
    {!report && !loading && !error && <div className="flex min-h-[320px] flex-col items-center justify-center rounded-md border border-border bg-card p-6 text-center shadow-sm"><ClipboardList className="mb-4 h-10 w-10 text-muted-foreground/40" /><h2 className="font-semibold">Explore your activity</h2><p className="mt-2 max-w-sm text-xs leading-5 text-muted-foreground">Choose a date range and generate a report to see activity trends, contributor breakdowns, and daily history.</p></div>}
    {report && <>
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-semibold">{report.team ? 'Team' : 'Your'} activity · {report.start} to {report.end}</h2><p className="text-xs text-muted-foreground">{session?.companyName} · IST{(start !== report.start || end !== report.end) && ' · Dates changed; generate again to update this report.'}</p></div><Button variant="outline" size="sm" onClick={exportSummary}><Download className="mr-2 h-4 w-4" />Download summary</Button></div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <ErpMetric label="Daily entries" value={summary.dailyEntries.toLocaleString('en-IN')} icon={<ClipboardList />} detail="Combined daily records" />
        <ErpMetric label="Underlying events" value={filtered.length.toLocaleString('en-IN')} icon={<Activity />} detail="Recorded saves and actions" />
        <ErpMetric label="Contributors" value={summary.users.length.toLocaleString('en-IN')} icon={<Users />} detail="Users with recorded activity" tone="success" />
        <ErpMetric label="SKU references" value={summary.skus.toLocaleString('en-IN')} icon={<Package />} detail="Distinct captured SKU labels" tone="warning" />
        <ErpMetric label="Active dates" value={summary.days.length.toLocaleString('en-IN')} icon={<Calendar />} detail="Dates with recorded events · IST" />
      </div>
      <Card className="shadow-sm"><div className="flex items-center gap-2 border-b border-border px-4 py-3"><SlidersHorizontal className="h-4 w-4 text-muted-foreground" /><h2 className="text-sm font-bold tracking-wide">Activity filters</h2></div><CardContent className="space-y-3 p-4">
        <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-6">{levels.map(({ key, label }) => <label key={key} className="space-y-1 text-xs text-muted-foreground">{label}<select className={selectClass} value={filters[key]} onChange={event => setFilter(key, event.target.value)}><option value="">All</option>{options[key].map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select></label>)}</div>
        <div className="flex gap-2"><div className="relative flex-1"><Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" /><Input aria-label="Search report" className="pl-9" placeholder="Search SKU, filename, user, review remarks…" value={filters.search} onChange={event => setFilter('search', event.target.value)} /></div><Button variant="outline" disabled={!filterLabels.length} onClick={() => { setFilters({ ...emptyReportFilters }); setSelected(null); }}>Clear filters</Button></div>
        <p className="text-xs text-muted-foreground">{filterDescription}. All levels and downloads use these filters.</p>
      </CardContent></Card>
      <Tabs value={level} onValueChange={setLevel} className="space-y-6">
        <TabsList className="grid h-auto w-full grid-cols-3 rounded-lg bg-muted/50 p-1 sm:inline-flex sm:w-auto [&>button]:rounded-md [&>button]:px-3 [&>button]:py-2 [&>button]:text-xs [&>button]:font-semibold sm:[&>button]:px-6 [&>button]:data-[state=active]:bg-card [&>button]:data-[state=active]:shadow-sm"><TabsTrigger value="overview"><BarChart3 className="mr-2 hidden h-4 w-4 sm:block" />Summary</TabsTrigger><TabsTrigger value="breakdown"><Layers className="mr-2 hidden h-4 w-4 sm:block" />Breakdown</TabsTrigger><TabsTrigger value="details"><ClipboardList className="mr-2 hidden h-4 w-4 sm:block" />Daily log</TabsTrigger></TabsList>
        <TabsContent value="overview" className="space-y-4">
          <div className="grid gap-4 xl:grid-cols-3">
            <ReportPanel title="Daily activity trend" subtitle="Daily entries and underlying events on recorded dates · IST." className="xl:col-span-2">
              <div className="h-[320px] min-w-0 p-4">
                {summary.days.length ? <ResponsiveContainer width="100%" height="100%"><BarChart accessibilityLayer data={summary.days} margin={{ top: 10, right: 10, left: -15, bottom: 0 }}><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" /><XAxis dataKey="label" tickFormatter={value => String(value).slice(5)} tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} axisLine={false} tickLine={false} dy={10} minTickGap={24} /><YAxis allowDecimals={false} tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} axisLine={false} tickLine={false} /><Tooltip cursor={{ fill: 'hsl(var(--muted))' }} contentStyle={{ fontSize: 12, borderRadius: 8, background: 'hsl(var(--card))', borderColor: 'hsl(var(--border))', color: 'hsl(var(--foreground))' }} /><Legend iconType="circle" wrapperStyle={{ fontSize: 12, paddingTop: 20 }} /><Bar dataKey="dailyEntries" name="Daily entries" fill="#3b82f6" radius={[4, 4, 0, 0]} maxBarSize={36} /><Bar dataKey="entries" name="Underlying events" fill="#8b5cf6" radius={[4, 4, 0, 0]} maxBarSize={36} /></BarChart></ResponsiveContainer> : <div className="flex h-full items-center justify-center text-center text-xs text-muted-foreground">No recorded activity matches this period and filters.</div>}
              </div>
            </ReportPanel>
            <ReportPanel title="Period summary" subtitle="A snapshot of the filtered activity log."><div className="space-y-4 p-4"><div className="flex items-center gap-2 text-xs font-semibold text-primary"><Activity className="h-4 w-4" />Recorded work overview</div><p className="text-sm leading-6">{summary.narrative}</p><p className="border-t border-border pt-3 text-xs leading-5 text-muted-foreground">Activity volume is not a measure of productivity or completed tasks.</p></div></ReportPanel>
          </div>
          <div className="grid gap-4 lg:grid-cols-2"><Breakdown title="Work by module" groups={summary.modules} onSelect={key => drill('module', key)} /><Breakdown title="Work by user" groups={summary.users} onSelect={key => drill('user', key)} /><Breakdown title="Recorded actions" groups={actions} onSelect={key => drill('action', key)} /><Breakdown title="Image / content tabs" groups={imageTabs} onSelect={key => drill('tab', key)} /></div>
          <Card className="shadow-sm"><CardContent className="p-4"><h3 className="font-semibold">Daily activity · IST</h3><p className="mb-3 text-xs text-muted-foreground">Select a date to inspect its events. Only dates with recorded events are listed.</p><PagedTable key={'daily' + resetKey} rows={summary.days} columns={['Date', 'Daily entries', 'Events', 'Users', 'Actions', '']} rowKey={row => row.key} render={row => <><td>{row.label}</td><td>{row.dailyEntries}</td><td>{row.entries}</td><td>{row.users}</td><td className="min-w-[220px]">{row.actions}</td><td><Button size="sm" variant="ghost" onClick={() => drill('day', row.key)}>View day<ArrowRight className="ml-1 h-3 w-3" /></Button></td></>} /></CardContent></Card>
        </TabsContent>
        <TabsContent value="breakdown"><Card className="shadow-sm"><CardContent className="space-y-4 p-4">
          <div className="flex flex-wrap items-end justify-between gap-3"><label className="space-y-1 text-sm">Group by<select className={selectClass} value={groupBy} onChange={event => setGroupBy(event.target.value as ReportLevel)}>{levels.map(item => <option key={item.key} value={item.key}>{item.label}</option>)}</select></label><Button size="sm" variant="outline" disabled={!groups.length} onClick={() => download(`${exportPrefix}_by_${groupBy}.csv`, reportCsv(groupHeaders, groups.map(groupValues)))}><Download className="mr-2 h-4 w-4" />Export breakdown</Button></div>
          <p className="text-xs text-muted-foreground">{groups.length} groups · Sorted by activity count (dates chronologically). Open a group to see its detailed log.</p>
          <PagedTable key={'groups' + resetKey} rows={groups} columns={[...groupHeaders, '']} rowKey={row => row.key} render={row => <>{groupValues(row).map((value, index) => <td key={index} className={index === 6 ? 'min-w-[240px]' : 'min-w-[100px]'}>{value}</td>)}<td><Button variant="outline" size="sm" onClick={() => drill(groupBy, row.key)}>View log</Button></td></>} />
        </CardContent></Card></TabsContent>
        <TabsContent value="details"><Card className="shadow-sm"><CardContent className="space-y-4 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="font-semibold">Daily activity log</h3><p className="text-xs text-muted-foreground">One entry per IST date, user, module and SKU. All saves and platforms are combined; Details contains the history.</p></div><div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" disabled={!dailyRecords.length} onClick={() => download(`${exportPrefix}_daily.csv`, reportCsv(['Date (IST)', 'User', 'Module', 'SKU / Record', 'Actions', 'Daily entries', 'Underlying events', 'Record activities', 'Platforms'], dailyRecords.map(row => [row.day, row.user, row.module, row.reference, row.actions, 1, row.entries, row.count, row.tabs])))}><Download className="mr-2 h-4 w-4" />Export daily report</Button><Button size="sm" variant="ghost" disabled={!filtered.length} onClick={() => download(`${exportPrefix}_raw_events.csv`, reportCsv(eventHeaders, filtered.map(eventValues)))}>Export raw history</Button></div></div>
          <PagedTable key={'daily-records' + resetKey} rows={dailyRecords} columns={['Date (IST)', 'User', 'Module', 'SKU / Record', 'Actions during day', 'Daily entries', 'Platforms', '']} rowKey={row => row.key} render={row => <><td className="min-w-[110px]">{row.day}</td><td>{row.user}</td><td>{row.module}</td><td className="min-w-[180px]">{row.reference}</td><td>{row.actions}</td><td>1<span className="block text-xs text-muted-foreground">{row.entries} underlying events</span></td><td>{row.tabs}</td><td><Button size="sm" variant="outline" onClick={() => setSelected(row)}>Details</Button></td></>} />
        </CardContent></Card></TabsContent>
      </Tabs>
      <details className="rounded-md border bg-muted/20 p-3 text-xs text-muted-foreground"><summary className="cursor-pointer font-medium">How to read this report & data coverage</summary><div className="mt-2 space-y-2"><p>Daily entries combine the same date, user, module and SKU; different platforms and actions remain in that entry’s history. Events without an identifiable SKU or record cannot always be combined. Underlying event counts include repeated saves/reviews; one bulk event can represent many record activities. First/last activity timestamps do not represent hours worked.</p><p>SKU counts use distinct captured SKU labels, not unique product IDs. Bulk imports and older events may not identify each SKU. This report only includes recorded events; an empty date does not prove no work occurred.</p><p>{summary.missingImageDetails} image events in this filtered view lack detailed snapshots. New SKU updates include captured before/after field values. Older SKU events and other modules may have only the recorded user, time, action, reference and count.</p><p>Raw Photo dates reflect same-SKU photos available at activity time, not a verified source-image/batch link. Reviews are historical events, not the current approval status.</p></div></details>
    </>}
    </div>
    <Dialog open={!!selected && !!report} onOpenChange={open => { if (!open) setSelected(null); }}><DialogContent className="max-h-[85vh] max-w-4xl overflow-y-auto"><DialogHeader><DialogTitle>Daily activity details</DialogTitle><DialogDescription>{selected ? `${selected.day} (IST) · ${selected.user} · ${selected.reference} · ${selected.module}` : ''}</DialogDescription></DialogHeader>{selected && <div className="space-y-4"><p className="text-sm">1 daily entry · {selected.entries} underlying events · {selected.count} logged record activities. History below is newest first.</p><PagedTable key={selected.key} rows={selected.events} columns={['Time (IST)', 'Action', 'Reference / File', 'Captured details']} rowKey={event => event.id} render={event => <><td className="min-w-[180px]">{dateLabel(event.occurred_at)}</td><td>{reportAction(event)}</td><td className="min-w-[180px] break-words">{event.reference}</td><td className="min-w-[260px] whitespace-pre-wrap break-words">{reportDetails(event)}</td></>} /></div>}</DialogContent></Dialog>

  </div>;
}

function ReportPanel({ title, subtitle, className = '', children }: { title: string; subtitle?: string; className?: string; children: ReactNode }) {
  return <section className={`flex h-full min-w-0 flex-col overflow-hidden rounded-md border border-border bg-card shadow-sm ${className}`}><div className="border-b border-border px-4 py-3"><h2 className="text-sm font-bold tracking-wide text-foreground">{title}</h2>{subtitle && <p className="mt-1 text-xs text-muted-foreground">{subtitle}</p>}</div><div className="min-w-0 flex-1">{children}</div></section>;
}

function Breakdown({ title, groups, onSelect }: { title: string; groups: ReportGroup[]; onSelect: (key: string) => void }) {
  const total = groups.reduce((sum, group) => sum + group.dailyEntries, 0);
  return <ReportPanel title={title} subtitle="Daily entries; an entry may include multiple actions or tabs."><div className="max-h-64 space-y-2 overflow-y-auto p-4">{!groups.length && <p className="text-sm text-muted-foreground">No matching activity.</p>}{groups.map(group => <button key={group.key} className="block w-full rounded p-2 text-left hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary" onClick={() => onSelect(group.key)} aria-label={`View activity for ${group.label}`}><span className="flex justify-between gap-3 text-sm"><span>{group.label}</span><strong className="whitespace-nowrap">{group.dailyEntries.toLocaleString('en-IN')} <span className="text-xs font-normal text-muted-foreground">({total ? Math.round(group.dailyEntries / total * 100) : 0}%)</span></strong></span><span className="mt-2 block h-2 overflow-hidden rounded-full bg-muted"><span className="block h-2 rounded-full bg-blue-500" style={{ width: `${total ? group.dailyEntries / total * 100 : 0}%` }} /></span></button>)}</div></ReportPanel>;
}

function PagedTable<T>({ rows, columns, rowKey, render }: { rows: T[]; columns: string[]; rowKey: (row: T) => string; render: (row: T) => ReactNode }) {
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(25);
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const current = Math.min(page, pages - 1);
  return <div className="space-y-3"><div className="overflow-x-auto rounded-md border border-border"><table className="w-full text-left text-xs"><thead className="border-b border-border bg-background text-muted-foreground"><tr>{columns.map((label, index) => <th key={index} scope="col" className="whitespace-nowrap px-4 py-3 text-[10px] font-bold uppercase tracking-wider">{label || <span className="sr-only">Actions</span>}</th>)}</tr></thead><tbody>{rows.slice(current * size, (current + 1) * size).map(row => <tr key={rowKey(row)} className="border-t border-border align-top transition-colors hover:bg-background/80 [&>td]:px-4 [&>td]:py-3">{render(row)}</tr>)}{!rows.length && <tr><td colSpan={columns.length} className="p-8 text-center text-muted-foreground">No recorded activity matches this period and filters.</td></tr>}</tbody></table></div><div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground"><span>{rows.length ? current * size + 1 : 0}–{Math.min((current + 1) * size, rows.length)} of {rows.length}</span><div className="flex items-center gap-2"><label>Rows <select className="rounded border bg-background p-1" value={size} onChange={event => { setSize(Number(event.target.value)); setPage(0); }}>{[25, 50, 100].map(value => <option key={value}>{value}</option>)}</select></label><Button size="sm" variant="outline" disabled={!current} onClick={() => setPage(current - 1)}>Previous</Button><span>{current + 1} / {pages}</span><Button size="sm" variant="outline" disabled={current + 1 >= pages} onClick={() => setPage(current + 1)}>Next</Button></div></div></div>;
}

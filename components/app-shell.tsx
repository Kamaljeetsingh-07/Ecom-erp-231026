'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { LayoutDashboard, Package, Astroid, FileText, Image as ImageIcon, ChevronLeft, ChevronRight, Building2, LogOut, User, Users, Wallet, Boxes, ShoppingCart, WalletCards, Merge, ClipboardList, ChartNoAxesCombined, Warehouse, TrendingUp, SlidersHorizontal, BookOpenText, Menu, Search, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { canModule, moduleForPath } from '@/lib/module-permissions';
import { cn } from '@/lib/utils';
import { useApp } from '@/lib/app-context';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetTitle, SheetDescription, SheetTrigger } from '@/components/ui/sheet';
import { DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { AppearanceMenu } from '@/components/appearance-provider';
import { CommandDialog, CommandInput, CommandList, CommandEmpty, CommandGroup, CommandItem } from '@/components/ui/command';
import { DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { toast } from '@/hooks/use-toast';
import type { UserRole } from '@/lib/supabase';

type NavItem = {
  href: string;
  label: string;
  icon: typeof Package;
  roles: UserRole[];
};

const NAV: NavItem[] = [
  { href: '/reports', label: 'Activity Reports', icon: ClipboardList, roles: ['admin', 'manager', 'data_executive', 'data_viewer', 'content_executive', 'image_executive'] },
  { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, roles: ['admin', 'content_executive', 'image_executive','manager', 'data_executive', 'data_viewer'] },
  { href: '/skus', label: 'SKU Management', icon: Package, roles: ['admin','manager'] },
  { href: '/pricing', label: 'Pricing Calculator', icon: TrendingUp, roles: ['admin', 'manager', 'data_executive'] },
  { href: '/pricing/policy', label: 'Pricing Policy', icon: SlidersHorizontal, roles: ['admin'] },
  { href: '/cms', label: 'Content (CMS)', icon: FileText, roles: ['admin', 'content_executive','manager'] },
  { href: '/images', label: 'Image Management', icon: ImageIcon, roles: ['admin', 'image_executive','manager'] },
  { href: '/purchases', label: 'Purchase', icon: ShoppingCart, roles: ['admin', 'manager', 'data_executive'] },
  { href: '/procurement', label: 'Procurement Tracker', icon: ClipboardList, roles: ['admin', 'manager', 'data_executive' , 'data_viewer'] },
  { href: '/inventory', label: 'Live Inventory', icon: Warehouse, roles: ['admin', 'manager', 'data_executive', 'data_viewer'] },
  { href: '/net-stock', label: 'Net Stock', icon: Boxes, roles: ['admin', 'manager', 'data_executive', 'data_viewer'] },
  { href: '/payments', label: 'Payments', icon: WalletCards, roles: ['admin', 'manager', 'data_executive'] },
  { href: '/ledger', label: 'Ledger', icon: BookOpenText, roles: ['admin', 'manager'] },
  { href: '/mrledger', label: 'Merged Ledger', icon: Merge, roles: ['admin'] },
  { href: '/receipts', label: 'Party Receipts', icon: Wallet, roles: ['admin', 'manager', 'data_executive'] },
  { href: '/sales', label: 'Sales Analysis', icon: ChartNoAxesCombined, roles: ['admin', 'manager', 'data_executive' , 'data_viewer'] },
  { href: '/ai', label: 'AI Reporter', icon: Astroid, roles: ['admin']},
  { href: '/admin', label: 'User Management', icon: Users, roles: ['admin'] },
];


const GROUPS = [
  { label: 'Overview', paths: ['/dashboard', '/reports', '/sales'] },
  { label: 'Product workspace', paths: ['/skus', '/pricing', '/pricing/policy', '/cms', '/images'] },
  { label: 'Supply chain', paths: ['/purchases', '/procurement', '/inventory', '/net-stock'] },
  { label: 'Finance', paths: ['/payments', '/receipts', '/ledger', '/mrledger'] },
  { label: 'Administration', paths: ['/ai', '/admin'] },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [navSearch, setNavSearch] = useState('');
  const [commandOpen, setCommandOpen] = useState(false);
  const router = useRouter();
  const pathname = usePathname();
  const { session, signOut, switchCompany } = useApp();
  useEffect(() => { try { setCollapsed(localStorage.getItem('erp-nav-collapsed') === 'true'); } catch {} }, []);
  useEffect(() => { setMobileOpen(false); }, [pathname]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); setCommandOpen((open) => !open); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  if (!session) return null;
  const activePath = [...NAV].sort((a,b) => b.href.length - a.href.length).find((item) => pathname === item.href || pathname.startsWith(item.href + '/'))?.href;
  const visibleNav = NAV.filter((item) => { const feature = moduleForPath(item.href); return feature && canModule(session, feature); });
  const current = NAV.find((item) => item.href === activePath);
  const group = GROUPS.find((item) => item.paths.includes(activePath || ''));
  const toggleSidebar = () => {
    setCollapsed(!collapsed);
    try { localStorage.setItem('erp-nav-collapsed', String(!collapsed)); } catch {}
  };
  const navigation = (compact: boolean) => <>
    <div className="flex h-14 shrink-0 items-center gap-2.5 border-b border-sidebar-accent px-3">
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded bg-sidebar-primary text-white"><Boxes className="h-5 w-5" /></div>
      {!compact && <div className="min-w-0"><div className="text-sm font-semibold tracking-tight text-white">ECommerce ERP</div><div className="text-[10px] uppercase tracking-[0.14em] text-sidebar-foreground/60">Operations workspace</div></div>}
    </div>
    {!compact && <div className="relative mx-3 my-3"><Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-sidebar-foreground/60" /><Input aria-label="Find a module" placeholder="Find a module…" value={navSearch} onChange={(event) => setNavSearch(event.target.value)} className="h-8 border-sidebar-accent bg-sidebar-accent pl-8 text-xs text-sidebar-foreground placeholder:text-sidebar-foreground/60" /></div>}
    <nav aria-label="Main navigation" className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-3 scrollbar-thin">
      {GROUPS.map((section) => {
        const items = visibleNav.filter((item) => section.paths.includes(item.href) && (compact || item.label.toLowerCase().includes(navSearch.toLowerCase())));
        if (!items.length) return null;
        return <div key={section.label} className="mt-2">
          {!compact && <p className="px-2 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wider text-sidebar-foreground/50">{section.label}</p>}
          {items.map((item) => { const Icon = item.icon; const active = activePath === item.href; return <Link key={item.href} href={item.href} onClick={() => setMobileOpen(false)} aria-current={active ? 'page' : undefined} title={compact ? item.label : undefined} aria-label={compact ? item.label : undefined} className={cn('erp-nav-link mb-0.5 flex items-center gap-2.5 rounded border-l-2 px-2 py-2 text-[13px] transition-colors', active ? 'border-sidebar-primary bg-sidebar-accent font-semibold text-white' : 'border-transparent text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-white', compact && 'justify-center px-1')}><Icon className="h-4 w-4 shrink-0" />{!compact && <span className="truncate">{item.label}</span>}</Link>; })}
        </div>;
      })}
      {!compact && !visibleNav.some((item) => item.label.toLowerCase().includes(navSearch.toLowerCase())) && <p className="p-3 text-xs text-sidebar-foreground/70">No matching modules</p>}
    </nav>
    {!compact && <div className="border-t border-sidebar-accent px-4 py-3 text-[11px] text-sidebar-foreground/60">Powered by KJ</div>}
  </>;
  return <div className="erp-shell flex overflow-hidden bg-background">
    <a href="#workspace" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-2 focus:z-[100] focus:rounded focus:bg-card focus:p-3">Skip to workspace</a>
    <aside className={cn('hidden min-h-0 shrink-0 flex-col overflow-hidden border-r border-sidebar-accent bg-sidebar text-sidebar-foreground lg:flex', collapsed ? 'w-14' : 'w-56')}>
      {navigation(collapsed)}
      <Button variant="ghost" className="mx-2 mb-2 shrink-0 justify-start text-sidebar-foreground hover:bg-sidebar-accent hover:text-white" onClick={toggleSidebar} aria-label={collapsed ? 'Expand navigation' : 'Collapse navigation'} title={collapsed ? 'Expand navigation' : 'Collapse navigation'}>{collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <><PanelLeftClose className="mr-2 h-4 w-4" />Collapse navigation</>}</Button>
    </aside>
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <header className="flex min-h-[3.5rem] shrink-0 items-center justify-between gap-2 border-b bg-card px-3 sm:px-4">
        <div className="flex min-w-0 items-center gap-2">
          <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
            <SheetTrigger asChild><Button variant="ghost" size="icon" className="shrink-0 lg:hidden" aria-label="Open navigation"><Menu className="h-5 w-5" /></Button></SheetTrigger>
            <SheetContent side="left" className="flex w-72 max-w-[85vw] flex-col gap-0 border-sidebar-accent bg-sidebar p-0 text-sidebar-foreground">
              <SheetTitle className="sr-only">Navigation</SheetTitle><SheetDescription className="sr-only">Choose a workspace module</SheetDescription>{navigation(false)}
            </SheetContent>
          </Sheet>
          <Building2 className="hidden h-4 w-4 shrink-0 text-primary sm:block" />
          {session.canSwitch ? <Select value={session.companyId} onValueChange={async (id) => { try { await switchCompany(id); } catch { toast({ title: 'Could not switch company', variant: 'destructive' }); } }}>
            <SelectTrigger aria-label="Current company" className="h-8 w-[min(48vw,260px)] border-transparent bg-transparent text-xs font-semibold"><SelectValue /></SelectTrigger>
            <SelectContent>{session.availableCompanies.map((company) => <SelectItem key={company.company_id} value={company.company_id}>{company.company_name} ({company.company_code})</SelectItem>)}</SelectContent>
          </Select> : <span className="max-w-[45vw] truncate text-sm font-semibold">{session.companyName}</span>}
          <span className="hidden border-l pl-3 text-[11px] uppercase tracking-wider text-muted-foreground xl:block">Enterprise workspace</span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button variant="outline" className="mr-2 hidden gap-2 text-xs text-muted-foreground md:inline-flex" onClick={() => setCommandOpen(true)}><Search className="h-3.5 w-3.5" />Go to module<kbd className="ml-3 rounded border bg-muted px-1 text-[10px]">Ctrl K</kbd></Button>
          <AppearanceMenu />
          <DropdownMenu><DropdownMenuTrigger asChild><Button variant="ghost" className="gap-2 px-2" aria-label="Account menu"><span className="flex h-7 w-7 items-center justify-center rounded bg-primary/10 text-xs font-bold text-primary">{(session.fullName || session.email).slice(0,2).toUpperCase()}</span><span className="hidden max-w-32 truncate text-xs sm:block">{session.fullName}</span></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="max-w-[90vw]"><DropdownMenuLabel><div>{session.fullName}</div><div className="mt-1 break-all text-xs font-normal text-muted-foreground">{session.email}</div><div className="mt-1 text-xs font-normal capitalize text-muted-foreground">{session.roles.map((role) => role.replace(/_/g, ' ')).join(', ')}</div></DropdownMenuLabel><DropdownMenuSeparator /><DropdownMenuItem onClick={() => void signOut().catch(() => toast({ title: 'Could not sign out', variant: 'destructive' }))}><LogOut className="mr-2 h-4 w-4" />Sign out</DropdownMenuItem></DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>
      <div className="flex h-8 shrink-0 items-center gap-2 border-b bg-card/60 px-3 text-[11px] text-muted-foreground sm:px-4" aria-label="Breadcrumb"><span className="hidden sm:inline">{group?.label || 'Workspace'}</span><ChevronRight className="hidden h-3 w-3 sm:block" /><span className="font-medium text-foreground">{current?.label || 'Analysis'}</span><span className="ml-auto truncate">{session.companyCode}</span></div>
      <main id="workspace" tabIndex={-1} className="min-h-0 min-w-0 flex-1 overflow-auto overscroll-contain outline-none scrollbar-thin"><div className="erp-workspace min-w-0 p-3 lg:p-4">{children}</div></main>
    </div>
    <CommandDialog open={commandOpen} onOpenChange={setCommandOpen}>
      <DialogTitle className="sr-only">Go to module</DialogTitle>
      <DialogDescription className="sr-only">Search modules available to your account. Use arrow keys and Enter to navigate.</DialogDescription>
      <CommandInput placeholder="Search modules…" aria-label="Search modules" />
      <CommandList>
        <CommandEmpty>No matching modules.</CommandEmpty>
        {GROUPS.map((section) => <CommandGroup key={section.label} heading={section.label}>
          {visibleNav.filter((item) => section.paths.includes(item.href)).map((item) => { const Icon = item.icon; return <CommandItem key={item.href} value={item.label} onSelect={() => { setCommandOpen(false); router.push(item.href); }}><Icon className="mr-2 h-4 w-4 text-primary" />{item.label}{activePath === item.href && <span className="ml-auto text-xs text-muted-foreground">Current</span>}</CommandItem>; })}
        </CommandGroup>)}
      </CommandList>
    </CommandDialog>
  </div>;
}

import clsx from 'clsx';
import { Banknote, Boxes, CalendarDays, Lightbulb, Plug, StickyNote, Building2, ChevronRight, ClipboardList, FileText, Gauge, KanbanSquare, LayoutDashboard, LogOut, Menu, Moon, Network, Package, Receipt, ScrollText, Search, Settings, ShoppingCart, Sun, Target, Truck, UserCog, Users, Wallet } from 'lucide-react';
import { FormEvent, ReactNode, useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { NotificationBell } from '../components/NotificationBell';
import { useAuth } from '../lib/auth';

interface NavItem {
  to: string;
  label: string;
  icon: ReactNode;
  show: boolean;
}

const crumbs: Record<string, string> = {
  dashboard: 'Dashboard', leads: 'Leads', customers: 'Customers', pipeline: 'Pipeline', targets: 'Sales targets',
  team: 'Team', audit: 'Audit log', settings: 'Company settings', group: 'Group overview', companies: 'Companies',
  calendar: 'Calendar', notes: 'Notes', boards: 'Idea boards', integrations: 'Integrations', notifications: 'Notifications',
  quotations: 'Quotations', invoices: 'Invoices', products: 'Products', inventory: 'Inventory', purchasing: 'Purchasing', suppliers: 'Suppliers', expenses: 'Expenses', finance: 'Finance',
};

export function AppLayout() {
  const auth = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const [open, setOpen] = useState(false);
  const [dark, setDark] = useState(() => localStorage.getItem('pg_theme') === 'dark');
  const [search, setSearch] = useState('');

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    localStorage.setItem('pg_theme', dark ? 'dark' : 'light');
  }, [dark]);
  useEffect(() => setOpen(false), [loc.pathname]);

  const sections: { title?: string; items: NavItem[] }[] = [
    {
      items: [{ to: '/dashboard', label: 'Dashboard', icon: <LayoutDashboard className="h-4 w-4" />, show: auth.can('dashboard:read') }],
    },
    {
      title: 'Workspace',
      items: [
        { to: '/calendar', label: 'Calendar', icon: <CalendarDays className="h-4 w-4" />, show: auth.can('calendar:read') },
        { to: '/notes', label: 'Notes', icon: <StickyNote className="h-4 w-4" />, show: auth.can('note:read') },
        { to: '/boards', label: 'Idea boards', icon: <Lightbulb className="h-4 w-4" />, show: auth.can('board:read') },
      ],
    },
    {
      title: 'CRM',
      items: [
        { to: '/leads', label: 'Leads', icon: <ClipboardList className="h-4 w-4" />, show: auth.can('lead:read') },
        { to: '/customers', label: 'Customers', icon: <Users className="h-4 w-4" />, show: auth.can('customer:read') },
        { to: '/pipeline', label: 'Pipeline', icon: <KanbanSquare className="h-4 w-4" />, show: auth.can('deal:read') },
        { to: '/targets', label: 'Sales targets', icon: <Target className="h-4 w-4" />, show: auth.can('target:read') },
      ],
    },
    {
      title: 'Sales & finance',
      items: [
        { to: '/quotations', label: 'Quotations', icon: <FileText className="h-4 w-4" />, show: auth.can('quotation:read') },
        { to: '/invoices', label: 'Invoices', icon: <Receipt className="h-4 w-4" />, show: auth.can('invoice:read') },
        { to: '/expenses', label: 'Expenses', icon: <Wallet className="h-4 w-4" />, show: auth.can('expense:read') },
        { to: '/finance', label: 'Finance', icon: <Banknote className="h-4 w-4" />, show: auth.can('finance:read') },
      ],
    },
    {
      title: 'Inventory',
      items: [
        { to: '/products', label: 'Products', icon: <Package className="h-4 w-4" />, show: auth.can('product:read') },
        { to: '/inventory', label: 'Stock', icon: <Boxes className="h-4 w-4" />, show: auth.can('inventory:read') },
        { to: '/purchasing', label: 'Purchasing', icon: <ShoppingCart className="h-4 w-4" />, show: auth.can('purchase:read') },
        { to: '/suppliers', label: 'Suppliers', icon: <Truck className="h-4 w-4" />, show: auth.can('supplier:read') },
      ],
    },
    {
      title: 'Administration',
      items: [
        { to: '/integrations', label: 'Integrations', icon: <Plug className="h-4 w-4" />, show: auth.can('integration:read') },
        { to: '/team', label: 'Team & roles', icon: <UserCog className="h-4 w-4" />, show: auth.can('user:read') },
        { to: '/audit', label: 'Audit log', icon: <ScrollText className="h-4 w-4" />, show: auth.can('audit:read') },
        { to: '/settings', label: 'Company settings', icon: <Settings className="h-4 w-4" />, show: auth.can('company:read') },
      ],
    },
  ]
    .map((sec) => ({ ...sec, items: sec.items.filter((i) => i.show) }))
    .filter((sec) => sec.items.length > 0);
  const groupItems: NavItem[] = [
    { to: '/group', label: 'Group overview', icon: <Gauge className="h-4 w-4" />, show: auth.canOrg('group:read') },
    { to: '/companies', label: 'Companies', icon: <Building2 className="h-4 w-4" />, show: auth.canOrg('company:read') },
  ].filter((i) => i.show);

  const segment = loc.pathname.split('/')[1] ?? '';
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (search.trim() && auth.can('lead:read')) nav(`/leads?q=${encodeURIComponent(search.trim())}`);
  };

  const link = (i: NavItem) => (
    <NavLink
      key={i.to}
      to={i.to}
      className={({ isActive }) =>
        clsx('flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition', isActive ? 'bg-blue-600 text-white' : 'text-slate-300 hover:bg-navy-800 hover:text-white')
      }
    >
      {i.icon}
      {i.label}
    </NavLink>
  );

  return (
    <div className="flex h-full print:block print:h-auto">
      <aside className={clsx('print:hidden fixed inset-y-0 left-0 z-40 flex w-64 flex-col bg-navy-950 p-4 transition-transform md:static md:translate-x-0', open ? 'translate-x-0' : '-translate-x-full')}>
        <Link to="/" className="mb-6 flex items-center gap-2 px-2 text-white">
          <Network className="h-6 w-6 text-blue-400" />
          <span className="text-lg font-semibold tracking-tight">POEAGE GROUPS</span>
        </Link>
        <nav className="flex-1 space-y-1 overflow-y-auto" aria-label="Main">
          {sections.map((sec, i) => (
            <div key={sec.title ?? i} className="space-y-1">
              {sec.title && <p className="px-3 pt-4 pb-1 text-xs font-semibold uppercase tracking-wider text-slate-500">{sec.title}</p>}
              {sec.items.map(link)}
            </div>
          ))}
          {groupItems.length > 0 && <p className="px-3 pt-5 pb-1 text-xs font-semibold uppercase tracking-wider text-slate-500">Group admin</p>}
          {groupItems.map(link)}
        </nav>
        <p className="px-2 pt-4 text-xs text-slate-500">Signed in as {auth.user?.email}</p>
      </aside>
      {open && <div className="fixed inset-0 z-30 bg-slate-950/50 md:hidden" onClick={() => setOpen(false)} />}

      <div className="flex min-w-0 flex-1 flex-col print:block">
        <header className="print:hidden flex items-center gap-3 border-b border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
          <button className="rounded p-1.5 hover:bg-slate-100 md:hidden dark:hover:bg-slate-800" aria-label="Open menu" onClick={() => setOpen(true)}>
            <Menu className="h-5 w-5" />
          </button>
          <nav aria-label="Breadcrumb" className="hidden items-center gap-1 text-sm text-slate-500 sm:flex">
            <span>{auth.membership?.company.name ?? 'Poeage Groups'}</span>
            <ChevronRight className="h-3.5 w-3.5" />
            <span className="font-medium text-slate-800 dark:text-slate-100">{crumbs[segment] ?? 'Home'}</span>
          </nav>
          <form onSubmit={submit} className="ml-auto hidden max-w-xs flex-1 md:block" role="search">
            <div className="relative">
              <Search className="absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search leads…" aria-label="Global search" className="w-full rounded-lg border border-slate-300 bg-slate-50 py-2 pr-3 pl-9 text-sm dark:border-slate-700 dark:bg-slate-800" />
            </div>
          </form>
          {auth.memberships.length > 0 && (
            <select aria-label="Switch company" value={auth.companyId ?? ''} onChange={(e) => auth.switchCompany(e.target.value)} className="max-w-48 rounded-lg border border-slate-300 bg-white px-2 py-2 text-sm dark:border-slate-700 dark:bg-slate-800">
              {auth.memberships.map((m) => (
                <option key={m.company.id} value={m.company.id}>
                  {m.company.name}
                </option>
              ))}
            </select>
          )}
          {auth.membership && <NotificationBell />}
          <button onClick={() => setDark(!dark)} aria-label="Toggle dark mode" className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800">
            {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
          <button onClick={() => auth.signOut().then(() => nav('/login'))} aria-label="Sign out" className="flex items-center gap-1 rounded-lg px-2 py-2 text-sm text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800">
            <LogOut className="h-4 w-4" /> <span className="hidden sm:inline">Sign out</span>
          </button>
        </header>
        <main className="flex-1 overflow-y-auto p-4 md:p-8 print:overflow-visible print:p-0">
          <Outlet key={auth.companyId ?? 'none'} />
        </main>
      </div>
    </div>
  );
}

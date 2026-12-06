import { useQuery } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Card, ErrorBox, PageHeader, Select, Spinner } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { inr } from '../lib/utils';
import { useState, ReactNode } from 'react';

export interface TargetProgress {
  id: string; name: string; metric: 'REVENUE' | 'DEALS_WON'; periodStart: string; periodEnd: string; targetValue: string; achieved: string; percent: number;
}

interface DashboardData {
  leads: { total: number; inPeriod: number; byStatus: Record<string, number>; bySource: { source: string; count: number }[]; conversionRate: number };
  customers: number;
  deals: { openCount: number; openValue: string; wonCount: number; wonValue: string; byStage: { stage: string; kind: string; count: number; value: string }[] };
  followUpsDue: number;
  targets: TargetProgress[];
}

const COLORS = ['#2563eb', '#7c3aed', '#059669', '#d97706', '#dc2626', '#0891b2'];

export function Kpi({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <p className="text-sm text-slate-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold tracking-tight">{value}</p>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </motion.div>
  );
}

export function TargetBar({ t }: { t: TargetProgress }) {
  const pct = Math.min(100, t.percent);
  const fmt = (v: string) => (t.metric === 'REVENUE' ? inr(v) : String(Number(v)));
  return (
    <div>
      <div className="mb-1 flex justify-between text-sm">
        <span className="font-medium">{t.name}</span>
        <span className="text-slate-500">{fmt(t.achieved)} / {fmt(t.targetValue)} ({t.percent}%)</span>
      </div>
      <div className="h-2.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={t.name}>
        <div className="h-full rounded-full bg-blue-600 transition-all" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function DashboardPage() {
  const { companyId } = useAuth();
  const [days, setDays] = useState(30);
  const q = useQuery({
    queryKey: ['dashboard', companyId, days],
    queryFn: () => api.get<DashboardData>(`/dashboard?from=${encodeURIComponent(new Date(Date.now() - days * 86_400_000).toISOString())}`),
  });
  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorBox error={q.error} />;
  const d = q.data;

  return (
    <>
      <PageHeader
        title="Dashboard"
        subtitle="Live figures from your CRM records"
        actions={
          <Select aria-label="Period" value={days} onChange={(e) => setDays(Number(e.target.value))} className="w-40">
            <option value={7}>Last 7 days</option>
            <option value={30}>Last 30 days</option>
            <option value={90}>Last 90 days</option>
            <option value={365}>Last 12 months</option>
          </Select>
        }
      />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Total leads" value={d.leads.total} hint={`${d.leads.inPeriod} new in period`} />
        <Kpi label="Lead conversion" value={`${d.leads.conversionRate}%`} hint="Converted ÷ all leads" />
        <Kpi label="Open pipeline" value={inr(d.deals.openValue)} hint={`${d.deals.openCount} open deals`} />
        <Kpi label="Revenue won" value={inr(d.deals.wonValue)} hint={`${d.deals.wonCount} deals won in period`} />
        <Kpi label="Customers" value={d.customers} />
        <Kpi label="Follow-ups due" value={d.followUpsDue} hint="Assigned to you" />
      </div>

      {d.targets.length > 0 && (
        <Card className="mt-6" title="Sales targets">
          <div className="space-y-4">{d.targets.map((t) => <TargetBar key={t.id} t={t} />)}</div>
        </Card>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card title="New leads by source">
          {d.leads.bySource.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-500">No leads in this period.</p>
          ) : (
            <div className="h-64">
              <ResponsiveContainer>
                <PieChart>
                  <Pie data={d.leads.bySource} dataKey="count" nameKey="source" outerRadius={90} label={(p: { name?: string; value?: number }) => `${p.name} (${p.value})`}>
                    {d.leads.bySource.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>
        <Card title="Pipeline value by stage">
          <div className="h-64">
            <ResponsiveContainer>
              <BarChart data={d.deals.byStage.map((s) => ({ stage: s.stage, value: Number(s.value) }))}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="stage" tick={{ fontSize: 11 }} interval={0} angle={-25} textAnchor="end" height={60} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip formatter={(v) => inr(Number(v))} />
                <Bar dataKey="value" fill="#2563eb" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>
    </>
  );
}

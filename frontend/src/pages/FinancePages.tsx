import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { z } from 'zod';
import { Badge, Button, Card, EmptyState, ErrorBox, Field, Input, Modal, PageHeader, Pagination, Select, Spinner, Table, Td, Th, statusTone } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Paged, clean, dateFmt, inr } from '../lib/utils';
import { Kpi } from './DashboardPage';

interface Summary {
  income: string; expenses: string; netCashFlow: string;
  invoiced: { count: number; total: string; gstCollected: string };
  receivables: { outstanding: string; overdue: string; openInvoices: number; aging: { current: string; days1to30: string; days31to60: string; days61plus: string } };
  payables: { unpaidExpenses: string };
  monthly: { month: string; income: string; expenses: string; net: string }[];
  expensesByCategory: { category: string; amount: string }[];
}

export function FinancePage() {
  const { companyId } = useAuth();
  const [days, setDays] = useState(30);
  const q = useQuery({
    queryKey: ['finance', companyId, days],
    queryFn: () => api.get<Summary>(`/finance/summary?from=${encodeURIComponent(new Date(Date.now() - days * 86_400_000).toISOString())}`),
  });
  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorBox error={q.error} />;
  const s = q.data;
  const a = s.receivables.aging;
  return (
    <>
      <PageHeader title="Finance" subtitle="Cash flow, receivables and payables from your invoices, payments and expenses" actions={
        <Select aria-label="Period" value={days} onChange={(e) => setDays(Number(e.target.value))} className="w-44"><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option><option value={180}>Last 6 months</option><option value={365}>Last 12 months</option></Select>
      } />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Money received" value={inr(s.income)} hint="Payments recorded in period" />
        <Kpi label="Expenses paid" value={inr(s.expenses)} />
        <Kpi label="Net cash flow" value={<span className={Number(s.netCashFlow) < 0 ? 'text-red-600' : ''}>{inr(s.netCashFlow)}</span>} />
        <Kpi label="Invoiced" value={inr(s.invoiced.total)} hint={`${s.invoiced.count} invoices · GST ${inr(s.invoiced.gstCollected)}`} />
        <Kpi label="Receivable" value={inr(s.receivables.outstanding)} hint={`${s.receivables.openInvoices} open invoices`} />
        <Kpi label="Overdue" value={<span className={Number(s.receivables.overdue) > 0 ? 'text-red-600' : ''}>{inr(s.receivables.overdue)}</span>} />
        <Kpi label="Payable (unpaid expenses)" value={inr(s.payables.unpaidExpenses)} />
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card title="Monthly cash flow">
          {s.monthly.length === 0 ? <p className="py-10 text-center text-sm text-slate-500">No payments or expenses in this period.</p> : (
            <div className="h-64"><ResponsiveContainer><BarChart data={s.monthly.map((m) => ({ month: m.month, Received: Number(m.income), Spent: Number(m.expenses) }))}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="month" tick={{ fontSize: 11 }} /><YAxis tick={{ fontSize: 11 }} /><Tooltip formatter={(v) => inr(Number(v))} /><Legend /><Bar dataKey="Received" fill="#2563eb" radius={[4, 4, 0, 0]} /><Bar dataKey="Spent" fill="#f59e0b" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer></div>
          )}
        </Card>
        <Card title="Receivables ageing">
          <dl className="space-y-3 text-sm">
            {([['Not yet due', a.current], ['1–30 days overdue', a.days1to30], ['31–60 days overdue', a.days31to60], ['61+ days overdue', a.days61plus]] as const).map(([k, v]) => <div key={k} className="flex justify-between"><dt className="text-slate-500">{k}</dt><dd className="font-medium">{inr(v)}</dd></div>)}
          </dl>
        </Card>
        <Card title="Expenses by category" className="lg:col-span-2">
          {s.expensesByCategory.length === 0 ? <p className="text-sm text-slate-500">No paid expenses in this period.</p> : (
            <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800">{s.expensesByCategory.map((c) => <li key={c.category} className="flex justify-between py-2"><span>{c.category}</span><span className="font-medium">{inr(c.amount)}</span></li>)}</ul>
          )}
        </Card>
      </div>
    </>
  );
}

interface Expense { id: string; category: string; description: string; amount: string; taxAmount: string; date: string; vendor: string | null; status: 'PAID' | 'UNPAID' }
const money = z.string().regex(/^\d{1,12}(\.\d{1,2})?$/, 'Up to 2 decimals');
const schema = z.object({
  category: z.string().min(2, 'Required').max(80), description: z.string().min(2, 'Required').max(300), amount: money,
  taxAmount: z.union([z.literal(''), money]), date: z.string(), vendor: z.string().max(160), status: z.enum(['PAID', 'UNPAID']),
});

export function ExpensesPage() {
  const { can, companyId } = useAuth();
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [category, setCategory] = useState('');
  const [editing, setEditing] = useState<Expense | 'new' | null>(null);
  const [exportError, setExportError] = useState<unknown>(null);
  const filters = clean({ status, category }) as Record<string, string>;
  const qs = new URLSearchParams({ ...filters, page: String(page) }).toString();
  const q = useQuery({ queryKey: ['expenses', companyId, qs], queryFn: () => api.get<Paged<Expense> & { totalAmount: string }>(`/expenses?${qs}`) });
  const ex = editing && editing !== 'new' ? editing : undefined;
  const { register, handleSubmit, formState } = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    values: { category: ex?.category ?? '', description: ex?.description ?? '', amount: ex ? Number(ex.amount).toFixed(2) : '', taxAmount: ex && Number(ex.taxAmount) ? Number(ex.taxAmount).toFixed(2) : '', date: (ex?.date ?? new Date().toISOString()).slice(0, 10), vendor: ex?.vendor ?? '', status: ex?.status ?? 'PAID' },
  });
  const refresh = () => { qc.invalidateQueries({ queryKey: ['expenses'] }); qc.invalidateQueries({ queryKey: ['finance'] }); };
  const save = useMutation({
    mutationFn: (v: z.infer<typeof schema>) => { const body = { ...clean(v), date: new Date(v.date).toISOString() }; return ex ? api.patch(`/expenses/${ex.id}`, body) : api.post('/expenses', body); },
    onSuccess: () => { refresh(); setEditing(null); },
  });
  const del = useMutation({ mutationFn: (id: string) => api.delete(`/expenses/${id}`), onSuccess: refresh });
  const markPaid = useMutation({ mutationFn: (id: string) => api.patch(`/expenses/${id}`, { status: 'PAID' }), onSuccess: refresh });
  return (
    <>
      <PageHeader title="Expenses" subtitle="Record costs and track unpaid bills" actions={<>
        {can('expense:export') && <Button variant="secondary" onClick={() => { setExportError(null); api.download(`/expenses/export?${new URLSearchParams(filters)}`, 'expenses.csv').catch(setExportError); }}><Download className="h-4 w-4" /> Export</Button>}
        {can('expense:create') && <Button onClick={() => setEditing('new')}><Plus className="h-4 w-4" /> New expense</Button>}
      </>} />
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Input aria-label="Filter by category" placeholder="Category…" value={category} onChange={(e) => { setCategory(e.target.value); setPage(1); }} />
        <Select aria-label="Filter by status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">All</option><option>PAID</option><option>UNPAID</option></Select>
        {q.data && <p className="self-center text-sm text-slate-500">Total of filtered expenses: <strong>{inr(q.data.totalAmount)}</strong></p>}
      </div>
      <ErrorBox error={exportError ?? del.error ?? markPaid.error} />
      {q.isLoading ? <Spinner /> : q.error ? <ErrorBox error={q.error} /> : q.data && q.data.items.length === 0 ? <EmptyState title="No expenses recorded" /> : q.data && (
        <>
          <Table>
            <thead><tr><Th>Date</Th><Th>Category</Th><Th>Description</Th><Th>Vendor</Th><Th>Status</Th><Th className="text-right">Amount</Th><Th /></tr></thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {q.data.items.map((e) => (
                <tr key={e.id}><Td>{dateFmt(e.date)}</Td><Td>{e.category}</Td><Td>{e.description}</Td><Td>{e.vendor ?? '—'}</Td><Td><Badge tone={statusTone(e.status)}>{e.status}</Badge></Td><Td className="text-right">{inr(e.amount)}</Td>
                  <Td className="text-right"><div className="flex justify-end gap-1">
                    {e.status === 'UNPAID' && can('expense:update') && <Button variant="ghost" onClick={() => markPaid.mutate(e.id)}>Mark paid</Button>}
                    {can('expense:update') && <Button variant="ghost" aria-label="Edit expense" onClick={() => setEditing(e)}><Pencil className="h-4 w-4" /></Button>}
                    {can('expense:delete') && <Button variant="ghost" aria-label="Delete expense" onClick={() => confirm('Delete this expense?') && del.mutate(e.id)}><Trash2 className="h-4 w-4" /></Button>}
                  </div></Td></tr>
              ))}
            </tbody>
          </Table>
          <Pagination page={q.data.page} pageSize={q.data.pageSize} total={q.data.total} onPage={setPage} />
        </>
      )}
      <Modal open={!!editing} onClose={() => setEditing(null)} title={ex ? 'Edit expense' : 'New expense'}>
        <form className="space-y-4" onSubmit={handleSubmit((v) => save.mutate(v))}>
          <ErrorBox error={save.error} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Category *" error={formState.errors.category?.message}><Input list="exp-cats" {...register('category')} /><datalist id="exp-cats">{['Rent', 'Salaries', 'Utilities', 'Travel', 'Marketing', 'Software', 'Supplies', 'Taxes'].map((c) => <option key={c} value={c} />)}</datalist></Field>
            <Field label="Date"><Input type="date" {...register('date')} /></Field>
          </div>
          <Field label="Description *" error={formState.errors.description?.message}><Input {...register('description')} /></Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Amount incl. tax (₹) *" error={formState.errors.amount?.message}><Input inputMode="decimal" {...register('amount')} /></Field>
            <Field label="Of which GST (₹)" error={formState.errors.taxAmount?.message}><Input inputMode="decimal" {...register('taxAmount')} /></Field>
            <Field label="Vendor"><Input {...register('vendor')} /></Field>
            <Field label="Status"><Select {...register('status')}><option value="PAID">Paid</option><option value="UNPAID">Unpaid (payable)</option></Select></Field>
          </div>
          <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={() => setEditing(null)}>Cancel</Button><Button type="submit" loading={save.isPending}>Save</Button></div>
        </form>
      </Modal>
    </>
  );
}

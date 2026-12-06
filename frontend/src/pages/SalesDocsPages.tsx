import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Check, Download, FileText, Pencil, Plus, Printer, Send, Trash2, X } from 'lucide-react';
import { ReactNode, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { z } from 'zod';
import { DocFormValues, DocumentForm, emptyLine, linesToPayload } from '../components/DocumentForm';
import { Badge, Button, Card, EmptyState, ErrorBox, Field, Input, Modal, PageHeader, Pagination, Select, Spinner, Table, Td, Th, statusTone } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Paged, clean, dateFmt, inr } from '../lib/utils';

interface DocLine { id: string; description: string; hsnCode: string | null; quantity: string; unitPrice: string; discountPct: string; taxRate: string; taxable: string; taxAmount: string; total: string; productId: string | null }
interface Gst { cgst: string | null; sgst: string | null; igst: string | null }
interface Customer { id: string; name: string; businessName: string | null; gstin: string | null; stateCode: string | null; address: string | null; email: string | null; phone: string | null }
interface Quotation {
  id: string; number: string; status: string; issueDate: string; validUntil: string | null; notes: string | null; subtotal: string; discountTotal: string; taxTotal: string; total: string;
  gstType: string; gst: Gst; customer: Customer; items: DocLine[]; invoiceId: string | null; customerId: string;
}
interface Payment { id: string; amount: string; method: string; reference: string | null; paidAt: string }
interface Invoice {
  id: string; number: string | null; status: string; issueDate: string; dueDate: string; notes: string | null; subtotal: string; discountTotal: string; taxTotal: string; total: string; amountPaid: string;
  balance: string; isOverdue: boolean; gstType: string; gst: Gst; customer: Customer; items: DocLine[]; payments: Payment[]; quotationId: string | null; customerId: string;
  company: { name: string; legalName: string | null; gstin: string | null; stateCode: string | null; website: string | null };
}
type Row = { id: string; number: string | null; status: string; total: string; customer: { id: string; name: string }; createdAt: string };

const isoDate = (d: string) => (d ? new Date(d).toISOString() : undefined);
const toLines = (items: DocLine[]) => items.map((i) => ({ productId: i.productId ?? '', description: i.description, quantity: String(Number(i.quantity)), unitPrice: Number(i.unitPrice).toFixed(2), discountPct: String(Number(i.discountPct)), taxRate: String(Number(i.taxRate)), hsnCode: i.hsnCode ?? '' }));

function Totals({ d }: { d: { subtotal: string; discountTotal: string; taxTotal: string; total: string; gstType: string; gst: Gst } }) {
  return (
    <dl className="ml-auto max-w-xs space-y-1 text-sm">
      <div className="flex justify-between"><dt className="text-slate-500">Subtotal</dt><dd>{inr(d.subtotal)}</dd></div>
      {Number(d.discountTotal) > 0 && <div className="flex justify-between"><dt className="text-slate-500">Discount</dt><dd>− {inr(d.discountTotal)}</dd></div>}
      {d.gstType === 'UNSPECIFIED' ? (
        <div className="flex justify-between"><dt className="text-slate-500">GST</dt><dd>{inr(d.taxTotal)}</dd></div>
      ) : d.gstType === 'INTRA' ? (
        <>
          <div className="flex justify-between"><dt className="text-slate-500">CGST</dt><dd>{inr(d.gst.cgst)}</dd></div>
          <div className="flex justify-between"><dt className="text-slate-500">SGST</dt><dd>{inr(d.gst.sgst)}</dd></div>
        </>
      ) : (
        <div className="flex justify-between"><dt className="text-slate-500">IGST</dt><dd>{inr(d.gst.igst)}</dd></div>
      )}
      <div className="flex justify-between border-t border-slate-200 pt-2 text-base font-semibold dark:border-slate-700"><dt>Total</dt><dd>{inr(d.total)}</dd></div>
    </dl>
  );
}

function LinesTable({ items }: { items: DocLine[] }) {
  return (
    <Table>
      <thead><tr><Th>#</Th><Th>Description</Th><Th>HSN</Th><Th>Qty</Th><Th>Rate</Th><Th>Disc %</Th><Th>GST %</Th><Th className="text-right">Amount</Th></tr></thead>
      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
        {items.map((l, i) => (
          <tr key={l.id}><Td>{i + 1}</Td><Td>{l.description}</Td><Td>{l.hsnCode ?? '—'}</Td><Td>{Number(l.quantity)}</Td><Td>{inr(l.unitPrice)}</Td><Td>{Number(l.discountPct)}</Td><Td>{Number(l.taxRate)}</Td><Td className="text-right">{inr(l.total)}</Td></tr>
        ))}
      </tbody>
    </Table>
  );
}

function Party({ c }: { c: Customer }) {
  return (
    <div className="text-sm">
      <p className="font-semibold">{c.name}</p>
      {c.businessName && <p>{c.businessName}</p>}
      {c.address && <p className="text-slate-500">{c.address}</p>}
      {c.gstin && <p className="text-slate-500">GSTIN: {c.gstin}</p>}
      {c.email && <p className="text-slate-500">{c.email}</p>}
    </div>
  );
}

function ListShell({ title, subtitle, actions, children }: { title: string; subtitle: string; actions: ReactNode; children: ReactNode }) {
  return (<><PageHeader title={title} subtitle={subtitle} actions={actions} />{children}</>);
}

/* -------------------------------- Quotations ------------------------------- */

export function QuotationsPage() {
  const { can, companyId } = useAuth();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const qs = new URLSearchParams({ ...clean({ status, q: search }) as Record<string, string>, page: String(page) }).toString();
  const q = useQuery({ queryKey: ['quotations', companyId, qs], queryFn: () => api.get<Paged<Row & { validUntil: string | null }>>(`/quotations?${qs}`) });
  return (
    <ListShell title="Quotations" subtitle="Draft, approve and send quotes, then convert them to invoices" actions={can('quotation:create') && <Link to="/quotations/new"><Button><Plus className="h-4 w-4" /> New quotation</Button></Link>}>
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Input aria-label="Search quotations" placeholder="Search number or customer…" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
        <Select aria-label="Filter by status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="">All statuses</option>{['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'SENT', 'ACCEPTED', 'REJECTED', 'CONVERTED'].map((s) => <option key={s}>{s}</option>)}
        </Select>
      </div>
      {q.isLoading ? <Spinner /> : q.error ? <ErrorBox error={q.error} /> : q.data && q.data.items.length === 0 ? <EmptyState title="No quotations yet" hint="Create a quotation for a customer to start the approval workflow." /> : q.data && (
        <>
          <Table>
            <thead><tr><Th>Number</Th><Th>Customer</Th><Th>Status</Th><Th>Valid until</Th><Th className="text-right">Total</Th></tr></thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {q.data.items.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                  <Td><Link className="font-medium text-blue-600 hover:underline" to={`/quotations/${r.id}`}>{r.number}</Link></Td><Td>{r.customer.name}</Td>
                  <Td><Badge tone={statusTone(r.status)}>{r.status.replace('_', ' ')}</Badge></Td><Td>{dateFmt(r.validUntil)}</Td><Td className="text-right">{inr(r.total)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <Pagination page={q.data.page} pageSize={q.data.pageSize} total={q.data.total} onPage={setPage} />
        </>
      )}
    </ListShell>
  );
}

export function QuotationEditPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const { companyId } = useAuth();
  const existing = useQuery({ queryKey: ['quotation', companyId, id], queryFn: () => api.get<Quotation>(`/quotations/${id}`), enabled: !!id });
  const save = useMutation({
    mutationFn: (v: DocFormValues) => {
      const body = { customerId: v.customerId, ...(v.date ? { validUntil: isoDate(v.date) } : {}), ...(v.notes ? { notes: v.notes } : {}), items: linesToPayload(v.lines) };
      return id ? api.patch<Quotation>(`/quotations/${id}`, body) : api.post<Quotation>('/quotations', body);
    },
    onSuccess: (q) => { qc.invalidateQueries({ queryKey: ['quotations'] }); qc.invalidateQueries({ queryKey: ['quotation'] }); nav(`/quotations/${q.id}`); },
  });
  if (id && existing.isLoading) return <Spinner />;
  if (id && (existing.error || !existing.data)) return <ErrorBox error={existing.error} />;
  const e = existing.data;
  return (
    <>
      <PageHeader title={e ? `Edit ${e.number}` : 'New quotation'} />
      <Card>
        <DocumentForm
          kind="quotation" saving={save.isPending} error={save.error} onCancel={() => nav(-1)} onSubmit={(v) => save.mutate(v)}
          initial={{ customerId: e?.customerId ?? '', date: e?.validUntil?.slice(0, 10) ?? '', notes: e?.notes ?? '', lines: e ? toLines(e.items) : [emptyLine()] }}
        />
      </Card>
    </>
  );
}

export function QuotationDetailPage() {
  const { id = '' } = useParams();
  const { can, companyId } = useAuth();
  const nav = useNavigate();
  const qc = useQueryClient();
  const key = ['quotation', companyId, id];
  const q = useQuery({ queryKey: key, queryFn: () => api.get<Quotation>(`/quotations/${id}`) });
  const refresh = () => { qc.invalidateQueries({ queryKey: key }); qc.invalidateQueries({ queryKey: ['quotations'] }); };
  const act = useMutation({ mutationFn: (a: string) => api.post(`/quotations/${id}/${a}`, a === 'convert' ? {} : undefined), onSuccess: (r, a) => { refresh(); if (a === 'convert') { qc.invalidateQueries({ queryKey: ['invoices'] }); nav(`/invoices/${(r as Invoice).id}`); } } });
  const del = useMutation({ mutationFn: () => api.delete(`/quotations/${id}`), onSuccess: () => { refresh(); nav('/quotations'); } });
  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorBox error={q.error} />;
  const d = q.data;
  const btn = (label: string, action: string, icon: ReactNode, variant: 'primary' | 'secondary' | 'danger' = 'primary') => (
    <Button variant={variant} loading={act.isPending && act.variables === action} onClick={() => act.mutate(action)}>{icon}{label}</Button>
  );
  return (
    <>
      <Link to="/quotations" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800 print:hidden"><ArrowLeft className="h-4 w-4" /> Quotations</Link>
      <PageHeader
        title={d.number} subtitle={`${d.customer.name} · ${dateFmt(d.issueDate)}`}
        actions={<div className="flex flex-wrap items-center gap-2 print:hidden">
          <Badge tone={statusTone(d.status)}>{d.status.replace('_', ' ')}</Badge>
          {(d.status === 'DRAFT' || d.status === 'REJECTED') && can('quotation:update') && <Link to={`/quotations/${id}/edit`}><Button variant="secondary"><Pencil className="h-4 w-4" /> Edit</Button></Link>}
          {d.status === 'DRAFT' && can('quotation:update') && btn('Submit for approval', 'submit', <Send className="h-4 w-4" />)}
          {d.status === 'PENDING_APPROVAL' && can('quotation:approve') && <>{btn('Approve', 'approve', <Check className="h-4 w-4" />)}{btn('Reject', 'reject', <X className="h-4 w-4" />, 'danger')}</>}
          {d.status === 'APPROVED' && can('quotation:update') && btn('Mark as sent', 'send', <Send className="h-4 w-4" />, 'secondary')}
          {(d.status === 'APPROVED' || d.status === 'SENT') && can('quotation:update') && btn('Mark accepted', 'accept', <Check className="h-4 w-4" />, 'secondary')}
          {['APPROVED', 'SENT', 'ACCEPTED'].includes(d.status) && can('quotation:update') && can('invoice:create') && btn('Convert to invoice', 'convert', <FileText className="h-4 w-4" />)}
          {d.status === 'CONVERTED' && d.invoiceId && can('invoice:read') && <Link to={`/invoices/${d.invoiceId}`}><Button variant="secondary">View invoice</Button></Link>}
          {d.status === 'DRAFT' && can('quotation:delete') && <Button variant="danger" loading={del.isPending} onClick={() => confirm('Delete this quotation?') && del.mutate()}><Trash2 className="h-4 w-4" /></Button>}
          <Button variant="secondary" onClick={() => window.print()}><Printer className="h-4 w-4" /> Print / PDF</Button>
        </div>}
      />
      <ErrorBox error={act.error ?? del.error} />
      <Card>
        <div className="mb-5 grid gap-4 sm:grid-cols-2"><Party c={d.customer} /><div className="text-sm sm:text-right"><p>Valid until: {dateFmt(d.validUntil)}</p></div></div>
        <LinesTable items={d.items} />
        <div className="mt-5"><Totals d={d} /></div>
        {d.notes && <p className="mt-5 text-sm whitespace-pre-wrap text-slate-600 dark:text-slate-300">{d.notes}</p>}
      </Card>
    </>
  );
}

/* --------------------------------- Invoices -------------------------------- */

export function InvoicesPage() {
  const { can, companyId } = useAuth();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [overdue, setOverdue] = useState(false);
  const [search, setSearch] = useState('');
  const [exportError, setExportError] = useState<unknown>(null);
  const params = { ...clean({ status, q: search }) as Record<string, string>, ...(overdue ? { overdue: 'true' } : {}) };
  const qs = new URLSearchParams({ ...params, page: String(page) }).toString();
  const q = useQuery({ queryKey: ['invoices', companyId, qs], queryFn: () => api.get<Paged<Row & { dueDate: string; balance: string; isOverdue: boolean; amountPaid: string }>>(`/invoices?${qs}`) });
  return (
    <ListShell title="Invoices" subtitle="GST invoices, payments and balances" actions={<>
      {can('invoice:export') && <Button variant="secondary" onClick={() => { setExportError(null); api.download(`/invoices/export?${new URLSearchParams(params)}`, 'invoices.csv').catch(setExportError); }}><Download className="h-4 w-4" /> Export</Button>}
      {can('invoice:create') && <Link to="/invoices/new"><Button><Plus className="h-4 w-4" /> New invoice</Button></Link>}
    </>}>
      <div className="mb-4 grid gap-3 sm:grid-cols-4">
        <Input aria-label="Search invoices" placeholder="Search number or customer…" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
        <Select aria-label="Filter by status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="">All statuses</option>{['DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'VOID'].map((s) => <option key={s}>{s}</option>)}
        </Select>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={overdue} onChange={(e) => { setOverdue(e.target.checked); setPage(1); }} /> Overdue only</label>
      </div>
      <ErrorBox error={exportError} />
      {q.isLoading ? <Spinner /> : q.error ? <ErrorBox error={q.error} /> : q.data && q.data.items.length === 0 ? <EmptyState title="No invoices found" hint="Create an invoice, or convert an approved quotation." /> : q.data && (
        <>
          <Table>
            <thead><tr><Th>Number</Th><Th>Customer</Th><Th>Status</Th><Th>Due</Th><Th className="text-right">Total</Th><Th className="text-right">Balance</Th></tr></thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {q.data.items.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                  <Td><Link className="font-medium text-blue-600 hover:underline" to={`/invoices/${r.id}`}>{r.number ?? 'Draft'}</Link></Td><Td>{r.customer.name}</Td>
                  <Td><div className="flex gap-1"><Badge tone={statusTone(r.status)}>{r.status.replace('_', ' ')}</Badge>{r.isOverdue && <Badge tone="red">OVERDUE</Badge>}</div></Td>
                  <Td>{dateFmt(r.dueDate)}</Td><Td className="text-right">{inr(r.total)}</Td><Td className="text-right">{r.status === 'DRAFT' || r.status === 'VOID' ? '—' : inr(r.balance)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <Pagination page={q.data.page} pageSize={q.data.pageSize} total={q.data.total} onPage={setPage} />
        </>
      )}
    </ListShell>
  );
}

export function InvoiceEditPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const { companyId } = useAuth();
  const existing = useQuery({ queryKey: ['invoice', companyId, id], queryFn: () => api.get<Invoice>(`/invoices/${id}`), enabled: !!id });
  const save = useMutation({
    mutationFn: (v: DocFormValues) => {
      const body = { customerId: v.customerId, dueDate: isoDate(v.date), ...(v.notes ? { notes: v.notes } : {}), items: linesToPayload(v.lines) };
      return id ? api.patch<Invoice>(`/invoices/${id}`, body) : api.post<Invoice>('/invoices', body);
    },
    onSuccess: (inv) => { qc.invalidateQueries({ queryKey: ['invoices'] }); qc.invalidateQueries({ queryKey: ['invoice'] }); nav(`/invoices/${inv.id}`); },
  });
  if (id && existing.isLoading) return <Spinner />;
  if (id && (existing.error || !existing.data)) return <ErrorBox error={existing.error} />;
  const e = existing.data;
  const defaultDue = new Date(Date.now() + 15 * 86_400_000).toISOString().slice(0, 10);
  return (
    <>
      <PageHeader title={e ? 'Edit draft invoice' : 'New invoice'} subtitle="The invoice number is assigned when you issue it" />
      <Card>
        <DocumentForm
          kind="invoice" saving={save.isPending} error={save.error} onCancel={() => nav(-1)} onSubmit={(v) => save.mutate(v)}
          initial={{ customerId: e?.customerId ?? '', date: e?.dueDate.slice(0, 10) ?? defaultDue, notes: e?.notes ?? '', lines: e ? toLines(e.items) : [emptyLine()] }}
        />
      </Card>
    </>
  );
}

const paySchema = z.object({
  amount: z.string().regex(/^\d{1,12}(\.\d{1,2})?$/, 'Enter an amount with up to 2 decimals'),
  method: z.enum(['CASH', 'BANK_TRANSFER', 'UPI', 'CARD', 'CHEQUE', 'OTHER']),
  reference: z.string().max(100),
});

export function InvoiceDetailPage() {
  const { id = '' } = useParams();
  const { can, companyId } = useAuth();
  const nav = useNavigate();
  const qc = useQueryClient();
  const [payOpen, setPayOpen] = useState(false);
  const key = ['invoice', companyId, id];
  const q = useQuery({ queryKey: key, queryFn: () => api.get<Invoice>(`/invoices/${id}`) });
  const refresh = () => { qc.invalidateQueries({ queryKey: key }); qc.invalidateQueries({ queryKey: ['invoices'] }); qc.invalidateQueries({ queryKey: ['finance'] }); qc.invalidateQueries({ queryKey: ['inventory'] }); qc.invalidateQueries({ queryKey: ['products'] }); };
  const act = useMutation({ mutationFn: (a: string) => api.post(`/invoices/${id}/${a}`), onSuccess: refresh });
  const del = useMutation({ mutationFn: () => api.delete(`/invoices/${id}`), onSuccess: () => { refresh(); nav('/invoices'); } });
  const delPay = useMutation({ mutationFn: (pid: string) => api.delete(`/invoices/${id}/payments/${pid}`), onSuccess: refresh });
  const { register, handleSubmit, reset, formState } = useForm<z.infer<typeof paySchema>>({ resolver: zodResolver(paySchema), defaultValues: { amount: '', method: 'BANK_TRANSFER', reference: '' } });
  const pay = useMutation({
    mutationFn: (v: z.infer<typeof paySchema>) => api.post(`/invoices/${id}/payments`, clean(v)),
    onSuccess: () => { reset(); setPayOpen(false); refresh(); },
  });
  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorBox error={q.error} />;
  const d = q.data;
  const open = d.status === 'ISSUED' || d.status === 'PARTIALLY_PAID';
  return (
    <>
      <Link to="/invoices" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800 print:hidden"><ArrowLeft className="h-4 w-4" /> Invoices</Link>
      <PageHeader
        title={d.number ? `Invoice ${d.number}` : 'Draft invoice'} subtitle={`${d.customer.name} · issued ${dateFmt(d.issueDate)}`}
        actions={<div className="flex flex-wrap items-center gap-2 print:hidden">
          <Badge tone={statusTone(d.status)}>{d.status.replace('_', ' ')}</Badge>{d.isOverdue && <Badge tone="red">OVERDUE</Badge>}
          {d.status === 'DRAFT' && can('invoice:update') && <Link to={`/invoices/${id}/edit`}><Button variant="secondary"><Pencil className="h-4 w-4" /> Edit</Button></Link>}
          {d.status === 'DRAFT' && can('invoice:update') && <Button loading={act.isPending} onClick={() => confirm('Issue this invoice? It gets its number and stock is deducted.') && act.mutate('issue')}><Send className="h-4 w-4" /> Issue</Button>}
          {open && can('payment:create') && <Button onClick={() => setPayOpen(true)}><Plus className="h-4 w-4" /> Record payment</Button>}
          {d.status === 'ISSUED' && can('invoice:delete') && <Button variant="danger" loading={act.isPending} onClick={() => confirm('Void this invoice and return stock?') && act.mutate('void')}>Void</Button>}
          {d.status === 'DRAFT' && can('invoice:delete') && <Button variant="danger" loading={del.isPending} onClick={() => confirm('Delete this draft?') && del.mutate()}><Trash2 className="h-4 w-4" /></Button>}
          <Button variant="secondary" onClick={() => window.print()}><Printer className="h-4 w-4" /> Print / PDF</Button>
        </div>}
      />
      <ErrorBox error={act.error ?? del.error ?? delPay.error} />
      <Card>
        <div className="mb-5 grid gap-4 sm:grid-cols-2">
          <div className="text-sm"><p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">From</p><p className="font-semibold">{d.company.legalName ?? d.company.name}</p>{d.company.gstin && <p className="text-slate-500">GSTIN: {d.company.gstin}</p>}</div>
          <div><p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">Bill to</p><Party c={d.customer} /></div>
        </div>
        <div className="mb-4 flex flex-wrap gap-6 text-sm"><span>Due: <strong>{dateFmt(d.dueDate)}</strong></span>{d.gstType === 'UNSPECIFIED' && Number(d.taxTotal) > 0 && <span className="text-amber-700 print:hidden">Set state codes (Company settings / customer) to split CGST, SGST and IGST.</span>}</div>
        <LinesTable items={d.items} />
        <div className="mt-5"><Totals d={d} /></div>
        {d.status !== 'DRAFT' && d.status !== 'VOID' && (
          <dl className="mt-3 ml-auto max-w-xs space-y-1 text-sm"><div className="flex justify-between"><dt className="text-slate-500">Paid</dt><dd>{inr(d.amountPaid)}</dd></div><div className="flex justify-between font-semibold"><dt>Balance due</dt><dd>{inr(d.balance)}</dd></div></dl>
        )}
        {d.notes && <p className="mt-5 text-sm whitespace-pre-wrap text-slate-600 dark:text-slate-300">{d.notes}</p>}
      </Card>
      {d.payments.length > 0 && (
        <Card className="mt-6" title="Payments">
          <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
            {d.payments.map((p) => (
              <li key={p.id} className="flex items-center justify-between py-2"><span>{dateFmt(p.paidAt)} · {p.method.replace('_', ' ')}{p.reference && ` · ${p.reference}`}</span>
                <span className="flex items-center gap-2 font-medium">{inr(p.amount)}{can('payment:delete') && <button aria-label="Remove payment" className="text-slate-400 hover:text-red-600 print:hidden" onClick={() => confirm('Remove this payment?') && delPay.mutate(p.id)}><Trash2 className="h-4 w-4" /></button>}</span></li>
            ))}
          </ul>
        </Card>
      )}
      <Modal open={payOpen} onClose={() => setPayOpen(false)} title="Record payment">
        <form className="space-y-4" onSubmit={handleSubmit((v) => pay.mutate(v))}>
          <ErrorBox error={pay.error} />
          <p className="text-sm text-slate-500">Outstanding balance: <strong>{inr(d.balance)}</strong></p>
          <Field label="Amount (₹)" error={formState.errors.amount?.message}><Input inputMode="decimal" {...register('amount')} /></Field>
          <Field label="Method"><Select {...register('method')}>{['CASH', 'BANK_TRANSFER', 'UPI', 'CARD', 'CHEQUE', 'OTHER'].map((m) => <option key={m} value={m}>{m.replace('_', ' ')}</option>)}</Select></Field>
          <Field label="Reference (UTR / cheque no.)"><Input {...register('reference')} /></Field>
          <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={() => setPayOpen(false)}>Cancel</Button><Button type="submit" loading={pay.isPending}>Save payment</Button></div>
        </form>
      </Modal>
    </>
  );
}

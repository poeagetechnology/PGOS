import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Download, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { z } from 'zod';
import { ActivityItem, ActivityPanel } from '../components/ActivityPanel';
import { Badge, Button, Card, EmptyState, ErrorBox, Field, Input, Modal, PageHeader, Pagination, Select, Spinner, Table, Td, Textarea, Th, statusTone } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { CITIES, INDUSTRIES, Paged, clean, dateFmt, inr } from '../lib/utils';

interface Customer {
  id: string; name: string; email: string | null; phone: string | null; businessName: string | null; industry: string | null; city: string | null;
  gstin: string | null; stateCode: string | null; address: string | null; status: string; notes: string | null; createdAt: string;
}
interface Contact { id: string; name: string; email: string | null; phone: string | null; designation: string | null }
type CustomerDetail = Customer & {
  contacts: Contact[];
  deals: { id: string; title: string; value: string; stage: { name: string; kind: string } }[];
  activities: ActivityItem[];
};

const schema = z.object({
  name: z.string().min(2, 'Name is required').max(120),
  email: z.union([z.literal(''), z.string().email('Enter a valid email')]),
  phone: z.string().max(30),
  businessName: z.string().max(160),
  industry: z.string(),
  city: z.string().max(80),
  gstin: z.string().max(20),
  stateCode: z.union([z.literal(''), z.string().regex(/^\d{2}$/, 'Two-digit GST state code')]),
  address: z.string().max(500),
  notes: z.string().max(2000),
});
type Form = z.infer<typeof schema>;

function CustomerModal({ open, onClose, customer }: { open: boolean; onClose: () => void; customer?: Customer }) {
  const qc = useQueryClient();
  const { register, handleSubmit, formState } = useForm<Form>({
    resolver: zodResolver(schema),
    values: {
      name: customer?.name ?? '', email: customer?.email ?? '', phone: customer?.phone ?? '', businessName: customer?.businessName ?? '', industry: customer?.industry ?? '',
      city: customer?.city ?? '', gstin: customer?.gstin ?? '', stateCode: customer?.stateCode ?? '', address: customer?.address ?? '', notes: customer?.notes ?? '',
    },
  });
  const save = useMutation({
    // Empty fields are omitted (the API validates optional fields only when present).
    mutationFn: (v: Form) => (customer ? api.patch(`/customers/${customer.id}`, clean(v)) : api.post('/customers', clean(v))),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['customers'] }); qc.invalidateQueries({ queryKey: ['customer'] }); onClose(); },
  });
  return (
    <Modal open={open} onClose={onClose} title={customer ? 'Edit customer' : 'Add customer'} wide>
      <form className="space-y-4" onSubmit={handleSubmit((v) => save.mutate(v))}>
        <ErrorBox error={save.error} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name *" error={formState.errors.name?.message}><Input {...register('name')} /></Field>
          <Field label="Business name"><Input {...register('businessName')} /></Field>
          <Field label="Email" error={formState.errors.email?.message}><Input type="email" {...register('email')} /></Field>
          <Field label="Phone"><Input type="tel" {...register('phone')} /></Field>
          <Field label="Industry"><Select {...register('industry')}><option value="">—</option>{INDUSTRIES.map((i) => <option key={i}>{i}</option>)}</Select></Field>
          <Field label="City"><Input list="cust-cities" {...register('city')} /><datalist id="cust-cities">{CITIES.map((c) => <option key={c} value={c} />)}</datalist></Field>
          <Field label="GSTIN"><Input {...register('gstin')} /></Field>
          <Field label="GST state code" hint="e.g. 33 for Tamil Nadu. Falls back to the GSTIN prefix." error={formState.errors.stateCode?.message}><Input {...register('stateCode')} /></Field>
          <Field label="Address"><Input {...register('address')} /></Field>
        </div>
        <Field label="Notes"><Textarea {...register('notes')} /></Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={save.isPending}>Save</Button>
        </div>
      </form>
    </Modal>
  );
}

export function CustomersPage() {
  const { can, companyId } = useAuth();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [open, setOpen] = useState(false);
  const [exportError, setExportError] = useState<unknown>(null);
  const qs = new URLSearchParams({ ...clean({ q: search, status }) as Record<string, string>, page: String(page), pageSize: '25' }).toString();
  const q = useQuery({ queryKey: ['customers', companyId, qs], queryFn: () => api.get<Paged<Customer>>(`/customers?${qs}`) });
  return (
    <>
      <PageHeader
        title="Customers"
        subtitle="Companies and people you do business with"
        actions={<>
          {can('customer:export') && <Button variant="secondary" onClick={() => { setExportError(null); api.download('/customers/export', 'customers.csv').catch(setExportError); }}><Download className="h-4 w-4" /> Export</Button>}
          {can('customer:create') && <Button onClick={() => setOpen(true)}><Plus className="h-4 w-4" /> Add customer</Button>}
        </>}
      />
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Input placeholder="Search customers…" aria-label="Search customers" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
        <Select aria-label="Filter by status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">All statuses</option><option>ACTIVE</option><option>INACTIVE</option></Select>
      </div>
      <ErrorBox error={exportError} />
      {q.isLoading ? <Spinner /> : q.error ? <ErrorBox error={q.error} /> : q.data && q.data.items.length === 0 ? (
        <EmptyState title="No customers yet" hint="Convert a qualified lead or add a customer directly." />
      ) : q.data && (
        <>
          <Table>
            <thead><tr><Th>Name</Th><Th>Contact</Th><Th>City</Th><Th>Industry</Th><Th>Status</Th><Th>Since</Th></tr></thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {q.data.items.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                  <Td><Link to={`/customers/${c.id}`} className="font-medium text-blue-600 hover:underline">{c.name}</Link>{c.businessName && <div className="text-xs text-slate-500">{c.businessName}</div>}</Td>
                  <Td>{c.email ?? '—'}<div className="text-xs text-slate-500">{c.phone}</div></Td>
                  <Td>{c.city ?? '—'}</Td><Td>{c.industry ?? '—'}</Td>
                  <Td><Badge tone={statusTone(c.status)}>{c.status}</Badge></Td><Td>{dateFmt(c.createdAt)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <Pagination page={q.data.page} pageSize={q.data.pageSize} total={q.data.total} onPage={setPage} />
        </>
      )}
      <CustomerModal open={open} onClose={() => setOpen(false)} />
    </>
  );
}

const contactSchema = z.object({ name: z.string().min(2, 'Name is required'), email: z.union([z.literal(''), z.string().email('Invalid email')]), phone: z.string(), designation: z.string() });

export function CustomerDetailPage() {
  const { id = '' } = useParams();
  const { can, companyId } = useAuth();
  const nav = useNavigate();
  const qc = useQueryClient();
  const [edit, setEdit] = useState(false);
  const key = ['customer', companyId, id];
  const q = useQuery({ queryKey: key, queryFn: () => api.get<CustomerDetail>(`/customers/${id}`) });
  const contactForm = useForm<z.infer<typeof contactSchema>>({ resolver: zodResolver(contactSchema), defaultValues: { name: '', email: '', phone: '', designation: '' } });
  const addContact = useMutation({
    mutationFn: (v: z.infer<typeof contactSchema>) => api.post(`/customers/${id}/contacts`, clean(v)),
    onSuccess: () => { contactForm.reset(); qc.invalidateQueries({ queryKey: key }); },
  });
  const delContact = useMutation({ mutationFn: (cid: string) => api.delete(`/customers/${id}/contacts/${cid}`), onSuccess: () => qc.invalidateQueries({ queryKey: key }) });
  const remove = useMutation({ mutationFn: () => api.delete(`/customers/${id}`), onSuccess: () => { qc.invalidateQueries({ queryKey: ['customers'] }); nav('/customers'); } });

  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorBox error={q.error} />;
  const c = q.data;
  return (
    <>
      <Link to="/customers" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800"><ArrowLeft className="h-4 w-4" /> Customers</Link>
      <PageHeader
        title={c.name}
        subtitle={c.businessName ?? undefined}
        actions={<>
          {can('customer:update') && <Button variant="secondary" onClick={() => setEdit(true)}><Pencil className="h-4 w-4" /> Edit</Button>}
          {can('customer:delete') && <Button variant="danger" loading={remove.isPending} onClick={() => confirm('Delete this customer?') && remove.mutate()}><Trash2 className="h-4 w-4" /> Delete</Button>}
        </>}
      />
      <ErrorBox error={remove.error ?? delContact.error} />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6">
          <Card title="Details">
            <dl className="space-y-3 text-sm">
              {([['Email', c.email], ['Phone', c.phone], ['Industry', c.industry], ['City', c.city], ['GSTIN', c.gstin], ['State code', c.stateCode], ['Address', c.address]] as const).map(([k, v]) => (
                <div key={k} className="flex justify-between gap-4"><dt className="text-slate-500">{k}</dt><dd className="text-right font-medium">{v ?? '—'}</dd></div>
              ))}
              <div className="flex justify-between"><dt className="text-slate-500">Status</dt><dd><Badge tone={statusTone(c.status)}>{c.status}</Badge></dd></div>
            </dl>
            {c.notes && <p className="mt-4 rounded-lg bg-slate-50 p-3 text-sm whitespace-pre-wrap dark:bg-slate-800">{c.notes}</p>}
          </Card>
          <Card title="Contacts">
            <ul className="space-y-2 text-sm">
              {c.contacts.length === 0 && <li className="text-slate-500">No contacts yet.</li>}
              {c.contacts.map((p) => (
                <li key={p.id} className="flex items-start justify-between gap-2">
                  <div><p className="font-medium">{p.name}{p.designation && <span className="font-normal text-slate-500"> · {p.designation}</span>}</p><p className="text-slate-500">{[p.email, p.phone].filter(Boolean).join(' · ')}</p></div>
                  {can('customer:update') && <button aria-label={`Remove ${p.name}`} className="text-slate-400 hover:text-red-600" onClick={() => delContact.mutate(p.id)}><Trash2 className="h-4 w-4" /></button>}
                </li>
              ))}
            </ul>
            {can('customer:update') && (
              <form className="mt-4 space-y-2 border-t border-slate-100 pt-4 dark:border-slate-800" onSubmit={contactForm.handleSubmit((v) => addContact.mutate(v))}>
                <ErrorBox error={addContact.error} />
                <Field label="Contact name" error={contactForm.formState.errors.name?.message}><Input {...contactForm.register('name')} /></Field>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Email" error={contactForm.formState.errors.email?.message}><Input {...contactForm.register('email')} /></Field>
                  <Field label="Phone"><Input {...contactForm.register('phone')} /></Field>
                </div>
                <Field label="Designation"><Input {...contactForm.register('designation')} /></Field>
                <Button type="submit" variant="secondary" loading={addContact.isPending}><Plus className="h-4 w-4" /> Add contact</Button>
              </form>
            )}
          </Card>
        </div>
        <div className="space-y-6 lg:col-span-2">
          <Card title="Deals">
            {c.deals.length === 0 ? <p className="text-sm text-slate-500">No deals for this customer.</p> : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {c.deals.map((d) => <li key={d.id} className="flex items-center justify-between py-2 text-sm"><span className="font-medium">{d.title}</span><span className="flex items-center gap-3"><Badge tone={statusTone(d.stage.kind)}>{d.stage.name}</Badge>{inr(d.value)}</span></li>)}
              </ul>
            )}
          </Card>
          <Card title="Activity & follow-ups"><ActivityPanel entity="customerId" entityId={id} activities={c.activities} invalidate={key} /></Card>
        </div>
      </div>
      <CustomerModal open={edit} onClose={() => setEdit(false)} customer={c} />
    </>
  );
}

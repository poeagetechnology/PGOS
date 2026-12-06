import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Plus, Upload } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useSearchParams } from 'react-router-dom';
import { z } from 'zod';
import { Badge, Button, EmptyState, ErrorBox, Field, Input, Modal, PageHeader, Pagination, Select, Spinner, Table, Td, Textarea, Th, statusTone } from '../components/ui';
import { ApiError, api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { CITIES, INDUSTRIES, Paged, SOURCES, clean, dateFmt } from '../lib/utils';

export interface Lead {
  id: string; name: string; email: string | null; phone: string | null; businessName: string | null; industry: string | null; city: string | null;
  message: string | null; source: string; sourceDetail: string | null; status: string; score: number; createdAt: string; consentGiven: boolean; optedOut: boolean;
  assignedTo: { id: string; name: string } | null;
}
export interface TeamUser { id: string; name: string; email: string; status: string; roles: { key: string; name: string; orgWide: boolean }[]; lastLoginAt: string | null }

const STATUSES = ['NEW', 'CONTACTED', 'QUALIFIED', 'UNQUALIFIED', 'CONVERTED'];

export const useTeam = () => {
  const { can, companyId } = useAuth();
  return useQuery({ queryKey: ['team', companyId], queryFn: () => api.get<TeamUser[]>('/users'), enabled: can('user:read') });
};

const leadSchema = z.object({
  name: z.string().min(2, 'Name is required').max(120),
  email: z.union([z.literal(''), z.string().email('Enter a valid email')]),
  phone: z.string().max(30),
  businessName: z.string().max(160),
  industry: z.string(),
  city: z.string().max(80),
  source: z.string(),
  message: z.string().max(2000),
  assignedToId: z.string(),
});
type LeadForm = z.infer<typeof leadSchema>;

function AddLeadModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const team = useTeam();
  const { register, handleSubmit, reset, formState } = useForm<LeadForm>({
    resolver: zodResolver(leadSchema),
    defaultValues: { name: '', email: '', phone: '', businessName: '', industry: '', city: '', source: 'manual', message: '', assignedToId: '' },
  });
  const [dupe, setDupe] = useState<{ id: string; name: string } | null>(null);
  const [values, setValues] = useState<LeadForm | null>(null);
  const create = useMutation({
    mutationFn: (v: LeadForm & { allowDuplicate?: boolean }) => api.post('/leads', clean(v)),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['leads'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      reset();
      setDupe(null);
      onClose();
    },
    onError: (e) => {
      if (e instanceof ApiError && e.status === 409 && e.body?.duplicateOf) setDupe(e.body.duplicateOf);
    },
  });

  return (
    <Modal open={open} onClose={onClose} title="Add lead" wide>
      <form className="space-y-4" onSubmit={handleSubmit((v) => { setValues(v); setDupe(null); create.mutate(v); })}>
        {dupe ? (
          <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            A lead with the same email or phone already exists: <Link className="font-medium underline" to={`/leads/${dupe.id}`} onClick={onClose}>{dupe.name}</Link>.
            <div className="mt-2"><Button type="button" variant="secondary" onClick={() => values && create.mutate({ ...values, allowDuplicate: true })}>Create anyway</Button></div>
          </div>
        ) : (
          <ErrorBox error={create.error} />
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name *" error={formState.errors.name?.message}><Input {...register('name')} /></Field>
          <Field label="Business name"><Input {...register('businessName')} /></Field>
          <Field label="Email" error={formState.errors.email?.message}><Input type="email" {...register('email')} /></Field>
          <Field label="Phone"><Input type="tel" {...register('phone')} /></Field>
          <Field label="Industry">
            <Select {...register('industry')}><option value="">—</option>{INDUSTRIES.map((i) => <option key={i}>{i}</option>)}</Select>
          </Field>
          <Field label="City">
            <Input list="lead-cities" {...register('city')} />
            <datalist id="lead-cities">{CITIES.map((c) => <option key={c} value={c} />)}</datalist>
          </Field>
          <Field label="Source"><Select {...register('source')}>{SOURCES.map((s) => <option key={s}>{s}</option>)}</Select></Field>
          {team.data && (
            <Field label="Assign to">
              <Select {...register('assignedToId')}><option value="">Unassigned</option>{team.data.filter((u) => u.status === 'ACTIVE').map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select>
            </Field>
          )}
        </div>
        <Field label="Notes"><Textarea {...register('message')} /></Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={create.isPending}>Save lead</Button>
        </div>
      </form>
    </Modal>
  );
}

function ImportModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const [csv, setCsv] = useState('');
  const [consent, setConsent] = useState(false);
  const run = useMutation({
    mutationFn: () => api.post<{ created: number; duplicates: number; invalid: { row: number; error: string }[] }>('/leads/import', { csv, consentGiven: consent }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['leads'] }); qc.invalidateQueries({ queryKey: ['dashboard'] }); },
  });
  const close = () => { setCsv(''); run.reset(); onClose(); };
  return (
    <Modal open={open} onClose={close} title="Import leads from CSV">
      <div className="space-y-4">
        <p className="text-sm text-slate-500">Columns: <code>name</code> (required), <code>email</code>, <code>phone</code>, <code>businessName</code>, <code>industry</code>, <code>city</code>, <code>source</code>. Duplicates (same email or phone) are skipped.</p>
        <input type="file" accept=".csv,text/csv" aria-label="CSV file" onChange={async (e) => { const f = e.target.files?.[0]; setCsv(f ? await f.text() : ''); run.reset(); }} />
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={consent} onChange={(e) => setConsent(e.target.checked)} /> These contacts have given permission to be contacted (or their details are public business information).</label>
        <ErrorBox error={run.error} />
        {run.data && (
          <div role="status" className="rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-800">
            <p><strong>{run.data.created}</strong> imported, <strong>{run.data.duplicates}</strong> duplicates skipped, <strong>{run.data.invalid.length}</strong> invalid.</p>
            {run.data.invalid.slice(0, 10).map((i) => <p key={i.row} className="text-red-600">Row {i.row}: {i.error}</p>)}
          </div>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={close}>Close</Button>
          <Button disabled={!csv} loading={run.isPending} onClick={() => run.mutate()}>Import</Button>
        </div>
      </div>
    </Modal>
  );
}

export function LeadsPage() {
  const { can, companyId } = useAuth();
  const [params, setParams] = useSearchParams();
  const [page, setPage] = useState(1);
  const [addOpen, setAddOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [exportError, setExportError] = useState<unknown>(null);
  const filters = { q: params.get('q') ?? '', status: params.get('status') ?? '', source: params.get('source') ?? '', city: params.get('city') ?? '' };
  const qs = new URLSearchParams({ ...clean(filters) as Record<string, string>, page: String(page), pageSize: '25' }).toString();
  const q = useQuery({ queryKey: ['leads', companyId, qs], queryFn: () => api.get<Paged<Lead>>(`/leads?${qs}`) });

  const setFilter = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v); else next.delete(k);
    setParams(next, { replace: true });
    setPage(1);
  };

  return (
    <>
      <PageHeader
        title="Leads"
        subtitle="Enquiries from your website, social pages and imports"
        actions={
          <>
            {can('lead:export') && (
              <Button variant="secondary" onClick={() => { setExportError(null); api.download(`/leads/export?${new URLSearchParams(clean(filters) as Record<string, string>)}`, 'leads.csv').catch(setExportError); }}>
                <Download className="h-4 w-4" /> Export
              </Button>
            )}
            {can('lead:create') && <Button variant="secondary" onClick={() => setImportOpen(true)}><Upload className="h-4 w-4" /> Import CSV</Button>}
            {can('lead:create') && <Button onClick={() => setAddOpen(true)}><Plus className="h-4 w-4" /> Add lead</Button>}
          </>
        }
      />
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Input placeholder="Search name, email, phone…" aria-label="Search leads" value={filters.q} onChange={(e) => setFilter('q', e.target.value)} />
        <Select aria-label="Filter by status" value={filters.status} onChange={(e) => setFilter('status', e.target.value)}><option value="">All statuses</option>{STATUSES.map((s) => <option key={s}>{s}</option>)}</Select>
        <Select aria-label="Filter by source" value={filters.source} onChange={(e) => setFilter('source', e.target.value)}><option value="">All sources</option>{SOURCES.map((s) => <option key={s}>{s}</option>)}</Select>
        <Select aria-label="Filter by city" value={filters.city} onChange={(e) => setFilter('city', e.target.value)}><option value="">All cities</option>{CITIES.map((s) => <option key={s}>{s}</option>)}</Select>
      </div>
      <ErrorBox error={exportError} />
      {q.isLoading ? <Spinner /> : q.error ? <ErrorBox error={q.error} /> : q.data && q.data.items.length === 0 ? (
        <EmptyState title="No leads found" hint="Share your enquiry link on your website and social pages, or add leads manually." />
      ) : q.data && (
        <>
          <Table>
            <thead><tr><Th>Name</Th><Th>Contact</Th><Th>City</Th><Th>Source</Th><Th>Status</Th><Th>Score</Th><Th>Owner</Th><Th>Created</Th></tr></thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {q.data.items.map((l) => (
                <tr key={l.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                  <Td><Link to={`/leads/${l.id}`} className="font-medium text-blue-600 hover:underline">{l.name}</Link>{l.businessName && <div className="text-xs text-slate-500">{l.businessName}</div>}</Td>
                  <Td>{l.email ?? '—'}<div className="text-xs text-slate-500">{l.phone}</div></Td>
                  <Td>{l.city ?? '—'}</Td>
                  <Td><Badge>{l.source}</Badge></Td>
                  <Td><Badge tone={statusTone(l.status)}>{l.status}</Badge></Td>
                  <Td>{l.score}</Td>
                  <Td>{l.assignedTo?.name ?? <span className="text-slate-400">Unassigned</span>}</Td>
                  <Td>{dateFmt(l.createdAt)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <Pagination page={q.data.page} pageSize={q.data.pageSize} total={q.data.total} onPage={setPage} />
        </>
      )}
      <AddLeadModal open={addOpen} onClose={() => setAddOpen(false)} />
      <ImportModal open={importOpen} onClose={() => setImportOpen(false)} />
    </>
  );
}

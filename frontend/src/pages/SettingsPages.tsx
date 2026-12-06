import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, Plus } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Badge, Button, Card, ErrorBox, Field, Input, Modal, PageHeader, Spinner, Table, Td, Th, statusTone } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { clean, inr } from '../lib/utils';
import { Kpi } from './DashboardPage';

interface CompanyFull {
  id: string; name: string; slug: string; legalName: string | null; gstin: string | null; stateCode: string | null; brandColor: string; logoUrl: string | null; website: string | null; status: string; enquiryKey: string;
}

const CHANNELS = ['website', 'facebook', 'instagram', 'linkedin', 'whatsapp', 'youtube', 'email'];

function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button variant="secondary" aria-label={label} onClick={async () => { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500); }}>
      {done ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
    </Button>
  );
}

const brandSchema = z.object({
  name: z.string().min(2).max(120),
  legalName: z.string().max(200),
  gstin: z.string().max(20),
  stateCode: z.union([z.literal(''), z.string().regex(/^\d{2}$/, 'Two-digit GST state code')]),
  website: z.string().max(200),
  logoUrl: z.string().max(500),
  brandColor: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a hex colour like #1d4ed8'),
});

export function SettingsPage() {
  const { can, companyId } = useAuth();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['company', companyId], queryFn: () => api.get<CompanyFull>('/company') });
  const { register, handleSubmit, formState } = useForm<z.infer<typeof brandSchema>>({
    resolver: zodResolver(brandSchema),
    values: q.data ? { name: q.data.name, legalName: q.data.legalName ?? '', gstin: q.data.gstin ?? '', stateCode: q.data.stateCode ?? '', website: q.data.website ?? '', logoUrl: q.data.logoUrl ?? '', brandColor: q.data.brandColor } : undefined,
  });
  const save = useMutation({ mutationFn: (v: z.infer<typeof brandSchema>) => api.patch('/company', clean(v)), onSuccess: () => qc.invalidateQueries({ queryKey: ['company'] }) });
  const rotate = useMutation({ mutationFn: () => api.post('/company/rotate-enquiry-key'), onSuccess: () => qc.invalidateQueries({ queryKey: ['company'] }) });

  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorBox error={q.error} />;
  const base = `${window.location.origin}/enquiry/${q.data.enquiryKey}`;

  return (
    <>
      <PageHeader title="Company settings" subtitle={q.data.name} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Company profile">
          <form className="space-y-4" onSubmit={handleSubmit((v) => save.mutate(v))}>
            <ErrorBox error={save.error} />
            <Field label="Display name" error={formState.errors.name?.message}><Input {...register('name')} disabled={!can('company:update')} /></Field>
            <Field label="Legal name"><Input {...register('legalName')} disabled={!can('company:update')} /></Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="GSTIN"><Input {...register('gstin')} disabled={!can('company:update')} /></Field>
              <Field label="Brand colour" error={formState.errors.brandColor?.message}><Input {...register('brandColor')} disabled={!can('company:update')} /></Field>
            </div>
            <Field label="GST state code" hint="Required to split CGST/SGST vs IGST on invoices, e.g. 33 for Tamil Nadu." error={formState.errors.stateCode?.message}><Input {...register('stateCode')} disabled={!can('company:update')} /></Field>
            <Field label="Website"><Input {...register('website')} disabled={!can('company:update')} /></Field>
            <Field label="Logo URL"><Input {...register('logoUrl')} disabled={!can('company:update')} /></Field>
            {can('company:update') && <Button type="submit" loading={save.isPending}>Save changes</Button>}
            {save.isSuccess && <p role="status" className="text-sm text-emerald-600">Saved.</p>}
          </form>
        </Card>
        <Card title="Enquiry links">
          <p className="mb-4 text-sm text-slate-500">Put these links in your social profiles, bios, ads and website buttons. Each visit lands on a hosted enquiry form and the lead is tagged with its channel, scored and assigned automatically.</p>
          <ul className="space-y-2">
            {CHANNELS.map((c) => {
              const url = `${base}?source=${c}`;
              return (
                <li key={c} className="flex items-center gap-2">
                  <Badge tone="blue">{c}</Badge>
                  <input readOnly aria-label={`${c} enquiry link`} value={url} className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800" onFocus={(e) => e.target.select()} />
                  <CopyButton text={url} label={`Copy ${c} link`} />
                </li>
              );
            })}
          </ul>
          {can('company:manage_settings') && (
            <div className="mt-5 border-t border-slate-100 pt-4 dark:border-slate-800">
              <Button variant="secondary" loading={rotate.isPending} onClick={() => confirm('Existing links will stop working. Continue?') && rotate.mutate()}>Regenerate links</Button>
              <ErrorBox error={rotate.error} />
            </div>
          )}
        </Card>
      </div>
    </>
  );
}

/* ---------------------------- Group (org-level) ---------------------------- */

interface GroupData {
  totals: { companies: number; users: number; leads: number; customers: number; wonDeals: number; wonRevenue: string; openPipelineValue: string };
  companies: { id: string; name: string; status: string; leads: number; newLeads: number; customers: number; openPipelineValue: string; wonCount: number; wonRevenue: string }[];
}

export function GroupPage() {
  const q = useQuery({ queryKey: ['group'], queryFn: () => api.get<GroupData>('/group/dashboard', { company: false }) });
  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorBox error={q.error} />;
  const t = q.data.totals;
  return (
    <>
      <PageHeader title="Group overview" subtitle="Consolidated across every Poeage company (last 30 days for won revenue)" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Companies" value={t.companies} /><Kpi label="Users" value={t.users} /><Kpi label="Leads" value={t.leads} /><Kpi label="Customers" value={t.customers} />
        <Kpi label="Open pipeline" value={inr(t.openPipelineValue)} /><Kpi label="Revenue won" value={inr(t.wonRevenue)} hint={`${t.wonDeals} deals`} />
      </div>
      <div className="mt-6">
        <Table>
          <thead><tr><Th>Company</Th><Th>Status</Th><Th>Leads</Th><Th>New (30d)</Th><Th>Customers</Th><Th>Open pipeline</Th><Th>Won revenue</Th></tr></thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {q.data.companies.map((c) => (
              <tr key={c.id}><Td className="font-medium">{c.name}</Td><Td><Badge tone={statusTone(c.status)}>{c.status}</Badge></Td><Td>{c.leads}</Td><Td>{c.newLeads}</Td><Td>{c.customers}</Td><Td>{inr(c.openPipelineValue)}</Td><Td>{inr(c.wonRevenue)}</Td></tr>
            ))}
          </tbody>
        </Table>
      </div>
    </>
  );
}

const companySchema = z.object({
  name: z.string().min(2, 'Name is required').max(120),
  slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Lowercase letters, numbers and hyphens').max(60),
  legalName: z.string().max(200),
  gstin: z.string().max(20),
});

export function CompaniesPage() {
  const { canOrg, reload } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const q = useQuery({ queryKey: ['companies'], queryFn: () => api.get<CompanyFull[]>('/companies', { company: false }) });
  const { register, handleSubmit, reset, formState } = useForm<z.infer<typeof companySchema>>({ resolver: zodResolver(companySchema), defaultValues: { name: '', slug: '', legalName: '', gstin: '' } });
  const refresh = () => qc.invalidateQueries({ predicate: (query) => ['companies', 'group'].includes(String(query.queryKey[0])) });
  const create = useMutation({
    mutationFn: (v: z.infer<typeof companySchema>) => api.post('/companies', clean(v), { company: false }),
    onSuccess: () => { reset(); setOpen(false); refresh(); reload(); },
  });
  const setStatus = useMutation({ mutationFn: (v: { id: string; status: string }) => api.patch(`/companies/${v.id}`, { status: v.status }, { company: false }), onSuccess: refresh });

  return (
    <>
      <PageHeader title="Companies" subtitle="Each company has isolated customers, pipelines and reports" actions={canOrg('company:create') && <Button onClick={() => setOpen(true)}><Plus className="h-4 w-4" /> Add company</Button>} />
      <ErrorBox error={setStatus.error} />
      {q.isLoading ? <Spinner /> : q.error ? <ErrorBox error={q.error} /> : (
        <Table>
          <thead><tr><Th>Company</Th><Th>Slug</Th><Th>GSTIN</Th><Th>Status</Th><Th /></tr></thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {q.data?.map((c) => (
              <tr key={c.id}>
                <Td className="font-medium">{c.name}</Td><Td>{c.slug}</Td><Td>{c.gstin ?? '—'}</Td><Td><Badge tone={statusTone(c.status)}>{c.status}</Badge></Td>
                <Td className="text-right">{canOrg('company:update') && <Button variant="ghost" onClick={() => setStatus.mutate({ id: c.id, status: c.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE' })}>{c.status === 'ACTIVE' ? 'Suspend' : 'Activate'}</Button>}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title="Add company">
        <form className="space-y-4" onSubmit={handleSubmit((v) => create.mutate(v))}>
          <ErrorBox error={create.error} />
          <Field label="Company name" error={formState.errors.name?.message}><Input {...register('name')} /></Field>
          <Field label="Slug" error={formState.errors.slug?.message} hint="Used internally, e.g. poeage-realty"><Input {...register('slug')} /></Field>
          <Field label="Legal name"><Input {...register('legalName')} /></Field>
          <Field label="GSTIN"><Input {...register('gstin')} /></Field>
          <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button type="submit" loading={create.isPending}>Create company</Button></div>
        </form>
      </Modal>
    </>
  );
}

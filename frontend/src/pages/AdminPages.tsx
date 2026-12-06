import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Badge, Button, Card, EmptyState, ErrorBox, Field, Input, Modal, PageHeader, Pagination, Select, Spinner, Table, Td, Th, statusTone } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Paged, dateFmt, dateTimeFmt } from '../lib/utils';
import { TargetBar, TargetProgress } from './DashboardPage';
import { TeamUser, useTeam } from './LeadsPage';

/* ---------------------------------- Targets --------------------------------- */

const targetSchema = z.object({
  name: z.string().min(2, 'Name is required'),
  metric: z.enum(['REVENUE', 'DEALS_WON']),
  targetValue: z.string().regex(/^\d{1,12}(\.\d{1,2})?$/, 'Enter a number, up to 2 decimals'),
  periodStart: z.string().min(1, 'Required'),
  periodEnd: z.string().min(1, 'Required'),
});

export function TargetsPage() {
  const { can, companyId } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const q = useQuery({ queryKey: ['targets', companyId], queryFn: () => api.get<TargetProgress[]>('/targets') });
  const { register, handleSubmit, reset, formState } = useForm<z.infer<typeof targetSchema>>({ resolver: zodResolver(targetSchema), defaultValues: { name: '', metric: 'REVENUE', targetValue: '', periodStart: '', periodEnd: '' } });
  const refresh = () => { qc.invalidateQueries({ queryKey: ['targets'] }); qc.invalidateQueries({ queryKey: ['dashboard'] }); };
  const create = useMutation({
    mutationFn: (v: z.infer<typeof targetSchema>) => api.post('/targets', { ...v, periodStart: new Date(v.periodStart).toISOString(), periodEnd: new Date(`${v.periodEnd}T23:59:59`).toISOString() }),
    onSuccess: () => { reset(); setOpen(false); refresh(); },
  });
  const del = useMutation({ mutationFn: (id: string) => api.delete(`/targets/${id}`), onSuccess: refresh });

  return (
    <>
      <PageHeader title="Sales targets" subtitle="Progress is calculated from deals marked Won in each period" actions={can('target:create') && <Button onClick={() => setOpen(true)}><Plus className="h-4 w-4" /> New target</Button>} />
      <ErrorBox error={del.error} />
      {q.isLoading ? <Spinner /> : q.error ? <ErrorBox error={q.error} /> : q.data && q.data.length === 0 ? (
        <EmptyState title="No targets yet" hint="Create a revenue or deals-won target to track progress on the dashboard." />
      ) : (
        <div className="space-y-4">
          {q.data?.map((t) => (
            <Card key={t.id}>
              <div className="flex items-start gap-4">
                <div className="flex-1"><TargetBar t={t} /><p className="mt-2 text-xs text-slate-500">{dateFmt(t.periodStart)} – {dateFmt(t.periodEnd)}</p></div>
                {can('target:delete') && <Button variant="ghost" aria-label={`Delete ${t.name}`} onClick={() => confirm('Delete this target?') && del.mutate(t.id)}><Trash2 className="h-4 w-4" /></Button>}
              </div>
            </Card>
          ))}
        </div>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title="New sales target">
        <form className="space-y-4" onSubmit={handleSubmit((v) => create.mutate(v))}>
          <ErrorBox error={create.error} />
          <Field label="Name" error={formState.errors.name?.message}><Input {...register('name')} /></Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Measure"><Select {...register('metric')}><option value="REVENUE">Revenue (₹)</option><option value="DEALS_WON">Deals won (count)</option></Select></Field>
            <Field label="Target value" error={formState.errors.targetValue?.message}><Input inputMode="decimal" {...register('targetValue')} /></Field>
            <Field label="Start" error={formState.errors.periodStart?.message}><Input type="date" {...register('periodStart')} /></Field>
            <Field label="End" error={formState.errors.periodEnd?.message}><Input type="date" {...register('periodEnd')} /></Field>
          </div>
          <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button type="submit" loading={create.isPending}>Create</Button></div>
        </form>
      </Modal>
    </>
  );
}

/* ----------------------------------- Team ----------------------------------- */

interface Role { key: string; name: string; description: string | null; orgWide: boolean; permissions: string[] }

const userSchema = z.object({
  name: z.string().min(2, 'Name is required'),
  email: z.string().email('Enter a valid email'),
  password: z.string().min(10, 'At least 10 characters').regex(/[a-z]/, 'Add a lower case letter').regex(/[A-Z]/, 'Add an upper case letter').regex(/\d/, 'Add a number'),
  roleKey: z.string().min(1, 'Choose a role'),
});

export function TeamPage() {
  const { can, canOrg } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [showPerms, setShowPerms] = useState<Role | null>(null);
  const team = useTeam();
  const roles = useQuery({ queryKey: ['roles'], queryFn: () => api.get<Role[]>('/roles'), enabled: can('role:read') });
  const assignable = (roles.data ?? []).filter((r) => !r.orgWide || canOrg('user:create'));
  const { register, handleSubmit, reset, formState } = useForm<z.infer<typeof userSchema>>({ resolver: zodResolver(userSchema), defaultValues: { name: '', email: '', password: '', roleKey: '' } });
  const refresh = () => qc.invalidateQueries({ queryKey: ['team'] });
  const create = useMutation({
    mutationFn: (v: z.infer<typeof userSchema>) => {
      const orgWide = roles.data?.find((r) => r.key === v.roleKey)?.orgWide;
      return orgWide ? api.post('/admin/users', v, { company: false }) : api.post('/users', v);
    },
    onSuccess: () => { reset(); setOpen(false); refresh(); },
  });
  const update = useMutation({ mutationFn: (v: { id: string; patch: Record<string, unknown> }) => api.patch(`/users/${v.id}`, v.patch), onSuccess: refresh });
  const remove = useMutation({ mutationFn: (id: string) => api.delete(`/users/${id}`), onSuccess: refresh });

  const rowRole = (u: TeamUser) => u.roles.find((r) => !r.orgWide);
  return (
    <>
      <PageHeader title="Team & roles" subtitle="People with access to this company" actions={can('user:create') && <Button onClick={() => setOpen(true)}><Plus className="h-4 w-4" /> Add user</Button>} />
      <ErrorBox error={update.error ?? remove.error} />
      {team.isLoading ? <Spinner /> : team.error ? <ErrorBox error={team.error} /> : (
        <Table>
          <thead><tr><Th>Name</Th><Th>Email</Th><Th>Role</Th><Th>Status</Th><Th>Last sign-in</Th><Th /></tr></thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {team.data?.map((u) => {
              const orgOnly = u.roles.every((r) => r.orgWide);
              const editable = can('user:update') && !u.roles.some((r) => r.orgWide);
              return (
                <tr key={u.id}>
                  <Td className="font-medium">{u.name}</Td><Td>{u.email}</Td>
                  <Td>
                    {editable && roles.data ? (
                      <Select aria-label={`Role for ${u.name}`} value={rowRole(u)?.key ?? ''} onChange={(e) => update.mutate({ id: u.id, patch: { roleKey: e.target.value } })}>
                        {assignable.filter((r) => !r.orgWide).map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}
                        {rowRole(u) && !assignable.some((r) => r.key === rowRole(u)!.key) && <option value={rowRole(u)!.key}>{rowRole(u)!.name}</option>}
                      </Select>
                    ) : u.roles.map((r) => <Badge key={r.key} tone={r.orgWide ? 'violet' : 'blue'}>{r.name}{r.orgWide ? ' (group)' : ''}</Badge>)}
                  </Td>
                  <Td><Badge tone={statusTone(u.status)}>{u.status}</Badge></Td>
                  <Td>{dateTimeFmt(u.lastLoginAt)}</Td>
                  <Td className="text-right">
                    {editable && (
                      <div className="flex justify-end gap-1">
                        <Button variant="ghost" onClick={() => update.mutate({ id: u.id, patch: { status: u.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE' } })}>{u.status === 'ACTIVE' ? 'Suspend' : 'Activate'}</Button>
                        {can('user:delete') && !orgOnly && <Button variant="ghost" aria-label={`Remove ${u.name}`} onClick={() => confirm(`Remove ${u.name} from this company?`) && remove.mutate(u.id)}><Trash2 className="h-4 w-4" /></Button>}
                      </div>
                    )}
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}

      {roles.data && (
        <Card className="mt-8" title="Roles and permissions">
          <div className="flex flex-wrap gap-2">
            {roles.data.map((r) => <Button key={r.key} variant="secondary" onClick={() => setShowPerms(r)}>{r.name}</Button>)}
          </div>
          <p className="mt-3 text-sm text-slate-500">Permissions are enforced by the API on every request, not just hidden in the interface.</p>
        </Card>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title="Add user">
        <form className="space-y-4" onSubmit={handleSubmit((v) => create.mutate(v))}>
          <ErrorBox error={create.error} />
          <Field label="Full name" error={formState.errors.name?.message}><Input {...register('name')} /></Field>
          <Field label="Email" error={formState.errors.email?.message}><Input type="email" {...register('email')} /></Field>
          <Field label="Temporary password" error={formState.errors.password?.message} hint="Share securely; the user can change it after signing in."><Input type="password" autoComplete="new-password" {...register('password')} /></Field>
          <Field label="Role" error={formState.errors.roleKey?.message}>
            <Select {...register('roleKey')}><option value="">Select a role…</option>{assignable.map((r) => <option key={r.key} value={r.key}>{r.name}{r.orgWide ? ' (all companies)' : ''}</option>)}</Select>
          </Field>
          <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button type="submit" loading={create.isPending}>Create user</Button></div>
        </form>
      </Modal>
      <Modal open={!!showPerms} onClose={() => setShowPerms(null)} title={showPerms?.name ?? ''} wide>
        <p className="mb-3 text-sm text-slate-500">{showPerms?.description}</p>
        {showPerms?.permissions.length === 0 ? <p className="text-sm">No CRM permissions.</p> : (
          <div className="flex flex-wrap gap-1.5">{showPerms?.permissions.map((p) => <Badge key={p}>{p}</Badge>)}</div>
        )}
      </Modal>
    </>
  );
}

/* ----------------------------------- Audit ---------------------------------- */

interface AuditRow { id: string; action: string; entity: string; entityId: string | null; userName: string | null; createdAt: string; ip: string | null }

export function AuditPage() {
  const { companyId } = useAuth();
  const [page, setPage] = useState(1);
  const q = useQuery({ queryKey: ['audit', companyId, page], queryFn: () => api.get<Paged<AuditRow>>(`/audit-logs?page=${page}&pageSize=50`) });
  return (
    <>
      <PageHeader title="Audit log" subtitle="Every create, update, delete, export and sign-in is recorded" />
      {q.isLoading ? <Spinner /> : q.error ? <ErrorBox error={q.error} /> : q.data && (
        <>
          <Table>
            <thead><tr><Th>When</Th><Th>User</Th><Th>Action</Th><Th>Record</Th><Th>IP</Th></tr></thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {q.data.items.map((a) => (
                <tr key={a.id}><Td>{dateTimeFmt(a.createdAt)}</Td><Td>{a.userName ?? 'System / public form'}</Td><Td><Badge>{a.action}</Badge></Td><Td>{a.entity}{a.entityId && <span className="text-xs text-slate-400"> {a.entityId.slice(0, 8)}</span>}</Td><Td>{a.ip ?? '—'}</Td></tr>
              ))}
            </tbody>
          </Table>
          <Pagination page={q.data.page} pageSize={q.data.pageSize} total={q.data.total} onPage={setPage} />
        </>
      )}
    </>
  );
}

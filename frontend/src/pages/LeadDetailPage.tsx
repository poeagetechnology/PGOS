import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Trash2, UserCheck } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ActivityItem, ActivityPanel } from '../components/ActivityPanel';
import { Badge, Button, Card, ErrorBox, Field, Input, Modal, PageHeader, Select, Spinner, statusTone } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { dateFmt } from '../lib/utils';
import { Lead, useTeam } from './LeadsPage';

type LeadDetail = Lead & { activities: ActivityItem[] };

export function LeadDetailPage() {
  const { id = '' } = useParams();
  const { can, companyId } = useAuth();
  const nav = useNavigate();
  const qc = useQueryClient();
  const team = useTeam();
  const [convertOpen, setConvertOpen] = useState(false);
  const [dealTitle, setDealTitle] = useState('');
  const [dealValue, setDealValue] = useState('');
  const key = ['lead', companyId, id];
  const q = useQuery({ queryKey: key, queryFn: () => api.get<LeadDetail>(`/leads/${id}`) });
  const update = useMutation({
    mutationFn: (patch: Record<string, unknown>) => api.patch(`/leads/${id}`, patch),
    onSuccess: () => { qc.invalidateQueries({ queryKey: key }); qc.invalidateQueries({ queryKey: ['leads'] }); qc.invalidateQueries({ queryKey: ['dashboard'] }); },
  });
  const remove = useMutation({ mutationFn: () => api.delete(`/leads/${id}`), onSuccess: () => { qc.invalidateQueries({ queryKey: ['leads'] }); nav('/leads'); } });
  const convert = useMutation({
    mutationFn: () => api.post<{ customer: { id: string } }>(`/leads/${id}/convert`, { ...(dealTitle ? { dealTitle } : {}), ...(dealValue ? { dealValue } : {}) }),
    onSuccess: (r) => { qc.invalidateQueries({ queryKey: ['leads'] }); qc.invalidateQueries({ queryKey: ['customers'] }); qc.invalidateQueries({ queryKey: ['dashboard'] }); nav(`/customers/${r.customer.id}`); },
  });

  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorBox error={q.error} />;
  const l = q.data;
  const converted = l.status === 'CONVERTED';

  return (
    <>
      <Link to="/leads" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800"><ArrowLeft className="h-4 w-4" /> Leads</Link>
      <PageHeader
        title={l.name}
        subtitle={l.businessName ?? undefined}
        actions={
          <>
            {can('customer:create') && can('lead:update') && !converted && <Button onClick={() => setConvertOpen(true)}><UserCheck className="h-4 w-4" /> Convert to customer</Button>}
            {can('lead:delete') && <Button variant="danger" loading={remove.isPending} onClick={() => confirm('Delete this lead?') && remove.mutate()}><Trash2 className="h-4 w-4" /> Delete</Button>}
          </>
        }
      />
      <ErrorBox error={update.error ?? remove.error} />
      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Details" className="lg:col-span-1">
          <dl className="space-y-3 text-sm">
            {([['Email', l.email], ['Phone', l.phone], ['Industry', l.industry], ['City', l.city], ['Source', l.sourceDetail ? `${l.source} (${l.sourceDetail})` : l.source], ['Created', dateFmt(l.createdAt)], ['Score', `${l.score}/100`]] as const).map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4"><dt className="text-slate-500">{k}</dt><dd className="text-right font-medium">{v ?? '—'}</dd></div>
            ))}
            <div className="flex justify-between gap-4"><dt className="text-slate-500">Consent</dt><dd>{l.consentGiven ? <Badge tone="green">Given</Badge> : <Badge>Not recorded</Badge>}</dd></div>
          </dl>
          {l.message && <p className="mt-4 rounded-lg bg-slate-50 p-3 text-sm whitespace-pre-wrap dark:bg-slate-800">{l.message}</p>}
          {can('lead:update') && (
            <div className="mt-5 space-y-3 border-t border-slate-100 pt-4 dark:border-slate-800">
              <Field label="Status">
                {converted ? <div><Badge tone={statusTone(l.status)}>{l.status}</Badge></div> : (
                  <Select value={l.status} onChange={(e) => update.mutate({ status: e.target.value })}>
                    {['NEW', 'CONTACTED', 'QUALIFIED', 'UNQUALIFIED'].map((s) => <option key={s}>{s}</option>)}
                  </Select>
                )}
              </Field>
              {can('lead:view_all') && team.data && (
                <Field label="Assigned to">
                  <Select value={l.assignedTo?.id ?? ''} onChange={(e) => e.target.value && update.mutate({ assignedToId: e.target.value })}>
                    <option value="">Unassigned</option>
                    {team.data.filter((u) => u.status === 'ACTIVE').map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                  </Select>
                </Field>
              )}
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={l.optedOut} onChange={(e) => update.mutate({ optedOut: e.target.checked })} /> Contact opted out (do not contact)</label>
            </div>
          )}
        </Card>
        <Card title="Activity & follow-ups" className="lg:col-span-2">
          <ActivityPanel entity="leadId" entityId={id} activities={l.activities} invalidate={key} />
        </Card>
      </div>

      <Modal open={convertOpen} onClose={() => setConvertOpen(false)} title="Convert lead to customer">
        <div className="space-y-4">
          <p className="text-sm text-slate-500">A customer record is created from this lead. Optionally open a deal in your sales pipeline.</p>
          <Field label="Deal title (optional)"><Input value={dealTitle} onChange={(e) => setDealTitle(e.target.value)} /></Field>
          <Field label="Deal value in ₹ (optional)" hint="Up to 2 decimals, e.g. 85000.00"><Input inputMode="decimal" value={dealValue} onChange={(e) => setDealValue(e.target.value)} /></Field>
          <ErrorBox error={convert.error} />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setConvertOpen(false)}>Cancel</Button>
            <Button loading={convert.isPending} onClick={() => convert.mutate()}>Convert</Button>
          </div>
        </div>
      </Modal>
    </>
  );
}

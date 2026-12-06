import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Settings2, Trash2 } from 'lucide-react';
import { DragEvent, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { ActivityItem, ActivityPanel } from '../components/ActivityPanel';
import { Badge, Button, ErrorBox, Field, Input, Modal, PageHeader, Select, Spinner, Textarea, statusTone } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { dateFmt, inr } from '../lib/utils';
import { useTeam } from './LeadsPage';

interface Stage { id: string; name: string; kind: 'OPEN' | 'WON' | 'LOST'; probability: number; position: number }
interface Deal {
  id: string; title: string; value: string; stageId: string; expectedCloseDate: string | null; closedAt: string | null; lostReason: string | null;
  customer: { id: string; name: string } | null; owner: { id: string; name: string } | null;
}
interface Board { pipeline: { id: string; name: string }; stages: (Stage & { deals: Deal[]; total: string })[] }
interface Pipeline { id: string; name: string; isDefault: boolean; stages: Stage[] }

const dealSchema = z.object({
  title: z.string().min(2, 'Title is required').max(200),
  value: z.string().regex(/^\d{1,12}(\.\d{1,2})?$/, 'Enter an amount with up to 2 decimals'),
  expectedCloseDate: z.string(),
  customerId: z.string(),
  ownerId: z.string(),
  stageId: z.string(),
});
type DealForm = z.infer<typeof dealSchema>;

function DealModal({ open, onClose, board, deal, pipelineId }: { open: boolean; onClose: () => void; board: Board; deal?: Deal; pipelineId: string }) {
  const { can, companyId } = useAuth();
  const qc = useQueryClient();
  const team = useTeam();
  const customers = useQuery({ queryKey: ['customers-all', companyId], queryFn: () => api.get<{ items: { id: string; name: string }[] }>('/customers?pageSize=200'), enabled: can('customer:read') && open });
  const detail = useQuery({ queryKey: ['deal', companyId, deal?.id], queryFn: () => api.get<{ activities: ActivityItem[] }>(`/deals/${deal!.id}`), enabled: !!deal && open });
  const { register, handleSubmit, formState } = useForm<DealForm>({
    resolver: zodResolver(dealSchema),
    values: {
      title: deal?.title ?? '', value: deal ? Number(deal.value).toFixed(2) : '0', expectedCloseDate: deal?.expectedCloseDate?.slice(0, 10) ?? '',
      customerId: deal?.customer?.id ?? '', ownerId: deal?.owner?.id ?? '', stageId: board.stages[0]?.id ?? '',
    },
  });
  const done = () => { qc.invalidateQueries({ queryKey: ['board'] }); qc.invalidateQueries({ queryKey: ['dashboard'] }); onClose(); };
  const save = useMutation({
    mutationFn: (v: DealForm) => {
      const body = {
        title: v.title, value: v.value, ...(v.expectedCloseDate ? { expectedCloseDate: new Date(v.expectedCloseDate).toISOString() } : {}),
        ...(v.customerId ? { customerId: v.customerId } : {}), ...(v.ownerId && can('deal:view_all') ? { ownerId: v.ownerId } : {}),
      };
      return deal ? api.patch(`/deals/${deal.id}`, body) : api.post('/deals', { ...body, pipelineId, stageId: v.stageId });
    },
    onSuccess: done,
  });
  const remove = useMutation({ mutationFn: () => api.delete(`/deals/${deal!.id}`), onSuccess: done });

  return (
    <Modal open={open} onClose={onClose} title={deal ? 'Deal details' : 'New deal'} wide>
      <form className="space-y-4" onSubmit={handleSubmit((v) => save.mutate(v))}>
        <ErrorBox error={save.error ?? remove.error} />
        <Field label="Title *" error={formState.errors.title?.message}><Input {...register('title')} /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Value (₹)" error={formState.errors.value?.message}><Input inputMode="decimal" {...register('value')} /></Field>
          <Field label="Expected close date"><Input type="date" {...register('expectedCloseDate')} /></Field>
          <Field label="Customer"><Select {...register('customerId')}><option value="">—</option>{customers.data?.items.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
          {can('deal:view_all') && team.data && <Field label="Owner"><Select {...register('ownerId')}><option value="">Me</option>{team.data.filter((u) => u.status === 'ACTIVE').map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select></Field>}
          {!deal && <Field label="Stage"><Select {...register('stageId')}>{board.stages.filter((s) => s.kind !== 'LOST').map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>}
        </div>
        <div className="flex justify-between gap-2">
          <div>{deal && can('deal:delete') && <Button type="button" variant="danger" loading={remove.isPending} onClick={() => confirm('Delete this deal?') && remove.mutate()}><Trash2 className="h-4 w-4" /> Delete</Button>}</div>
          <div className="flex gap-2">
            <Button type="button" variant="secondary" onClick={onClose}>Close</Button>
            {(deal ? can('deal:update') : can('deal:create')) && <Button type="submit" loading={save.isPending}>Save</Button>}
          </div>
        </div>
      </form>
      {deal && detail.data && <div className="mt-6 border-t border-slate-100 pt-4 dark:border-slate-800"><ActivityPanel entity="dealId" entityId={deal.id} activities={detail.data.activities} invalidate={['deal', companyId, deal.id]} /></div>}
    </Modal>
  );
}

function StagesModal({ open, onClose, pipeline }: { open: boolean; onClose: () => void; pipeline: Pipeline }) {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const refresh = () => { qc.invalidateQueries({ queryKey: ['pipelines'] }); qc.invalidateQueries({ queryKey: ['board'] }); };
  const add = useMutation({ mutationFn: () => api.post(`/pipelines/${pipeline.id}/stages`, { name, position: Math.max(0, pipeline.stages.findIndex((s) => s.kind === 'WON')) }), onSuccess: () => { setName(''); refresh(); } });
  const rename = useMutation({ mutationFn: (v: { id: string; name: string }) => api.patch(`/pipelines/${pipeline.id}/stages/${v.id}`, { name: v.name }), onSuccess: refresh });
  const del = useMutation({ mutationFn: (id: string) => api.delete(`/pipelines/${pipeline.id}/stages/${id}`), onSuccess: refresh });
  const move = useMutation({ mutationFn: (v: { id: string; position: number }) => api.patch(`/pipelines/${pipeline.id}/stages/${v.id}`, { position: v.position }), onSuccess: refresh });
  return (
    <Modal open={open} onClose={onClose} title={`Stages — ${pipeline.name}`}>
      <div className="space-y-3">
        <ErrorBox error={add.error ?? rename.error ?? del.error ?? move.error} />
        {pipeline.stages.map((s, i) => (
          <div key={s.id} className="flex items-center gap-2">
            <Input aria-label={`Stage ${i + 1} name`} defaultValue={s.name} onBlur={(e) => e.target.value && e.target.value !== s.name && rename.mutate({ id: s.id, name: e.target.value })} />
            <Badge tone={statusTone(s.kind)}>{s.kind}</Badge>
            <Button variant="ghost" aria-label={`Move ${s.name} up`} disabled={i === 0} onClick={() => move.mutate({ id: s.id, position: i - 1 })}>↑</Button>
            <Button variant="ghost" aria-label={`Move ${s.name} down`} disabled={i === pipeline.stages.length - 1} onClick={() => move.mutate({ id: s.id, position: i + 1 })}>↓</Button>
            <Button variant="ghost" aria-label={`Delete ${s.name}`} onClick={() => confirm(`Delete stage "${s.name}"?`) && del.mutate(s.id)}><Trash2 className="h-4 w-4" /></Button>
          </div>
        ))}
        <div className="flex gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
          <Input placeholder="New stage name" aria-label="New stage name" value={name} onChange={(e) => setName(e.target.value)} />
          <Button disabled={!name.trim()} loading={add.isPending} onClick={() => add.mutate()}><Plus className="h-4 w-4" /> Add</Button>
        </div>
      </div>
    </Modal>
  );
}

export function PipelinePage() {
  const { can, companyId } = useAuth();
  const qc = useQueryClient();
  const [pipelineId, setPipelineId] = useState('');
  const [dealOpen, setDealOpen] = useState<Deal | 'new' | null>(null);
  const [stagesOpen, setStagesOpen] = useState(false);
  const [lostFor, setLostFor] = useState<{ dealId: string; stageId: string } | null>(null);
  const [reason, setReason] = useState('');
  const [dragOver, setDragOver] = useState<string | null>(null);
  const pipelines = useQuery({ queryKey: ['pipelines', companyId], queryFn: () => api.get<Pipeline[]>('/pipelines'), enabled: can('pipeline:read') });
  const q = useQuery({
    queryKey: ['board', companyId, pipelineId],
    queryFn: () => api.get<Board>(`/deals/board${pipelineId ? `?pipelineId=${pipelineId}` : ''}`),
  });
  const move = useMutation({
    mutationFn: (v: { dealId: string; stageId: string; lostReason?: string }) => api.patch(`/deals/${v.dealId}/stage`, { stageId: v.stageId, ...(v.lostReason ? { lostReason: v.lostReason } : {}) }),
    onSuccess: () => { setLostFor(null); setReason(''); qc.invalidateQueries({ queryKey: ['board'] }); qc.invalidateQueries({ queryKey: ['dashboard'] }); },
  });

  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorBox error={q.error} />;
  const board = q.data;
  const current = pipelines.data?.find((p) => p.id === board.pipeline.id);

  const onDrop = (e: DragEvent, stage: Stage) => {
    e.preventDefault();
    setDragOver(null);
    const dealId = e.dataTransfer.getData('text/deal');
    const from = board.stages.find((s) => s.deals.some((d) => d.id === dealId));
    if (!dealId || !from || from.id === stage.id || !can('deal:update')) return;
    if (stage.kind === 'LOST') setLostFor({ dealId, stageId: stage.id });
    else move.mutate({ dealId, stageId: stage.id });
  };

  return (
    <>
      <PageHeader
        title="Sales pipeline"
        subtitle="Drag deals between stages"
        actions={<>
          {pipelines.data && pipelines.data.length > 1 && (
            <Select aria-label="Pipeline" value={board.pipeline.id} onChange={(e) => setPipelineId(e.target.value)} className="w-52">{pipelines.data.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select>
          )}
          {can('pipeline:update') && current && <Button variant="secondary" onClick={() => setStagesOpen(true)}><Settings2 className="h-4 w-4" /> Stages</Button>}
          {can('deal:create') && <Button onClick={() => setDealOpen('new')}><Plus className="h-4 w-4" /> New deal</Button>}
        </>}
      />
      <ErrorBox error={move.error} />
      <div className="flex gap-4 overflow-x-auto pb-4">
        {board.stages.map((s) => (
          <div
            key={s.id}
            aria-label={`${s.name} column`}
            onDragOver={(e) => { e.preventDefault(); setDragOver(s.id); }}
            onDragLeave={() => setDragOver(null)}
            onDrop={(e) => onDrop(e, s)}
            className={`w-72 shrink-0 rounded-xl border p-3 transition ${dragOver === s.id ? 'border-blue-400 bg-blue-50 dark:bg-blue-950/40' : 'border-slate-200 bg-slate-100/70 dark:border-slate-800 dark:bg-slate-900/60'}`}
          >
            <div className="mb-3 flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-sm font-semibold">{s.name}<Badge tone={statusTone(s.kind)}>{s.deals.length}</Badge></h3>
              <span className="text-xs text-slate-500">{inr(s.total)}</span>
            </div>
            <div className="space-y-2">
              {s.deals.map((d) => (
                <button
                  key={d.id}
                  draggable={can('deal:update')}
                  onDragStart={(e) => e.dataTransfer.setData('text/deal', d.id)}
                  onClick={() => setDealOpen(d)}
                  className="w-full cursor-grab rounded-lg border border-slate-200 bg-white p-3 text-left shadow-sm hover:border-blue-300 dark:border-slate-700 dark:bg-slate-800"
                >
                  <p className="text-sm font-medium">{d.title}</p>
                  <p className="text-sm font-semibold text-blue-700 dark:text-blue-300">{inr(d.value)}</p>
                  <p className="mt-1 text-xs text-slate-500">{d.customer?.name ?? 'No customer'}{d.owner && ` · ${d.owner.name}`}</p>
                  {d.expectedCloseDate && <p className="text-xs text-slate-500">Close {dateFmt(d.expectedCloseDate)}</p>}
                  {d.lostReason && <p className="text-xs text-red-600">Lost: {d.lostReason}</p>}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>

      {dealOpen && <DealModal open onClose={() => setDealOpen(null)} board={board} deal={dealOpen === 'new' ? undefined : dealOpen} pipelineId={board.pipeline.id} />}
      {current && <StagesModal open={stagesOpen} onClose={() => setStagesOpen(false)} pipeline={current} />}
      <Modal open={!!lostFor} onClose={() => setLostFor(null)} title="Mark deal as lost">
        <div className="space-y-4">
          <Field label="Reason *"><Textarea value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setLostFor(null)}>Cancel</Button>
            <Button variant="danger" disabled={!reason.trim()} loading={move.isPending} onClick={() => lostFor && move.mutate({ ...lostFor, lostReason: reason.trim() })}>Mark lost</Button>
          </div>
        </div>
      </Modal>
    </>
  );
}

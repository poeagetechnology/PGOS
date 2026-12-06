import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CalendarClock, CheckCircle2, MessageSquare, Phone, Mail, Users, ListTodo, ArrowRightLeft } from 'lucide-react';
import { ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { dateTimeFmt } from '../lib/utils';
import { Button, ErrorBox, Field, Input, Select, Textarea } from './ui';

export interface ActivityItem {
  id: string; type: string; subject: string; body: string | null; dueAt: string | null; completedAt: string | null; createdAt: string; user: { id: string; name: string } | null;
}

const icons: Record<string, ReactNode> = {
  NOTE: <MessageSquare className="h-4 w-4" />, CALL: <Phone className="h-4 w-4" />, EMAIL: <Mail className="h-4 w-4" />,
  MEETING: <Users className="h-4 w-4" />, TASK: <ListTodo className="h-4 w-4" />, STATUS_CHANGE: <ArrowRightLeft className="h-4 w-4" />,
};

const schema = z.object({ type: z.enum(['NOTE', 'CALL', 'EMAIL', 'MEETING', 'TASK']), subject: z.string().min(1, 'Required').max(200), body: z.string().max(5000), dueAt: z.string() });
type Values = z.infer<typeof schema>;

export function ActivityPanel({ entity, entityId, activities, invalidate }: { entity: 'leadId' | 'customerId' | 'dealId'; entityId: string; activities: ActivityItem[]; invalidate: unknown[] }) {
  const { can } = useAuth();
  const qc = useQueryClient();
  const { register, handleSubmit, reset, formState } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { type: 'NOTE', subject: '', body: '', dueAt: '' } });
  const refresh = () => { qc.invalidateQueries({ queryKey: invalidate }); qc.invalidateQueries({ queryKey: ['dashboard'] }); };
  const add = useMutation({
    mutationFn: (v: Values) => api.post('/activities', { type: v.type, subject: v.subject, body: v.body || undefined, dueAt: v.dueAt ? new Date(v.dueAt).toISOString() : undefined, [entity]: entityId }),
    onSuccess: () => { reset(); refresh(); },
  });
  const complete = useMutation({ mutationFn: (a: ActivityItem) => api.patch(`/activities/${a.id}`, { completed: !a.completedAt }), onSuccess: refresh });

  return (
    <div className="space-y-4">
      {can('activity:create') && (
        <form onSubmit={handleSubmit((v) => add.mutate(v))} className="space-y-3 rounded-lg bg-slate-50 p-4 dark:bg-slate-800/50">
          <ErrorBox error={add.error} />
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Type"><Select {...register('type')}><option>NOTE</option><option>CALL</option><option>EMAIL</option><option>MEETING</option><option>TASK</option></Select></Field>
            <div className="sm:col-span-2"><Field label="Subject" error={formState.errors.subject?.message}><Input {...register('subject')} /></Field></div>
          </div>
          <Field label="Details"><Textarea {...register('body')} /></Field>
          <div className="flex items-end justify-between gap-3">
            <Field label="Follow-up reminder (optional)"><Input type="datetime-local" {...register('dueAt')} /></Field>
            <Button type="submit" loading={add.isPending}>Add activity</Button>
          </div>
        </form>
      )}
      <ol className="space-y-3">
        {activities.length === 0 && <li className="text-sm text-slate-500">No activity yet.</li>}
        {activities.map((a) => (
          <li key={a.id} className="flex gap-3">
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-50 text-blue-600 dark:bg-blue-950">{icons[a.type]}</span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">{a.subject}</p>
              {a.body && <p className="text-sm whitespace-pre-wrap text-slate-600 dark:text-slate-300">{a.body}</p>}
              <p className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                {a.user?.name ?? 'System'} · {dateTimeFmt(a.createdAt)}
                {a.dueAt && <span className="inline-flex items-center gap-1"><CalendarClock className="h-3 w-3" /> due {dateTimeFmt(a.dueAt)}</span>}
                {a.completedAt && <span className="inline-flex items-center gap-1 text-emerald-600"><CheckCircle2 className="h-3 w-3" /> done</span>}
              </p>
            </div>
            {a.dueAt && can('activity:update') && <Button variant="ghost" onClick={() => complete.mutate(a)}>{a.completedAt ? 'Reopen' : 'Mark done'}</Button>}
          </li>
        ))}
      </ol>
    </div>
  );
}

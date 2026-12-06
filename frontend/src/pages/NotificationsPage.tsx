import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, EmptyState, ErrorBox, PageHeader, Pagination, Spinner } from '../components/ui';
import { Notification, useNotificationActions } from '../components/NotificationBell';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Paged, dateTimeFmt } from '../lib/utils';

export function NotificationsPage() {
  const { companyId } = useAuth();
  const nav = useNavigate();
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const { read, readAll } = useNotificationActions();
  const q = useQuery({
    queryKey: ['notifications', 'page', companyId, page, unreadOnly],
    queryFn: () => api.get<Paged<Notification>>(`/notifications?page=${page}&pageSize=20${unreadOnly ? '&unread=true' : ''}`),
  });
  const del = useMutation({ mutationFn: (id: string) => api.delete(`/notifications/${id}`), onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }) });
  return (
    <>
      <PageHeader title="Notifications" subtitle="Updates about leads, approvals, payments, stock, reminders and integrations" actions={<>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={unreadOnly} onChange={(e) => { setUnreadOnly(e.target.checked); setPage(1); }} /> Unread only</label>
        <Button variant="secondary" loading={readAll.isPending} onClick={() => readAll.mutate()}>Mark all read</Button>
      </>} />
      <ErrorBox error={del.error ?? read.error} />
      {q.isLoading ? <Spinner /> : q.error ? <ErrorBox error={q.error} /> : q.data && q.data.items.length === 0 ? <EmptyState title="No notifications" hint="New leads, approvals, payments and reminders will show up here." /> : q.data && (
        <>
          <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
            {q.data.items.map((n) => (
              <li key={n.id} className={`flex items-start gap-3 px-4 py-3 ${n.readAt ? '' : 'bg-blue-50/60 dark:bg-blue-950/30'}`}>
                <span className={`mt-2 h-2 w-2 shrink-0 rounded-full ${n.readAt ? 'bg-transparent' : 'bg-blue-600'}`} aria-hidden />
                <button className="min-w-0 flex-1 text-left" onClick={() => { if (!n.readAt) read.mutate(n.id); if (n.link) nav(n.link); }}>
                  <span className="block text-sm font-medium">{n.title}</span>
                  {n.body && <span className="block text-sm text-slate-500">{n.body}</span>}
                  <span className="block text-xs text-slate-400">{dateTimeFmt(n.createdAt)}</span>
                </button>
                <Button variant="ghost" aria-label="Delete notification" onClick={() => del.mutate(n.id)}><Trash2 className="h-4 w-4" /></Button>
              </li>
            ))}
          </ul>
          <Pagination page={q.data.page} pageSize={q.data.pageSize} total={q.data.total} onPage={setPage} />
        </>
      )}
    </>
  );
}

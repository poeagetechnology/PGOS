import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarCheck, ChevronLeft, ChevronRight, Phone, Plus, Receipt, Trash2, Users } from 'lucide-react';
import { FormEvent, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Button, ErrorBox, Field, Input, Modal, PageHeader, Select, Spinner, Textarea } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { inr } from '../lib/utils';
import { useTeam } from './LeadsPage';

interface EventItem {
  id: string; title: string; description: string | null; location: string | null; kind: string; startsAt: string; endsAt: string; allDay: boolean; shared: boolean;
  createdBy: { id: string; name: string }; attendees: { id: string; name: string }[]; canEdit: boolean;
}
interface FollowUp { id: string; type: string; subject: string; dueAt: string; completedAt: string | null; leadId: string | null; customerId: string | null; dealId: string | null }
interface InvoiceDue { id: string; number: string | null; dueDate: string; customer: string; balance: string }
interface Feed { events: EventItem[]; followUps: FollowUp[]; invoicesDue: InvoiceDue[] }

type Entry =
  | { kind: 'event'; key: string; title: string; at: Date; event: EventItem }
  | { kind: 'followup'; key: string; title: string; at: Date; item: FollowUp }
  | { kind: 'invoice'; key: string; title: string; at: Date; item: InvoiceDue };

const DAY = 86_400_000;
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const pad = (n: number) => String(n).padStart(2, '0');
const toLocalInput = (d: Date) => `${dayKey(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const timeFmt = (d: Date) => d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
const KINDS = ['MEETING', 'CALL', 'REMINDER', 'TASK', 'OTHER'];
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export const gridStart = (month: Date) => {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  return addDays(first, -((first.getDay() + 6) % 7));
};

const chip: Record<Entry['kind'], string> = {
  event: 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200',
  followup: 'bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-200',
  invoice: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200',
};

interface FormState { title: string; kind: string; allDay: boolean; start: string; end: string; location: string; description: string; shared: boolean; attendeeIds: string[] }

function EventModal({ onClose, event, day }: { onClose: () => void; event?: EventItem; day: Date }) {
  const { can, user } = useAuth();
  const qc = useQueryClient();
  const team = useTeam();
  const initialStart = event ? new Date(event.startsAt) : new Date(day.getFullYear(), day.getMonth(), day.getDate(), 10, 0);
  const initialEnd = event ? new Date(event.endsAt) : new Date(initialStart.getTime() + 60 * 60_000);
  const [f, setF] = useState<FormState>({
    title: event?.title ?? '', kind: event?.kind ?? 'MEETING', allDay: event?.allDay ?? false,
    start: event?.allDay ? dayKey(initialStart) : toLocalInput(initialStart), end: event?.allDay ? dayKey(initialEnd) : toLocalInput(initialEnd),
    location: event?.location ?? '', description: event?.description ?? '', shared: event?.shared ?? false, attendeeIds: event?.attendees.map((a) => a.id) ?? [],
  });
  const [localError, setLocalError] = useState<string | null>(null);
  const readOnly = !!event && !event.canEdit;
  const done = () => { qc.invalidateQueries({ queryKey: ['calendar'] }); onClose(); };
  const save = useMutation({
    mutationFn: () => {
      const startsAt = f.allDay ? new Date(`${f.start}T00:00:00`) : new Date(f.start);
      const endsAt = f.allDay ? new Date(`${f.end}T23:59:00`) : new Date(f.end);
      const body = { title: f.title.trim(), kind: f.kind, allDay: f.allDay, shared: f.shared, startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), attendeeIds: f.attendeeIds, ...(f.location ? { location: f.location } : {}), ...(f.description ? { description: f.description } : {}) };
      return event ? api.patch(`/calendar/events/${event.id}`, body) : api.post('/calendar/events', body);
    },
    onSuccess: done,
  });
  const del = useMutation({ mutationFn: () => api.delete(`/calendar/events/${event!.id}`), onSuccess: done });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!f.title.trim()) return setLocalError('Give the event a title');
    if (!f.start || !f.end) return setLocalError('Choose when it starts and ends');
    if (new Date(f.end) < new Date(f.start)) return setLocalError('The event cannot end before it starts');
    setLocalError(null);
    save.mutate();
  };
  const people = (team.data ?? []).filter((u) => u.status === 'ACTIVE' && u.id !== user?.id && (event ? u.id !== event.createdBy.id : true));
  const toggle = (id: string) => setF({ ...f, attendeeIds: f.attendeeIds.includes(id) ? f.attendeeIds.filter((x) => x !== id) : [...f.attendeeIds, id] });

  return (
    <Modal open onClose={onClose} title={event ? (readOnly ? 'Event' : 'Edit event') : 'New event'} wide>
      <form className="space-y-4" onSubmit={submit}>
        <ErrorBox error={save.error ?? del.error} />
        {localError && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{localError}</div>}
        <fieldset disabled={readOnly} className="space-y-4">
          <Field label="Title *"><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Type"><Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{KINDS.map((k) => <option key={k}>{k}</option>)}</Select></Field>
            <label className="flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" checked={f.allDay} onChange={(e) => setF({ ...f, allDay: e.target.checked, start: e.target.checked ? f.start.slice(0, 10) : `${f.start.slice(0, 10)}T10:00`, end: e.target.checked ? f.end.slice(0, 10) : `${f.end.slice(0, 10)}T11:00` })} /> All day</label>
            <Field label="Starts"><Input type={f.allDay ? 'date' : 'datetime-local'} value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /></Field>
            <Field label="Ends"><Input type={f.allDay ? 'date' : 'datetime-local'} value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} /></Field>
          </div>
          <Field label="Location or link"><Input value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} /></Field>
          <Field label="Details"><Textarea value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={f.shared} onChange={(e) => setF({ ...f, shared: e.target.checked })} /><span>Share with everyone in this company<span className="block text-xs text-slate-500">Otherwise only you and the people you invite can see it.</span></span></label>
          {can('user:read') && people.length > 0 && (
            <div>
              <p className="mb-1 text-sm font-medium">Invite people</p>
              <div className="grid max-h-40 gap-1 overflow-y-auto rounded-lg border border-slate-200 p-2 sm:grid-cols-2 dark:border-slate-700">
                {people.map((u) => <label key={u.id} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.attendeeIds.includes(u.id)} onChange={() => toggle(u.id)} /> {u.name}</label>)}
              </div>
            </div>
          )}
        </fieldset>
        {event && <p className="text-xs text-slate-500">Organised by {event.createdBy.name}{event.attendees.length > 0 && ` · with ${event.attendees.map((a) => a.name).join(', ')}`}</p>}
        <div className="flex justify-between gap-2">
          <div>{event?.canEdit && <Button type="button" variant="danger" loading={del.isPending} onClick={() => confirm('Delete this event?') && del.mutate()}><Trash2 className="h-4 w-4" /> Delete</Button>}</div>
          <div className="flex gap-2"><Button type="button" variant="secondary" onClick={onClose}>{readOnly ? 'Close' : 'Cancel'}</Button>{!readOnly && <Button type="submit" loading={save.isPending}>Save</Button>}</div>
        </div>
      </form>
    </Modal>
  );
}

export function CalendarPage() {
  const { can, companyId } = useAuth();
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [selected, setSelected] = useState(() => new Date());
  const [modal, setModal] = useState<{ event?: EventItem } | null>(null);
  const start = gridStart(month);
  const from = start.toISOString();
  const to = new Date(addDays(start, 42).getTime() - 1).toISOString();
  const q = useQuery({ queryKey: ['calendar', companyId, from], queryFn: () => api.get<Feed>(`/calendar?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`) });

  const byDay = useMemo(() => {
    const map = new Map<string, Entry[]>();
    const push = (d: Date, e: Entry) => map.set(dayKey(d), [...(map.get(dayKey(d)) ?? []), e]);
    for (const ev of q.data?.events ?? []) {
      const s = new Date(ev.startsAt);
      const e = new Date(ev.endsAt);
      const days = Math.min(14, Math.floor((new Date(e.getFullYear(), e.getMonth(), e.getDate()).getTime() - new Date(s.getFullYear(), s.getMonth(), s.getDate()).getTime()) / DAY));
      for (let i = 0; i <= days; i++) push(addDays(s, i), { kind: 'event', key: `${ev.id}-${i}`, title: ev.title, at: s, event: ev });
    }
    for (const f of q.data?.followUps ?? []) push(new Date(f.dueAt), { kind: 'followup', key: f.id, title: f.subject, at: new Date(f.dueAt), item: f });
    for (const i of q.data?.invoicesDue ?? []) push(new Date(i.dueDate), { kind: 'invoice', key: i.id, title: `${i.number ?? 'Invoice'} due`, at: new Date(i.dueDate), item: i });
    for (const list of map.values()) list.sort((a, b) => a.at.getTime() - b.at.getTime());
    return map;
  }, [q.data]);

  const days = Array.from({ length: 42 }, (_, i) => addDays(start, i));
  const today = dayKey(new Date());
  const sel = byDay.get(dayKey(selected)) ?? [];

  return (
    <>
      <PageHeader title="Calendar" subtitle="Meetings, calls and reminders, plus your CRM follow-ups and invoice due dates" actions={<>
        <Button variant="secondary" onClick={() => { const n = new Date(); setMonth(new Date(n.getFullYear(), n.getMonth(), 1)); setSelected(n); }}>Today</Button>
        {can('calendar:create') && <Button onClick={() => setModal({})}><Plus className="h-4 w-4" /> New event</Button>}
      </>} />
      <div className="mb-3 flex items-center gap-2">
        <Button variant="secondary" aria-label="Previous month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}><ChevronLeft className="h-4 w-4" /></Button>
        <h2 className="min-w-40 text-center text-lg font-semibold" aria-live="polite">{month.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}</h2>
        <Button variant="secondary" aria-label="Next month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}><ChevronRight className="h-4 w-4" /></Button>
        <div className="ml-auto hidden gap-2 text-xs sm:flex"><Badge tone="blue">Events</Badge><Badge tone="violet">My follow-ups</Badge>{can('invoice:read') && <Badge tone="amber">Invoices due</Badge>}</div>
      </div>
      <ErrorBox error={q.error} />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900" role="grid" aria-label="Month view">
            <div className="grid grid-cols-7 border-b border-slate-100 text-center text-xs font-semibold text-slate-500 dark:border-slate-800">{WEEKDAYS.map((d) => <div key={d} className="py-2">{d}</div>)}</div>
            <div className="grid grid-cols-7">
              {days.map((d) => {
                const key = dayKey(d);
                const items = byDay.get(key) ?? [];
                const inMonth = d.getMonth() === month.getMonth();
                return (
                  <button key={key} role="gridcell" aria-label={`${d.toDateString()}, ${items.length} items`} aria-selected={key === dayKey(selected)} onClick={() => setSelected(d)} onDoubleClick={() => can('calendar:create') && (setSelected(d), setModal({}))}
                    className={`min-h-24 border-r border-b border-slate-100 p-1 text-left align-top hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50 ${inMonth ? '' : 'bg-slate-50/60 text-slate-400 dark:bg-slate-950/40'} ${key === dayKey(selected) ? 'ring-2 ring-blue-500 ring-inset' : ''}`}>
                    <span className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs ${key === today ? 'bg-blue-600 font-semibold text-white' : ''}`}>{d.getDate()}</span>
                    <span className="mt-0.5 block space-y-0.5">
                      {items.slice(0, 3).map((e) => <span key={e.key} className={`block truncate rounded px-1 py-0.5 text-[11px] ${chip[e.kind]}`}>{e.title}</span>)}
                      {items.length > 3 && <span className="block px-1 text-[11px] text-slate-500">+{items.length - 3} more</span>}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
          {q.isLoading && <Spinner />}
        </div>

        <aside className="space-y-3" aria-label="Selected day">
          <h2 className="text-sm font-semibold">{selected.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</h2>
          {sel.length === 0 && <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500 dark:border-slate-700">Nothing scheduled.{can('calendar:create') && <> <button className="text-blue-600 underline" onClick={() => setModal({})}>Add an event</button></>}</p>}
          {sel.map((e) => (
            <div key={e.key} className="rounded-xl border border-slate-200 bg-white p-3 text-sm dark:border-slate-800 dark:bg-slate-900">
              {e.kind === 'event' && (
                <button className="w-full text-left" onClick={() => setModal({ event: e.event })}>
                  <p className="flex items-center gap-2 font-medium"><CalendarCheck className="h-4 w-4 text-blue-600" />{e.title}{e.event.shared && <Badge>Shared</Badge>}</p>
                  <p className="text-xs text-slate-500">{e.event.allDay ? 'All day' : `${timeFmt(new Date(e.event.startsAt))} – ${timeFmt(new Date(e.event.endsAt))}`}{e.event.location && ` · ${e.event.location}`}</p>
                  {e.event.attendees.length > 0 && <p className="mt-1 flex items-center gap-1 text-xs text-slate-500"><Users className="h-3 w-3" /> {e.event.attendees.map((a) => a.name).join(', ')}</p>}
                </button>
              )}
              {e.kind === 'followup' && (
                <Link to={e.item.leadId ? `/leads/${e.item.leadId}` : e.item.customerId ? `/customers/${e.item.customerId}` : '/pipeline'} className="block">
                  <p className="flex items-center gap-2 font-medium"><Phone className="h-4 w-4 text-violet-600" />{e.title}{e.item.completedAt && <Badge tone="green">Done</Badge>}</p>
                  <p className="text-xs text-slate-500">Follow-up · {timeFmt(e.at)}</p>
                </Link>
              )}
              {e.kind === 'invoice' && (
                <Link to={`/invoices/${e.item.id}`} className="block">
                  <p className="flex items-center gap-2 font-medium"><Receipt className="h-4 w-4 text-amber-600" />{e.title}</p>
                  <p className="text-xs text-slate-500">{e.item.customer} · balance {inr(e.item.balance)}</p>
                </Link>
              )}
            </div>
          ))}
        </aside>
      </div>
      {modal && <EventModal onClose={() => setModal(null)} event={modal.event} day={selected} />}
    </>
  );
}

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pin, PinOff, Plus, Search, Trash2, Users } from 'lucide-react';
import { FormEvent, useState } from 'react';
import { Badge, Button, EmptyState, ErrorBox, Field, Input, Modal, PageHeader, Spinner, Textarea } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { dateFmt } from '../lib/utils';

export const COLORS: Record<string, string> = {
  yellow: 'bg-yellow-100 border-yellow-200 dark:bg-yellow-950/50 dark:border-yellow-900',
  blue: 'bg-sky-100 border-sky-200 dark:bg-sky-950/50 dark:border-sky-900',
  green: 'bg-emerald-100 border-emerald-200 dark:bg-emerald-950/50 dark:border-emerald-900',
  pink: 'bg-pink-100 border-pink-200 dark:bg-pink-950/50 dark:border-pink-900',
  purple: 'bg-violet-100 border-violet-200 dark:bg-violet-950/50 dark:border-violet-900',
  white: 'bg-white border-slate-200 dark:bg-slate-900 dark:border-slate-700',
};

interface Note { id: string; title: string; body: string; color: string; pinned: boolean; shared: boolean; tags: string[]; updatedAt: string; author: { id: string; name: string }; canEdit: boolean }

export function ColorPicker({ value, onChange, colors }: { value: string; onChange: (c: string) => void; colors: string[] }) {
  return (
    <div className="flex gap-2" role="radiogroup" aria-label="Colour">
      {colors.map((c) => (
        <button key={c} type="button" role="radio" aria-checked={value === c} aria-label={c} onClick={() => onChange(c)} className={`h-7 w-7 rounded-full border-2 ${COLORS[c].split(' ')[0]} ${value === c ? 'border-blue-600 ring-2 ring-blue-300' : 'border-slate-300'}`} />
      ))}
    </div>
  );
}

function NoteModal({ note, onClose }: { note?: Note; onClose: () => void }) {
  const qc = useQueryClient();
  const readOnly = !!note && !note.canEdit;
  const [f, setF] = useState({ title: note?.title ?? '', body: note?.body ?? '', color: note?.color ?? 'yellow', pinned: note?.pinned ?? false, shared: note?.shared ?? false, tags: (note?.tags ?? []).join(', ') });
  const [localError, setLocalError] = useState<string | null>(null);
  const done = () => { qc.invalidateQueries({ queryKey: ['notes'] }); onClose(); };
  const save = useMutation({
    mutationFn: () => {
      const tags = f.tags.split(',').map((t) => t.trim()).filter(Boolean).slice(0, 10);
      const body = { title: f.title.trim(), body: f.body, color: f.color, pinned: f.pinned, shared: f.shared, tags };
      return note ? api.patch(`/notes/${note.id}`, body) : api.post('/notes', body);
    },
    onSuccess: done,
  });
  const del = useMutation({ mutationFn: () => api.delete(`/notes/${note!.id}`), onSuccess: done });
  const submit = (e: FormEvent) => { e.preventDefault(); if (!f.title.trim()) return setLocalError('Give the note a title'); setLocalError(null); save.mutate(); };
  return (
    <Modal open onClose={onClose} title={note ? (readOnly ? 'Shared note' : 'Edit note') : 'New note'} wide>
      <form className="space-y-4" onSubmit={submit}>
        <ErrorBox error={save.error ?? del.error} />
        {localError && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{localError}</div>}
        <fieldset disabled={readOnly} className="space-y-4">
          <Field label="Title *"><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
          <Field label="Note"><Textarea rows={8} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></Field>
          <Field label="Tags" hint="Comma separated, e.g. pricing, hospitals"><Input value={f.tags} onChange={(e) => setF({ ...f, tags: e.target.value })} /></Field>
          <ColorPicker value={f.color} onChange={(color) => setF({ ...f, color })} colors={['yellow', 'blue', 'green', 'pink', 'purple', 'white']} />
          <div className="flex flex-wrap gap-6 text-sm">
            <label className="flex items-center gap-2"><input type="checkbox" checked={f.pinned} onChange={(e) => setF({ ...f, pinned: e.target.checked })} /> Pin to top</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={f.shared} onChange={(e) => setF({ ...f, shared: e.target.checked })} /> Share with my company</label>
          </div>
        </fieldset>
        {note && <p className="text-xs text-slate-500">By {note.author.name} · updated {dateFmt(note.updatedAt)}</p>}
        <div className="flex justify-between gap-2">
          <div>{note?.canEdit && <Button type="button" variant="danger" loading={del.isPending} onClick={() => confirm('Delete this note?') && del.mutate()}><Trash2 className="h-4 w-4" /> Delete</Button>}</div>
          <div className="flex gap-2"><Button type="button" variant="secondary" onClick={onClose}>{readOnly ? 'Close' : 'Cancel'}</Button>{!readOnly && <Button type="submit" loading={save.isPending}>Save</Button>}</div>
        </div>
      </form>
    </Modal>
  );
}

export function NotesPage() {
  const { can, companyId } = useAuth();
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [scope, setScope] = useState<'all' | 'mine' | 'shared'>('all');
  const [modal, setModal] = useState<{ note?: Note } | null>(null);
  const qs = new URLSearchParams({ ...(search ? { q: search } : {}), ...(scope !== 'all' ? { scope } : {}) }).toString();
  const q = useQuery({ queryKey: ['notes', companyId, qs], queryFn: () => api.get<Note[]>(`/notes?${qs}`) });
  const pin = useMutation({ mutationFn: (n: Note) => api.patch(`/notes/${n.id}`, { pinned: !n.pinned }), onSuccess: () => qc.invalidateQueries({ queryKey: ['notes'] }) });
  return (
    <>
      <PageHeader title="Notes" subtitle="Private notes for yourself, or share them with your team" actions={can('note:create') && <Button onClick={() => setModal({})}><Plus className="h-4 w-4" /> New note</Button>} />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="relative max-w-sm flex-1"><Search className="absolute top-2.5 left-3 h-4 w-4 text-slate-400" /><Input aria-label="Search notes" className="pl-9" placeholder="Search title, text or tag…" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
        <div className="flex gap-1" role="tablist" aria-label="Scope">
          {(['all', 'mine', 'shared'] as const).map((s) => <Button key={s} role="tab" aria-selected={scope === s} variant={scope === s ? 'primary' : 'secondary'} onClick={() => setScope(s)}>{s === 'all' ? 'All' : s === 'mine' ? 'Mine' : 'Shared'}</Button>)}
        </div>
      </div>
      <ErrorBox error={pin.error} />
      {q.isLoading ? <Spinner /> : q.error ? <ErrorBox error={q.error} /> : q.data && q.data.length === 0 ? (
        <EmptyState title={search ? 'No matching notes' : 'No notes yet'} hint="Jot down call summaries, pricing thoughts or meeting minutes." action={can('note:create') && !search ? <Button onClick={() => setModal({})}><Plus className="h-4 w-4" /> New note</Button> : undefined} />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {q.data?.map((n) => (
            <article key={n.id} className={`group relative flex flex-col rounded-xl border p-4 shadow-sm ${COLORS[n.color] ?? COLORS.white}`}>
              <button className="text-left" onClick={() => setModal({ note: n })} aria-label={`Open note ${n.title}`}>
                <h3 className="pr-8 font-semibold">{n.title}</h3>
                <p className="mt-1 line-clamp-6 text-sm whitespace-pre-wrap text-slate-700 dark:text-slate-300">{n.body}</p>
              </button>
              {n.canEdit && <button aria-label={n.pinned ? `Unpin ${n.title}` : `Pin ${n.title}`} onClick={() => pin.mutate(n)} className="absolute top-3 right-3 text-slate-500 hover:text-slate-900">{n.pinned ? <PinOff className="h-4 w-4" /> : <Pin className="h-4 w-4" />}</button>}
              <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                {n.pinned && <Badge tone="amber">Pinned</Badge>}
                {n.shared && <Badge tone="blue"><Users className="mr-1 h-3 w-3" />Shared</Badge>}
                {n.tags.map((t) => <Badge key={t}>#{t}</Badge>)}
                <span className="ml-auto">{n.author.name} · {dateFmt(n.updatedAt)}</span>
              </div>
            </article>
          ))}
        </div>
      )}
      {modal && <NoteModal note={modal.note} onClose={() => setModal(null)} />}
    </>
  );
}

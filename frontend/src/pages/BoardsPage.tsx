import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Lightbulb, Plus, Settings2, ThumbsUp, Trash2 } from 'lucide-react';
import { DragEvent, FormEvent, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Badge, Button, Card, EmptyState, ErrorBox, Field, Input, Modal, PageHeader, Spinner, Textarea } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { dateFmt } from '../lib/utils';
import { COLORS, ColorPicker } from './NotesPage';

interface BoardRow { id: string; name: string; description: string | null; cardCount: number; canEdit: boolean; createdAt: string }
interface CardItem { id: string; title: string; description: string | null; color: string; position: number; voteCount: number; votedByMe: boolean; createdByName: string | null; canEdit: boolean; createdAt: string; columnId: string }
interface Column { id: string; name: string; position: number; cards: CardItem[] }
interface BoardFull { board: { id: string; name: string; description: string | null; canEdit: boolean }; columns: Column[] }

export function BoardsPage() {
  const { can, companyId } = useAuth();
  const nav = useNavigate();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('Ideas');
  const [description, setDescription] = useState('');
  const q = useQuery({ queryKey: ['boards', companyId], queryFn: () => api.get<BoardRow[]>('/boards') });
  const create = useMutation({
    mutationFn: () => api.post<BoardFull>('/boards', { name: name.trim(), ...(description.trim() ? { description: description.trim() } : {}) }),
    onSuccess: (b) => { qc.invalidateQueries({ queryKey: ['boards'] }); nav(`/boards/${b.board.id}`); },
  });
  const submit = (e: FormEvent) => { e.preventDefault(); if (name.trim()) create.mutate(); };
  return (
    <>
      <PageHeader title="Idea boards" subtitle="Empty boards for your team's ideas: drop a card, vote, and move it along" actions={can('board:create') && <Button onClick={() => setOpen(true)}><Plus className="h-4 w-4" /> New board</Button>} />
      {q.isLoading ? <Spinner /> : q.error ? <ErrorBox error={q.error} /> : q.data && q.data.length === 0 ? (
        <EmptyState title="No boards yet" hint="Start an empty ideas board. It comes with Ideas, Exploring, In progress and Done columns that you can rename." action={can('board:create') && <Button onClick={() => setOpen(true)}><Lightbulb className="h-4 w-4" /> Create ideas board</Button>} />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {q.data?.map((b) => (
            <Link key={b.id} to={`/boards/${b.id}`} className="block rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-blue-300 hover:shadow dark:border-slate-800 dark:bg-slate-900">
              <h2 className="flex items-center gap-2 font-semibold"><Lightbulb className="h-4 w-4 text-amber-500" />{b.name}</h2>
              {b.description && <p className="mt-1 line-clamp-2 text-sm text-slate-500">{b.description}</p>}
              <p className="mt-3 text-xs text-slate-500">{b.cardCount === 0 ? 'Empty board' : `${b.cardCount} card${b.cardCount > 1 ? 's' : ''}`} · created {dateFmt(b.createdAt)}</p>
            </Link>
          ))}
        </div>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title="New board">
        <form className="space-y-4" onSubmit={submit}>
          <ErrorBox error={create.error} />
          <Field label="Board name *"><Input value={name} onChange={(e) => setName(e.target.value)} autoFocus /></Field>
          <Field label="What is it for?"><Textarea value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
          <p className="text-sm text-slate-500">The board starts empty with the columns <em>Ideas, Exploring, In progress, Done</em>. You can change them later.</p>
          <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button type="submit" loading={create.isPending}>Create board</Button></div>
        </form>
      </Modal>
    </>
  );
}

function CardModal({ boardId, card, onClose }: { boardId: string; card: CardItem; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ title: card.title, description: card.description ?? '', color: card.color });
  const done = () => { qc.invalidateQueries({ queryKey: ['board', boardId] }); onClose(); };
  const save = useMutation({ mutationFn: () => api.patch(`/boards/${boardId}/cards/${card.id}`, { title: f.title.trim(), description: f.description, color: f.color }), onSuccess: done });
  const del = useMutation({ mutationFn: () => api.delete(`/boards/${boardId}/cards/${card.id}`), onSuccess: done });
  return (
    <Modal open onClose={onClose} title={card.canEdit ? 'Edit card' : 'Card'}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (f.title.trim()) save.mutate(); }}>
        <ErrorBox error={save.error ?? del.error} />
        <fieldset disabled={!card.canEdit} className="space-y-4">
          <Field label="Idea"><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
          <Field label="Details"><Textarea rows={5} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
          <ColorPicker value={f.color} onChange={(color) => setF({ ...f, color })} colors={['white', 'yellow', 'blue', 'green', 'pink', 'purple']} />
        </fieldset>
        <p className="text-xs text-slate-500">Added by {card.createdByName ?? 'someone'} on {dateFmt(card.createdAt)}</p>
        <div className="flex justify-between gap-2">
          <div>{card.canEdit && <Button type="button" variant="danger" loading={del.isPending} onClick={() => confirm('Delete this card?') && del.mutate()}><Trash2 className="h-4 w-4" /></Button>}</div>
          <div className="flex gap-2"><Button type="button" variant="secondary" onClick={onClose}>Close</Button>{card.canEdit && <Button type="submit" loading={save.isPending}>Save</Button>}</div>
        </div>
      </form>
    </Modal>
  );
}

export function BoardPage() {
  const { id = '' } = useParams();
  const { can, companyId } = useAuth();
  const nav = useNavigate();
  const qc = useQueryClient();
  const key = ['board', id];
  const [openCard, setOpenCard] = useState<CardItem | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [dragOver, setDragOver] = useState<string | null>(null);
  const [manage, setManage] = useState(false);
  const [newColumn, setNewColumn] = useState('');
  const q = useQuery({ queryKey: [...key, companyId], queryFn: () => api.get<BoardFull>(`/boards/${id}`) });
  const refresh = () => qc.invalidateQueries({ queryKey: key });
  const addCard = useMutation({ mutationFn: (columnId: string) => api.post(`/boards/${id}/cards`, { columnId, title: draft.trim() }), onSuccess: () => { setDraft(''); refresh(); } });
  const move = useMutation({ mutationFn: (v: { cardId: string; columnId: string; position?: number }) => api.post(`/boards/${id}/cards/${v.cardId}/move`, { columnId: v.columnId, ...(v.position !== undefined ? { position: v.position } : {}) }), onSuccess: refresh });
  const vote = useMutation({ mutationFn: (cardId: string) => api.post(`/boards/${id}/cards/${cardId}/vote`), onSuccess: refresh });
  const addColumn = useMutation({ mutationFn: () => api.post(`/boards/${id}/columns`, { name: newColumn.trim() }), onSuccess: () => { setNewColumn(''); refresh(); } });
  const renameColumn = useMutation({ mutationFn: (v: { columnId: string; name: string }) => api.patch(`/boards/${id}/columns/${v.columnId}`, { name: v.name }), onSuccess: refresh });
  const delColumn = useMutation({ mutationFn: (columnId: string) => api.delete(`/boards/${id}/columns/${columnId}`), onSuccess: refresh });
  const delBoard = useMutation({ mutationFn: () => api.delete(`/boards/${id}`), onSuccess: () => { qc.invalidateQueries({ queryKey: ['boards'] }); nav('/boards'); } });

  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorBox error={q.error} />;
  const { board, columns } = q.data;
  const total = columns.reduce((n, c) => n + c.cards.length, 0);

  const drop = (e: DragEvent, columnId: string, position?: number) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOver(null);
    const cardId = e.dataTransfer.getData('text/card');
    if (cardId && can('board:update')) move.mutate({ cardId, columnId, position });
  };

  return (
    <>
      <Link to="/boards" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800"><ArrowLeft className="h-4 w-4" /> Idea boards</Link>
      <PageHeader title={board.name} subtitle={board.description ?? (total === 0 ? 'An empty board: add the first idea' : `${total} cards`)} actions={can('board:update') && <Button variant="secondary" onClick={() => setManage(true)}><Settings2 className="h-4 w-4" /> Columns</Button>} />
      <ErrorBox error={addCard.error ?? move.error ?? vote.error ?? delColumn.error ?? renameColumn.error} />
      <div className="flex items-start gap-4 overflow-x-auto pb-4">
        {columns.map((col) => (
          <section key={col.id} aria-label={`${col.name} column`} onDragOver={(e) => { e.preventDefault(); setDragOver(col.id); }} onDragLeave={() => setDragOver(null)} onDrop={(e) => drop(e, col.id)}
            className={`w-72 shrink-0 rounded-xl border p-3 transition ${dragOver === col.id ? 'border-blue-400 bg-blue-50 dark:bg-blue-950/40' : 'border-slate-200 bg-slate-100/70 dark:border-slate-800 dark:bg-slate-900/60'}`}>
            <h3 className="mb-3 flex items-center justify-between text-sm font-semibold">{col.name}<Badge>{col.cards.length}</Badge></h3>
            <div className="space-y-2">
              {col.cards.map((c, index) => (
                <div key={c.id} draggable={can('board:update')} onDragStart={(e) => e.dataTransfer.setData('text/card', c.id)} onDragOver={(e) => e.preventDefault()} onDrop={(e) => drop(e, col.id, index)}
                  className={`cursor-grab rounded-lg border p-3 shadow-sm ${COLORS[c.color] ?? COLORS.white}`}>
                  <button className="block w-full text-left" onClick={() => setOpenCard(c)} aria-label={`Open card ${c.title}`}>
                    <p className="text-sm font-medium">{c.title}</p>
                    {c.description && <p className="mt-1 line-clamp-3 text-xs text-slate-600 dark:text-slate-300">{c.description}</p>}
                  </button>
                  <div className="mt-2 flex items-center justify-between text-xs text-slate-500">
                    <span>{c.createdByName}</span>
                    <button onClick={() => vote.mutate(c.id)} aria-pressed={c.votedByMe} aria-label={`${c.votedByMe ? 'Remove vote from' : 'Vote for'} ${c.title}`} className={`flex items-center gap-1 rounded-full px-2 py-0.5 ${c.votedByMe ? 'bg-blue-600 text-white' : 'bg-white/70 hover:bg-white dark:bg-slate-800'}`}><ThumbsUp className="h-3 w-3" /> {c.voteCount}</button>
                  </div>
                </div>
              ))}
            </div>
            {can('board:create') && (adding === col.id ? (
              <form className="mt-2 space-y-2" onSubmit={(e) => { e.preventDefault(); if (draft.trim()) addCard.mutate(col.id); }}>
                <Input autoFocus aria-label={`New card in ${col.name}`} placeholder="Describe the idea…" value={draft} onChange={(e) => setDraft(e.target.value)} />
                <div className="flex gap-2"><Button type="submit" loading={addCard.isPending}>Add</Button><Button type="button" variant="ghost" onClick={() => { setAdding(null); setDraft(''); }}>Cancel</Button></div>
              </form>
            ) : (
              <button onClick={() => { setAdding(col.id); setDraft(''); }} className="mt-2 flex w-full items-center gap-1 rounded-lg px-2 py-1.5 text-sm text-slate-500 hover:bg-white/70 dark:hover:bg-slate-800"><Plus className="h-4 w-4" /> Add a card</button>
            ))}
          </section>
        ))}
      </div>
      {total === 0 && <p className="text-center text-sm text-slate-500"><Lightbulb className="mr-1 inline h-4 w-4 text-amber-500" />This board is empty. Click “Add a card” in any column to share the first idea.</p>}
      {openCard && <CardModal boardId={id} card={openCard} onClose={() => setOpenCard(null)} />}

      <Modal open={manage} onClose={() => setManage(false)} title="Board columns">
        <div className="space-y-3">
          {columns.map((col, i) => (
            <div key={col.id} className="flex items-center gap-2">
              <Input aria-label={`Column ${i + 1} name`} defaultValue={col.name} onBlur={(e) => e.target.value.trim() && e.target.value !== col.name && renameColumn.mutate({ columnId: col.id, name: e.target.value })} />
              <Button variant="ghost" aria-label={`Delete column ${col.name}`} onClick={() => confirm(`Delete column "${col.name}"?`) && delColumn.mutate(col.id)}><Trash2 className="h-4 w-4" /></Button>
            </div>
          ))}
          <form className="flex gap-2 border-t border-slate-100 pt-3 dark:border-slate-800" onSubmit={(e) => { e.preventDefault(); if (newColumn.trim()) addColumn.mutate(); }}>
            <Input aria-label="New column name" placeholder="New column" value={newColumn} onChange={(e) => setNewColumn(e.target.value)} /><Button type="submit" variant="secondary" loading={addColumn.isPending}>Add</Button>
          </form>
          <ErrorBox error={addColumn.error} />
          {board.canEdit && <Card className="mt-4"><Button variant="danger" loading={delBoard.isPending} onClick={() => confirm('Delete this board and all its cards?') && delBoard.mutate()}><Trash2 className="h-4 w-4" /> Delete board</Button><ErrorBox error={delBoard.error} /></Card>}
        </div>
      </Modal>
    </>
  );
}

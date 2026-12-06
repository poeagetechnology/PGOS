import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, Check, Copy, KeyRound, Link2, PauseCircle, PlayCircle, Plug, RefreshCw, Send, Trash2 } from 'lucide-react';
import { ReactNode, useState } from 'react';
import { Badge, Button, Card, EmptyState, ErrorBox, Field, Input, Modal, PageHeader, Pagination, Spinner, Table, Td, Th } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Paged, dateTimeFmt } from '../lib/utils';

type Provider = 'JUSTDIAL' | 'INDIAMART' | 'WEBHOOK';
interface Integration { id: string; provider: Provider; name: string; tokenHint: string; enabled: boolean; lastEventAt: string | null; createdAt: string; last7Days: { created: number; duplicates: number; failed: number } }
interface Secret { integration: Integration; token: string; webhook: { path: string; url: string | null } }
interface EventRow { id: string; status: 'CREATED' | 'DUPLICATE' | 'IGNORED' | 'FAILED'; externalId: string | null; leadId: string | null; error: string | null; payload: Record<string, unknown>; createdAt: string }

const PROVIDERS: Record<Provider, { label: string; blurb: string; steps: ReactNode[] }> = {
  JUSTDIAL: {
    label: 'JustDial',
    blurb: 'Receive JustDial enquiries as leads the moment they arrive.',
    steps: [
      <>Copy the <strong>Webhook URL</strong> above.</>,
      <>Send that URL to your JustDial account manager (or JustDial support) and ask them to enable <strong>lead push</strong> to it. JustDial sets this up on their side; availability depends on your JustDial plan.</>,
      <>Every new JustDial lead is pushed to the URL (GET or POST); the CRM replies <code>RECEIVED</code>, scores the lead, assigns it and notifies your team.</>,
      <>Use <strong>Send test lead</strong> to check the connection end to end.</>,
    ],
  },
  INDIAMART: {
    label: 'IndiaMART',
    blurb: 'Pull IndiaMART buy-lead enquiries into the CRM.',
    steps: [
      <>Copy the <strong>Webhook URL</strong> above.</>,
      <>If your IndiaMART Lead Manager offers a lead push / webhook setting, paste the URL there. If it does not, relay leads with Zapier or Make using the <em>Custom webhook</em> connection instead.</>,
      <>The IndiaMART field names (<code>SENDER_NAME</code>, <code>SENDER_MOBILE</code>, <code>QUERY_PRODUCT_NAME</code>…) are understood automatically.</>,
    ],
  },
  WEBHOOK: {
    label: 'Custom webhook',
    blurb: 'Website forms, Zapier, Make, Google Forms, Meta lead ads relays, or your own code.',
    steps: [
      <>Copy the <strong>Webhook URL</strong> above.</>,
      <>Send a <code>POST</code> with JSON (or form fields) such as <code>{'{"name":"Asha","phone":"98430 12345","email":"asha@example.com","city":"Erode","message":"Need a quote"}'}</code>. Arrays of leads are accepted.</>,
      <>At least a phone number or an email is required. A repeat of the same <code>id</code> is ignored, and the same phone or email is merged into the existing lead.</>,
    ],
  },
};

function CopyField({ label, value }: { label: string; value: string }) {
  const [done, setDone] = useState(false);
  return (
    <div>
      <p className="mb-1 text-xs font-semibold tracking-wide text-slate-500 uppercase">{label}</p>
      <div className="flex gap-2">
        <input readOnly aria-label={label} value={value} onFocus={(e) => e.target.select()} className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800" />
        <Button variant="secondary" aria-label={`Copy ${label}`} onClick={async () => { await navigator.clipboard.writeText(value); setDone(true); setTimeout(() => setDone(false), 1500); }}>{done ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}</Button>
      </div>
    </div>
  );
}

function SecretModal({ secret, onClose }: { secret: Secret; onClose: () => void }) {
  const p = PROVIDERS[secret.integration.provider];
  const url = secret.webhook.url ?? `${window.location.origin}${secret.webhook.path}`;
  const local = /localhost|127\.0\.0\.1/.test(url);
  return (
    <Modal open onClose={onClose} title={`${p.label} connected`} wide>
      <div className="space-y-4">
        <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Copy these now. For security the key is shown <strong>only once</strong>; if you lose it, regenerate a new one.</div>
        <CopyField label="Webhook URL" value={url} />
        <CopyField label="Secret key" value={secret.token} />
        {local && <p className="text-sm text-amber-700">This URL points to your local computer, so an outside platform cannot reach it yet. Once the CRM is deployed on a public HTTPS address (set <code>PUBLIC_API_URL</code> on the server), use the deployed URL.</p>}
        <div>
          <p className="mb-1 text-sm font-semibold">How to finish setup</p>
          <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-600 dark:text-slate-300">{p.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
        </div>
        <div className="flex justify-end"><Button onClick={onClose}>I have copied it</Button></div>
      </div>
    </Modal>
  );
}

function EventsModal({ integration, onClose }: { integration: Integration; onClose: () => void }) {
  const [page, setPage] = useState(1);
  const q = useQuery({ queryKey: ['integration-events', integration.id, page], queryFn: () => api.get<Paged<EventRow>>(`/integrations/${integration.id}/events?page=${page}&pageSize=15`) });
  const tone = { CREATED: 'green', DUPLICATE: 'blue', IGNORED: 'slate', FAILED: 'red' } as const;
  return (
    <Modal open onClose={onClose} title={`Activity: ${integration.name}`} wide>
      {q.isLoading ? <Spinner /> : q.error ? <ErrorBox error={q.error} /> : q.data && q.data.items.length === 0 ? <EmptyState title="Nothing received yet" hint="Use “Send test lead” or wait for the platform to push a lead." /> : q.data && (
        <>
          <Table>
            <thead><tr><Th>When</Th><Th>Result</Th><Th>Lead / details</Th></tr></thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {q.data.items.map((e) => (
                <tr key={e.id}>
                  <Td>{dateTimeFmt(e.createdAt)}</Td>
                  <Td><Badge tone={tone[e.status]}>{e.status === 'DUPLICATE' ? 'MERGED' : e.status}</Badge></Td>
                  <Td>{e.status === 'FAILED' ? <span className="text-red-600">{e.error}</span> : <span>{(e.payload.name as string) ?? (e.payload.SENDER_NAME as string) ?? (e.payload.full_name as string) ?? '—'}{e.externalId && <span className="text-xs text-slate-400"> · ref {e.externalId}</span>}</span>}
                    {e.status === 'IGNORED' && <span className="text-xs text-slate-500"> already received</span>}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <Pagination page={q.data.page} pageSize={q.data.pageSize} total={q.data.total} onPage={setPage} />
        </>
      )}
    </Modal>
  );
}

export function IntegrationsPage() {
  const { can, companyId } = useAuth();
  const qc = useQueryClient();
  const [connect, setConnect] = useState<Provider | null>(null);
  const [name, setName] = useState('');
  const [secret, setSecret] = useState<Secret | null>(null);
  const [events, setEvents] = useState<Integration | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const q = useQuery({ queryKey: ['integrations', companyId], queryFn: () => api.get<Integration[]>('/integrations') });
  const refresh = () => qc.invalidateQueries({ queryKey: ['integrations'] });
  const create = useMutation({
    mutationFn: () => api.post<Secret>('/integrations', { provider: connect, name: name.trim() }),
    onSuccess: (s) => { setConnect(null); setSecret(s); refresh(); },
  });
  const toggle = useMutation({ mutationFn: (i: Integration) => api.patch(`/integrations/${i.id}`, { enabled: !i.enabled }), onSuccess: refresh });
  const rotate = useMutation({ mutationFn: (i: Integration) => api.post<Secret>(`/integrations/${i.id}/rotate`), onSuccess: (s) => { setSecret(s); refresh(); } });
  const del = useMutation({ mutationFn: (i: Integration) => api.delete(`/integrations/${i.id}`), onSuccess: refresh });
  const test = useMutation({
    mutationFn: (i: Integration) => api.post<{ created: number; duplicates: number; failed: number; errors: string[] }>(`/integrations/${i.id}/test`),
    onSuccess: (r) => { setNotice(r.created ? 'Test lead created. Look for “[TEST]” in Leads; you can delete it afterwards.' : r.failed ? `Test failed: ${r.errors[0]}` : 'Test received (merged into an existing lead).'); qc.invalidateQueries({ queryKey: ['leads'] }); refresh(); },
  });

  const canManage = can('integration:create');
  return (
    <>
      <PageHeader title="Integrations" subtitle="Plug in lead platforms: paste one URL, and new leads arrive in the CRM with notifications for your team" />
      <ErrorBox error={toggle.error ?? rotate.error ?? del.error ?? test.error} />
      {notice && <div role="status" className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</div>}

      {canManage && (
        <section aria-label="Available integrations" className="mb-8">
          <h2 className="mb-3 text-sm font-semibold tracking-wide text-slate-500 uppercase">Connect a platform</h2>
          <div className="grid gap-4 md:grid-cols-3">
            {(Object.keys(PROVIDERS) as Provider[]).map((k) => (
              <Card key={k}>
                <h3 className="flex items-center gap-2 font-semibold"><Plug className="h-4 w-4 text-blue-600" />{PROVIDERS[k].label}</h3>
                <p className="mt-1 min-h-10 text-sm text-slate-500">{PROVIDERS[k].blurb}</p>
                <Button className="mt-3" onClick={() => { setConnect(k); setName(PROVIDERS[k].label); }}><Link2 className="h-4 w-4" /> Connect</Button>
              </Card>
            ))}
          </div>
        </section>
      )}

      <section aria-label="Connected integrations">
        <h2 className="mb-3 text-sm font-semibold tracking-wide text-slate-500 uppercase">Connected</h2>
        {q.isLoading ? <Spinner /> : q.error ? <ErrorBox error={q.error} /> : q.data && q.data.length === 0 ? <EmptyState title="Nothing connected yet" hint={canManage ? 'Choose a platform above to get your webhook URL.' : 'Ask an administrator to connect a lead platform.'} /> : (
          <div className="space-y-3">
            {q.data?.map((i) => (
              <Card key={i.id}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="flex items-center gap-2 font-semibold">{i.name}<Badge tone="blue">{PROVIDERS[i.provider].label}</Badge><Badge tone={i.enabled ? 'green' : 'amber'}>{i.enabled ? 'Active' : 'Paused'}</Badge></p>
                    <p className="mt-1 text-sm text-slate-500">Key ending <code>…{i.tokenHint}</code> · last lead {i.lastEventAt ? dateTimeFmt(i.lastEventAt) : 'never'}</p>
                    <p className="mt-1 text-sm">Last 7 days: <strong>{i.last7Days.created}</strong> new, {i.last7Days.duplicates} merged, <span className={i.last7Days.failed ? 'font-semibold text-red-600' : ''}>{i.last7Days.failed} failed</span></p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="secondary" onClick={() => setEvents(i)}><Activity className="h-4 w-4" /> Activity</Button>
                    {can('integration:update') && <>
                      <Button variant="secondary" loading={test.isPending && test.variables?.id === i.id} disabled={!i.enabled} onClick={() => { setNotice(null); test.mutate(i); }}><Send className="h-4 w-4" /> Send test lead</Button>
                      <Button variant="secondary" onClick={() => toggle.mutate(i)}>{i.enabled ? <><PauseCircle className="h-4 w-4" /> Pause</> : <><PlayCircle className="h-4 w-4" /> Resume</>}</Button>
                      <Button variant="secondary" onClick={() => confirm('Generate a new key? The current URL stops working immediately, so update it on the platform.') && rotate.mutate(i)}><RefreshCw className="h-4 w-4" /> New key</Button>
                    </>}
                    {can('integration:delete') && <Button variant="ghost" aria-label={`Disconnect ${i.name}`} onClick={() => confirm(`Disconnect ${i.name}? Its URL will stop working.`) && del.mutate(i)}><Trash2 className="h-4 w-4" /></Button>}
                  </div>
                </div>
              </Card>
            ))}
          </div>
        )}
      </section>

      <Modal open={!!connect} onClose={() => setConnect(null)} title={connect ? `Connect ${PROVIDERS[connect].label}` : ''}>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (name.trim().length >= 2) create.mutate(); }}>
          <ErrorBox error={create.error} />
          <Field label="Connection name" hint="Shown in lists and notifications, e.g. “JustDial Erode”."><Input value={name} onChange={(e) => setName(e.target.value)} autoFocus /></Field>
          <p className="flex items-start gap-2 text-sm text-slate-500"><KeyRound className="mt-0.5 h-4 w-4 shrink-0" /> We generate a unique secret URL for this connection. Leads sent to it are saved in this company only.</p>
          <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={() => setConnect(null)}>Cancel</Button><Button type="submit" loading={create.isPending}>Create connection</Button></div>
        </form>
      </Modal>
      {secret && <SecretModal secret={secret} onClose={() => setSecret(null)} />}
      {events && <EventsModal integration={events} onClose={() => setEvents(null)} />}
    </>
  );
}

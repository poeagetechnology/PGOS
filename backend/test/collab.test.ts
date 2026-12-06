import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RemindersService } from '../src/reminders/reminders.service';
import { ADMIN, Harness, PASSWORD, createHarness } from './helpers';

let h: Harness;
let C: string;
let D: string;
let admin: string;
let mgr: string;
let exec: string;
let emp: string;
let fin: string;
let execB: string;
let ids: Record<string, string> = {};

const mk = async (key: string, roleKey: string, companyId: string) => {
  const res = await h.as(admin).post('/admin/users').send({ name: key, email: `${key}@collab.example`, password: PASSWORD, roleKey, companyId });
  expect(res.status).toBe(201);
  ids[key] = res.body.id;
  return (await h.login(`${key}@collab.example`)).token;
};
const inbox = async (token: string, company = C) => (await h.as(token, company).get('/notifications?pageSize=100')).body.items as { id: string; type: string; title: string; readAt: string | null }[];
const types = async (token: string, company = C) => (await inbox(token, company)).map((n) => n.type);

beforeAll(async () => {
  h = await createHarness();
  admin = (await h.login(ADMIN.email, ADMIN.password)).token;
  C = (await h.as(admin).post('/companies').send({ name: 'Collab Co', slug: 'collab-co' })).body.id;
  D = (await h.as(admin).post('/companies').send({ name: 'Other Collab', slug: 'other-collab' })).body.id;
  mgr = await mk('mgr', 'sales_manager', C);
  exec = await mk('exec', 'sales_executive', C);
  emp = await mk('emp', 'employee', C);
  fin = await mk('fin', 'finance_manager', C);
  await mk('cadmin', 'company_admin', C);
  execB = await mk('execb', 'sales_executive', D);
});
afterAll(() => h.close());

describe('notifications', () => {
  it('tells the right roles about an inbound lead and nobody else', async () => {
    const key = (await h.as(admin, C).get('/company')).body.enquiryKey;
    await h.http().post(`/api/public/enquiries/${key}`).send({ name: 'Notify Me', phone: '9111100001', consent: true, source: 'facebook' }).expect(201);
    expect(await types(exec)).toContain('lead_assigned'); // the auto-assigned executive
    expect(await types(mgr)).toContain('lead_new'); // managers with view-all see every new lead
    expect(await types(emp)).toEqual([]);
    expect(await types(fin)).toEqual([]);
    expect(await types(execB, D)).toEqual([]); // other company untouched
  });

  it('keeps inboxes private and supports read / read-all', async () => {
    const mine = await inbox(exec);
    expect((await h.as(exec, C).get('/notifications/unread-count')).body.count).toBe(mine.length);
    const mgrItem = (await inbox(mgr))[0];
    expect((await h.as(exec, C).post(`/notifications/${mgrItem.id}/read`)).body.updated).toBe(0); // not theirs
    expect((await h.as(exec, C).post(`/notifications/${mine[0].id}/read`)).body.updated).toBe(1);
    expect((await h.as(exec, C).get('/notifications/unread-count')).body.count).toBe(mine.length - 1);
    expect((await h.as(exec, C).get('/notifications?unread=true')).body.items.every((n: { readAt: string | null }) => n.readAt === null)).toBe(true);
    await h.as(exec, C).post('/notifications/read-all').expect(200);
    expect((await h.as(exec, C).get('/notifications/unread-count')).body.count).toBe(0);
    expect((await h.as(execB, C).get('/notifications')).status).toBe(403); // not a member of C
  });

  it('notifies the approver when a quotation needs approval and the author on the outcome', async () => {
    const cust = (await h.as(mgr, C).post('/customers').send({ name: 'Approval Customer' })).body.id;
    const q = await h.as(exec, C).post('/quotations').send({ customerId: cust, items: [{ description: 'Work', quantity: '1', unitPrice: '100' }] });
    await h.as(exec, C).post(`/quotations/${q.body.id}/submit`).expect(200);
    expect(await types(mgr)).toContain('approval_needed');
    expect(await types(exec)).not.toContain('approval_needed'); // the submitter is not asked to approve their own
    await h.as(mgr, C).post(`/quotations/${q.body.id}/approve`).expect(200);
    expect(await types(exec)).toContain('approval_result');
  });

  it('notifies finance about payments and low stock', async () => {
    const cust = (await h.as(mgr, C).post('/customers').send({ name: 'Pay Customer' })).body.id;
    const p = await h.as(fin, C).post('/products').send({ sku: 'N-1', name: 'Scarce item', price: '10', openingStock: '2', reorderLevel: '2' });
    const inv = await h.as(fin, C).post('/invoices').send({ customerId: cust, dueDate: new Date(Date.now() + 86_400_000).toISOString(), items: [{ productId: p.body.id, description: 'x', quantity: '1', unitPrice: '10' }] });
    await h.as(fin, C).post(`/invoices/${inv.body.id}/issue`).expect(200);
    expect(await types(fin)).toContain('low_stock');
    await h.as(mgr, C).post(`/invoices/${inv.body.id}/payments`).send({ amount: '4' }).expect(403); // sales manager cannot record payments
    await h.as(await h.login('cadmin@collab.example').then((r) => r.token), C).post(`/invoices/${inv.body.id}/payments`).send({ amount: '4' }).expect(201);
    expect(await types(fin)).toContain('payment_received');
  });

  it('announces won deals to managers', async () => {
    const board = await h.as(mgr, C).get('/deals/board');
    const won = board.body.stages.find((s: { kind: string }) => s.kind === 'WON').id;
    const deal = await h.as(exec, C).post('/deals').send({ title: 'Big one', value: '5000' });
    await h.as(exec, C).patch(`/deals/${deal.body.id}/stage`).send({ stageId: won }).expect(200);
    const t = (await inbox(mgr)).find((n) => n.type === 'deal_won');
    expect(t?.title).toContain('Big one');
  });
});

describe('lead platform integrations', () => {
  let jd: { id: string; token: string };
  const hook = (token: string) => `/api/hooks/${token}`;
  const leadWhere = (extra: object) => h.prisma.lead.findFirst({ where: { companyId: C, ...extra } });

  it('lets only admins connect a platform, and never returns the secret again', async () => {
    expect((await h.as(exec, C).post('/integrations').send({ provider: 'JUSTDIAL', name: 'JD' })).status).toBe(403);
    expect((await h.as(mgr, C).post('/integrations').send({ provider: 'JUSTDIAL', name: 'JD' })).status).toBe(403);
    expect((await h.as(emp, C).get('/integrations')).status).toBe(403);
    expect((await h.as(mgr, C).get('/integrations')).status).toBe(200); // managers can watch it
    const ca = (await h.login('cadmin@collab.example')).token;
    const res = await h.as(ca, C).post('/integrations').send({ provider: 'JUSTDIAL', name: 'JustDial Erode' });
    expect(res.status).toBe(201);
    expect(res.body.token).toMatch(/^[A-Za-z0-9_-]{30,}$/);
    expect(res.body.webhook.path).toBe(`/api/hooks/${res.body.token}`);
    jd = { id: res.body.integration.id, token: res.body.token };
    const list = await h.as(ca, C).get('/integrations');
    expect(JSON.stringify(list.body)).not.toContain(jd.token);
    expect(JSON.stringify(list.body)).not.toContain('tokenHash');
    expect(list.body[0].tokenHint).toBe(jd.token.slice(-4));
  });

  it('receives a JustDial lead (form post) and acknowledges with RECEIVED', async () => {
    const res = await h.http().post(hook(jd.token)).type('form').send({
      leadid: 'JD-1001', prefix: 'Mr.', name: 'Ramesh Kumar', mobile: '+91 98430 11111', email: 'ramesh@example.com', city: 'Erode',
      area: 'Brough Road', category: 'ERP Software', company: 'Ramesh Textiles', date: '2026-12-07', time: '10:30:00', dncmobile: '1',
    });
    expect(res.status).toBe(200);
    expect(res.text).toBe('RECEIVED');
    const lead = await leadWhere({ source: 'justdial' });
    expect(lead).toMatchObject({ name: 'Mr. Ramesh Kumar', city: 'Erode', businessName: 'Ramesh Textiles', industry: 'ERP Software', consentGiven: true });
    expect(lead?.phoneNorm).toBe('9843011111');
    expect(lead?.sourceDetail).toBe('leadid:JD-1001');
    expect(lead?.message).toContain('DND');
    expect(lead?.assignedToId).toBe(ids.exec);
    expect(await types(mgr)).toContain('lead_new');
  });

  it('also accepts GET query strings, which some platforms use', async () => {
    const res = await h.http().get(hook(jd.token)).query({ leadid: 'JD-1002', name: 'Query Lead', mobile: '9843022222', city: 'Salem' });
    expect(res.status).toBe(200);
    expect((await leadWhere({ phoneNorm: '9843022222' }))?.name).toBe('Query Lead');
  });

  it('ignores replays of the same platform lead id and merges repeat enquiries from the same phone', async () => {
    const before = await h.prisma.lead.count({ where: { companyId: C } });
    await h.http().post(hook(jd.token)).type('form').send({ leadid: 'JD-1001', name: 'Ramesh Kumar', mobile: '9843011111' }).expect(200);
    expect(await h.prisma.lead.count({ where: { companyId: C } })).toBe(before);
    await h.http().post(hook(jd.token)).type('form').send({ leadid: 'JD-1003', name: 'Ramesh again', mobile: '9843011111', category: 'CRM' }).expect(200);
    expect(await h.prisma.lead.count({ where: { companyId: C } })).toBe(before);
    const lead = await leadWhere({ phoneNorm: '9843011111' });
    expect(await h.prisma.activity.count({ where: { leadId: lead!.id } })).toBe(1);
    const events = await h.as((await h.login('cadmin@collab.example')).token, C).get(`/integrations/${jd.id}/events`);
    expect(events.body.items.map((e: { status: string }) => e.status)).toEqual(expect.arrayContaining(['CREATED', 'IGNORED', 'DUPLICATE']));
  });

  it('rejects unusable leads, logs the failure and alerts admins', async () => {
    const res = await h.http().post(hook(jd.token)).type('form').send({ leadid: 'JD-bad', name: 'No Contact' });
    expect(res.status).toBe(400);
    const ca = (await h.login('cadmin@collab.example')).token;
    const events = await h.as(ca, C).get(`/integrations/${jd.id}/events`);
    expect(events.body.items.find((e: { status: string }) => e.status === 'FAILED').error).toMatch(/phone number or email/);
    expect(await types(ca)).toContain('integration_failed');
  });

  it('maps IndiaMART wrapped payloads and generic arrays', async () => {
    const ca = (await h.login('cadmin@collab.example')).token;
    const im = (await h.as(ca, C).post('/integrations').send({ provider: 'INDIAMART', name: 'IndiaMART' })).body;
    const r1 = await h.http().post(hook(im.token)).send({ CODE: 200, STATUS: 'SUCCESS', RESPONSE: { UNIQUE_QUERY_ID: 'IM-1', SENDER_NAME: 'Anita Rao', SENDER_MOBILE: '9876500001', SENDER_COMPANY: 'Rao Exports', SENDER_CITY: 'Tiruppur', QUERY_PRODUCT_NAME: 'CRM software', QUERY_MESSAGE: 'Need pricing' } });
    expect(r1.status).toBe(200);
    expect(r1.body).toMatchObject({ status: 'received', created: 1 });
    expect(await leadWhere({ source: 'indiamart', businessName: 'Rao Exports' })).toBeTruthy();

    const wh = (await h.as(ca, C).post('/integrations').send({ provider: 'WEBHOOK', name: 'Zapier' })).body;
    const r2 = await h.http().post(hook(wh.token)).send([{ name: 'Zap One', phone: '9876500002' }, { full_name: 'Zap Two', email: 'zap2@example.com' }, { name: 'Nope' }]);
    expect(r2.status).toBe(200);
    expect(r2.body).toMatchObject({ created: 2, failed: 1 });
  });

  it('refuses unknown, paused and rotated secrets', async () => {
    expect((await h.http().post('/api/hooks/' + 'x'.repeat(30)).send({ name: 'a', phone: '9000000000' })).status).toBe(404);
    expect((await h.http().post('/api/hooks/short').send({})).status).toBe(404);
    const ca = (await h.login('cadmin@collab.example')).token;
    await h.as(ca, C).patch(`/integrations/${jd.id}`).send({ enabled: false }).expect(200);
    expect((await h.http().post(hook(jd.token)).type('form').send({ leadid: 'JD-9', name: 'Paused', mobile: '9843099999' })).status).toBe(403);
    await h.as(ca, C).patch(`/integrations/${jd.id}`).send({ enabled: true }).expect(200);
    const rotated = await h.as(ca, C).post(`/integrations/${jd.id}/rotate`);
    expect((await h.http().post(hook(jd.token)).type('form').send({ leadid: 'JD-10', name: 'Old key', mobile: '9843088888' })).status).toBe(404);
    expect((await h.http().post(hook(rotated.body.token)).type('form').send({ leadid: 'JD-10', name: 'New key', mobile: '9843088888' })).status).toBe(200);
  });

  it('sends a labelled test lead through the real pipeline', async () => {
    const ca = (await h.login('cadmin@collab.example')).token;
    const res = await h.as(ca, C).post(`/integrations/${jd.id}/test`);
    expect(res.status).toBe(200);
    expect(res.body.created).toBe(1);
    expect(await leadWhere({ source: 'justdial', name: { contains: '[TEST]' } })).toBeTruthy();
  });

  it('keeps connections isolated between companies', async () => {
    const adminD = await mk('admind', 'company_admin', D);
    expect((await h.as(adminD, D).get('/integrations')).body).toEqual([]);
    expect((await h.as(adminD, D).get(`/integrations/${jd.id}/events`)).status).toBe(404);
    expect((await h.as(adminD, D).delete(`/integrations/${jd.id}`)).status).toBe(404);
    // leads from C's webhook never land in D
    expect(await h.prisma.lead.count({ where: { companyId: D, source: 'justdial' } })).toBe(0);
  });
});

describe('calendar', () => {
  const at = (mins: number) => new Date(Date.now() + mins * 60_000).toISOString();
  const range = () => `from=${encodeURIComponent(at(-60 * 24))}&to=${encodeURIComponent(at(60 * 24 * 7))}`;
  let eventId: string;

  it('creates events, invites attendees and hides private events from everyone else', async () => {
    const res = await h.as(exec, C).post('/calendar/events').send({ title: 'Demo for client', kind: 'MEETING', startsAt: at(120), endsAt: at(180), attendeeIds: [ids.mgr], location: 'Office' });
    expect(res.status).toBe(201);
    eventId = res.body.id;
    expect(res.body.attendees.map((a: { id: string }) => a.id)).toEqual([ids.mgr]);
    expect(await types(mgr)).toContain('calendar_invite');
    expect((await h.as(mgr, C).get(`/calendar?${range()}`)).body.events.map((e: { id: string }) => e.id)).toContain(eventId);
    expect((await h.as(emp, C).get(`/calendar?${range()}`)).body.events.map((e: { id: string }) => e.id)).not.toContain(eventId);
  });

  it('shares company-wide events with everyone', async () => {
    const res = await h.as(mgr, C).post('/calendar/events').send({ title: 'Team stand-up', startsAt: at(300), endsAt: at(330), shared: true });
    expect((await h.as(emp, C).get(`/calendar?${range()}`)).body.events.map((e: { id: string }) => e.id)).toContain(res.body.id);
  });

  it('lets only the organiser (or a settings admin) change an event, and notifies on reschedule', async () => {
    expect((await h.as(mgr, C).patch(`/calendar/events/${eventId}`).send({ title: 'Hijacked' })).status).toBe(403);
    expect((await h.as(mgr, C).delete(`/calendar/events/${eventId}`)).status).toBe(403);
    expect((await h.as(emp, C).patch(`/calendar/events/${eventId}`).send({ title: 'x' })).status).toBe(404); // cannot even see it
    const moved = await h.as(exec, C).patch(`/calendar/events/${eventId}`).send({ startsAt: at(240), endsAt: at(300) });
    expect(moved.status).toBe(200);
    expect(await types(mgr)).toContain('calendar_update');
    // private events stay private even from admins; a settings admin can manage shared ones
    const ca = (await h.login('cadmin@collab.example')).token;
    expect((await h.as(ca, C).patch(`/calendar/events/${eventId}`).send({ location: 'Room 2' })).status).toBe(404);
    const shared = await h.as(mgr, C).post('/calendar/events').send({ title: 'Company all-hands', startsAt: at(500), endsAt: at(560), shared: true });
    expect((await h.as(ca, C).patch(`/calendar/events/${shared.body.id}`).send({ location: 'Hall' })).status).toBe(200);
    expect((await h.as(exec, C).patch(`/calendar/events/${shared.body.id}`).send({ location: 'Hacked' })).status).toBe(403);
  });

  it('validates times, attendees and range', async () => {
    expect((await h.as(exec, C).post('/calendar/events').send({ title: 'Backwards', startsAt: at(60), endsAt: at(30) })).status).toBe(400);
    expect((await h.as(exec, C).post('/calendar/events').send({ title: 'Outsider', startsAt: at(60), endsAt: at(90), attendeeIds: [ids.execb] })).status).toBe(400);
    expect((await h.as(exec, C).get(`/calendar?from=${encodeURIComponent(at(0))}&to=${encodeURIComponent(at(60 * 24 * 200))}`)).status).toBe(400);
    expect((await h.as(exec, C).get('/calendar')).status).toBe(400);
  });

  it('merges my CRM follow-ups and invoice due dates into the feed', async () => {
    const lead = await h.as(mgr, C).post('/leads').send({ name: 'Calendar Lead', email: 'cal@example.com', assignedToId: ids.exec });
    await h.as(exec, C).post('/activities').send({ type: 'CALL', subject: 'Call about calendar', leadId: lead.body.id, dueAt: at(90) }).expect(201);
    const feed = (await h.as(exec, C).get(`/calendar?${range()}`)).body;
    expect(feed.followUps.map((f: { subject: string }) => f.subject)).toContain('Call about calendar');
    expect((await h.as(emp, C).get(`/calendar?${range()}`)).body.invoicesDue).toEqual([]); // no invoice access, no invoice dates
    const finFeed = (await h.as(fin, C).get(`/calendar?${range()}`)).body;
    expect(finFeed.followUps).toEqual([]); // follow-ups are personal
    expect(finFeed.invoicesDue.length).toBeGreaterThan(0);
  });

  it('works for roles without CRM access and deletes cleanly', async () => {
    expect((await h.as(emp, C).post('/calendar/events').send({ title: 'My reminder', kind: 'REMINDER', startsAt: at(30), endsAt: at(45) })).status).toBe(201);
    expect((await h.as(emp, C).get('/leads')).status).toBe(403);
    await h.as(exec, C).delete(`/calendar/events/${eventId}`).expect(204);
    expect((await h.as(mgr, C).get(`/calendar?${range()}`)).body.events.map((e: { id: string }) => e.id)).not.toContain(eventId);
  });
});

describe('reminders', () => {
  it('fires each reminder once: events starting soon, due follow-ups and overdue invoices', async () => {
    const reminders = h.app.get(RemindersService);
    const soon = await h.as(emp, C).post('/calendar/events').send({ title: 'Starts in ten', startsAt: new Date(Date.now() + 10 * 60_000).toISOString(), endsAt: new Date(Date.now() + 40 * 60_000).toISOString() });
    expect(soon.status).toBe(201);
    const lead = await h.as(mgr, C).post('/leads').send({ name: 'Due Lead', email: 'due@example.com', assignedToId: ids.exec });
    await h.as(exec, C).post('/activities').send({ type: 'CALL', subject: 'Call due lead', leadId: lead.body.id, dueAt: new Date(Date.now() + 5 * 60_000).toISOString() }).expect(201);
    const cust = (await h.as(mgr, C).post('/customers').send({ name: 'Late Payer' })).body.id;
    const inv = await h.as(fin, C).post('/invoices').send({ customerId: cust, dueDate: new Date(Date.now() - 2 * 86_400_000).toISOString(), items: [{ description: 'Late', quantity: '1', unitPrice: '500' }] });
    await h.as(fin, C).post(`/invoices/${inv.body.id}/issue`).expect(200);

    const first = await reminders.runOnce();
    expect(first.events).toBeGreaterThanOrEqual(1);
    expect(first.followUps).toBeGreaterThanOrEqual(1);
    expect(first.overdueInvoices).toBeGreaterThanOrEqual(1);
    expect(await types(emp)).toContain('calendar_reminder');
    expect(await types(exec)).toContain('followup_due');
    expect(await types(fin)).toContain('invoice_overdue');

    const again = await reminders.runOnce();
    expect(again.events + again.followUps + again.overdueInvoices).toBe(0);
  });
});

describe('notes', () => {
  let privateNote: string;

  it('keeps notes private unless shared, and searches them', async () => {
    const mine = await h.as(exec, C).post('/notes').send({ title: 'Pricing ideas', body: 'Offer annual discount to hospitals', tags: ['Pricing', 'pricing', 'hospitals'], color: 'blue' });
    expect(mine.status).toBe(201);
    expect(mine.body.tags).toEqual(['pricing', 'hospitals']);
    privateNote = mine.body.id;
    const shared = await h.as(exec, C).post('/notes').send({ title: 'Shared playbook', body: 'Call within 5 minutes', shared: true, pinned: true });
    const seenByMgr = (await h.as(mgr, C).get('/notes')).body.map((n: { id: string }) => n.id);
    expect(seenByMgr).toContain(shared.body.id);
    expect(seenByMgr).not.toContain(privateNote);
    expect((await h.as(mgr, C).patch(`/notes/${shared.body.id}`).send({ title: 'x' })).status).toBe(403);
    expect((await h.as(mgr, C).delete(`/notes/${privateNote}`)).status).toBe(404);
    const list = (await h.as(exec, C).get('/notes')).body;
    expect(list[0].id).toBe(shared.body.id); // pinned first
    expect((await h.as(exec, C).get('/notes?q=hospitals')).body.map((n: { id: string }) => n.id)).toContain(privateNote);
    expect((await h.as(exec, C).get('/notes?scope=shared')).body.every((n: { shared: boolean }) => n.shared)).toBe(true);
  });

  it('validates input and isolates companies', async () => {
    expect((await h.as(exec, C).post('/notes').send({ title: '', body: 'x' })).status).toBe(400);
    expect((await h.as(exec, C).post('/notes').send({ title: 'bad colour', color: 'neon' })).status).toBe(400);
    expect((await h.as(execB, D).get('/notes')).body).toEqual([]);
    expect((await h.as(execB, D).patch(`/notes/${privateNote}`).send({ title: 'x' })).status).toBe(404);
    await h.as(exec, C).delete(`/notes/${privateNote}`).expect(204);
  });
});

describe('idea boards', () => {
  let board: string;
  let cols: { id: string; name: string }[];
  let card: string;

  it('creates an empty board with an ideas pipeline', async () => {
    const res = await h.as(emp, C).post('/boards').send({ name: 'Product ideas' });
    expect(res.status).toBe(201);
    board = res.body.board.id;
    cols = res.body.columns;
    expect(cols.map((c) => c.name)).toEqual(['Ideas', 'Exploring', 'In progress', 'Done']);
    expect(cols.every((c: any) => c.cards.length === 0)).toBe(true);
    const custom = await h.as(emp, C).post('/boards').send({ name: 'Campaigns', columns: ['Backlog', 'Live'] });
    expect(custom.body.columns.map((c: { name: string }) => c.name)).toEqual(['Backlog', 'Live']);
  });

  it('lets any teammate add, move and vote on cards', async () => {
    const added = await h.as(exec, C).post(`/boards/${board}/cards`).send({ columnId: cols[0].id, title: 'Offer WhatsApp quotes', description: 'Send PDFs on WhatsApp', color: 'yellow' });
    expect(added.status).toBe(201);
    card = added.body.id;
    await h.as(mgr, C).post(`/boards/${board}/cards`).send({ columnId: cols[0].id, title: 'Second idea' }).expect(201);
    const v1 = await h.as(mgr, C).post(`/boards/${board}/cards/${card}/vote`);
    expect(v1.body).toEqual({ voted: true, voteCount: 1 });
    expect((await h.as(emp, C).post(`/boards/${board}/cards/${card}/vote`)).body.voteCount).toBe(2);
    expect((await h.as(mgr, C).post(`/boards/${board}/cards/${card}/vote`)).body).toEqual({ voted: false, voteCount: 1 });

    await h.as(mgr, C).post(`/boards/${board}/cards/${card}/move`).send({ columnId: cols[2].id }).expect(200);
    const after = (await h.as(exec, C).get(`/boards/${board}`)).body;
    expect(after.columns[2].cards.map((c: { id: string }) => c.id)).toEqual([card]);
    expect(after.columns[0].cards).toHaveLength(1);
    expect(after.columns[2].cards[0]).toMatchObject({ voteCount: 1, votedByMe: false, createdByName: 'exec' });
  });

  it('orders cards by drop position', async () => {
    const a = (await h.as(exec, C).post(`/boards/${board}/cards`).send({ columnId: cols[1].id, title: 'A' })).body.id;
    const b = (await h.as(exec, C).post(`/boards/${board}/cards`).send({ columnId: cols[1].id, title: 'B' })).body.id;
    await h.as(exec, C).post(`/boards/${board}/cards/${b}/move`).send({ columnId: cols[1].id, position: 0 }).expect(200);
    const col = (await h.as(exec, C).get(`/boards/${board}`)).body.columns[1];
    expect(col.cards.map((c: { title: string }) => c.title)).toEqual(['B', 'A']);
    expect(col.cards.map((c: { position: number }) => c.position)).toEqual([0, 1]);
    expect(a).toBeTruthy();
  });

  it('protects other people’s cards and non-empty columns', async () => {
    expect((await h.as(mgr, C).patch(`/boards/${board}/cards/${card}`).send({ title: 'x' })).status).toBe(403);
    expect((await h.as(mgr, C).delete(`/boards/${board}/cards/${card}`)).status).toBe(403);
    expect((await h.as(exec, C).delete(`/boards/${board}/columns/${cols[2].id}`)).status).toBe(400);
    expect((await h.as(exec, C).post(`/boards/${board}/cards`).send({ columnId: '00000000-0000-4000-8000-000000000000', title: 'x' })).status).toBe(400);
    expect((await h.as(execB, D).get(`/boards/${board}`)).status).toBe(404);
    expect((await h.as(mgr, C).delete(`/boards/${board}`)).status).toBe(403); // only the owner
  });

  it('manages columns and deletes boards', async () => {
    const added = await h.as(emp, C).post(`/boards/${board}/columns`).send({ name: 'Parked' });
    expect(added.status).toBe(201);
    await h.as(emp, C).patch(`/boards/${board}/columns/${added.body.id}`).send({ name: 'Parked ideas', position: 0 }).expect(200);
    const names = (await h.as(emp, C).get(`/boards/${board}`)).body.columns.map((c: { name: string }) => c.name);
    expect(names[0]).toBe('Parked ideas');
    await h.as(emp, C).delete(`/boards/${board}/columns/${added.body.id}`).expect(204);
    await h.as(emp, C).delete(`/boards/${board}`).expect(204);
    expect((await h.as(emp, C).get(`/boards/${board}`)).status).toBe(404);
  });
});

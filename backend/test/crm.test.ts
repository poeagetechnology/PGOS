import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ADMIN, Harness, PASSWORD, createHarness } from './helpers';

let h: Harness;
let C: string;
let key: string;
let mgr: string;
let exec: string;
let execId: string;

beforeAll(async () => {
  h = await createHarness();
  const admin = (await h.login(ADMIN.email, ADMIN.password)).token;
  const c = await h.as(admin).post('/companies').send({ name: 'CRM Co', slug: 'crm-co' });
  C = c.body.id;
  key = c.body.enquiryKey;
  await h.as(admin).post('/admin/users').send({ name: 'crm mgr', email: 'crm.mgr@test.example', password: PASSWORD, roleKey: 'sales_manager', companyId: C });
  execId = (await h.as(admin).post('/admin/users').send({ name: 'crm exec', email: 'crm.exec@test.example', password: PASSWORD, roleKey: 'sales_executive', companyId: C })).body.id;
  mgr = (await h.login('crm.mgr@test.example')).token;
  exec = (await h.login('crm.exec@test.example')).token;
});
afterAll(() => h.close());

describe('leads', () => {
  it('validates input and scores leads', async () => {
    expect((await h.as(mgr, C).post('/leads').send({ name: 'x' })).status).toBe(400);
    expect((await h.as(mgr, C).post('/leads').send({ name: 'Valid', email: 'not-an-email' })).status).toBe(400);
    expect((await h.as(mgr, C).post('/leads').send({ name: 'Valid', role: 'admin' })).status).toBe(400);
    const res = await h.as(mgr, C).post('/leads').send({ name: 'Rich Lead', email: 'rich@example.com', phone: '+91 98765 43210', businessName: 'Rich Ltd', city: 'Erode', industry: 'Retail', message: 'We need a full ERP and CRM system', source: 'website' });
    expect(res.status).toBe(201);
    expect(res.body.score).toBe(100);
  });

  it('detects duplicates by email or normalized phone', async () => {
    const byEmail = await h.as(mgr, C).post('/leads').send({ name: 'Rich Again', email: 'RICH@example.com' });
    expect(byEmail.status).toBe(409);
    expect(byEmail.body.duplicateOf.name).toBe('Rich Lead');
    const byPhone = await h.as(mgr, C).post('/leads').send({ name: 'Phone Dup', phone: '098765-43210' });
    expect(byPhone.status).toBe(409);
    const forced = await h.as(mgr, C).post('/leads').send({ name: 'Forced', email: 'rich@example.com', allowDuplicate: true });
    expect(forced.status).toBe(201);
  });

  it('filters, searches and paginates', async () => {
    for (let i = 0; i < 5; i++) await h.as(mgr, C).post('/leads').send({ name: `Page Lead ${i}`, email: `page${i}@example.com`, city: 'Salem' });
    const res = await h.as(mgr, C).get('/leads?city=salem&pageSize=2&page=2');
    expect(res.body.total).toBe(5);
    expect(res.body.items).toHaveLength(2);
    const search = await h.as(mgr, C).get('/leads?q=page lead 3');
    expect(search.body.total).toBe(1);
    expect((await h.as(mgr, C).get('/leads?pageSize=9999')).status).toBe(400);
  });

  it('imports CSV, reports duplicates and invalid rows, and exports safely', async () => {
    const csv = ['Name,Email,Phone,Business Name,City,Industry', 'Imp One,imp1@example.com,9111111111,Imp Co,Erode,Retail', 'Imp Two,imp1@example.com,,,,', ',nobody@example.com,,,,', 'Bad Mail,bad-mail,,,,', '=HYPERLINK("http://evil"),imp3@example.com,,,,'].join('\n');
    const res = await h.as(mgr, C).post('/leads/import').send({ csv });
    expect(res.status).toBe(200);
    expect(res.body.created).toBe(2);
    expect(res.body.duplicates).toBe(1);
    expect(res.body.invalid.map((i: { row: number }) => i.row)).toEqual([4, 5]);

    const exported = await h.as(mgr, C).get('/leads/export');
    expect(exported.status).toBe(200);
    expect(exported.headers['content-type']).toMatch(/text\/csv/);
    expect(exported.text).toContain("'=HYPERLINK");
    expect(exported.text.split('\n')[0]).toContain('name,email');
  });

  it('converts a lead into a customer and deal', async () => {
    const lead = await h.as(mgr, C).post('/leads').send({ name: 'Convert Me', email: 'convert@example.com' });
    const res = await h.as(mgr, C).post(`/leads/${lead.body.id}/convert`).send({ dealTitle: 'First deal', dealValue: '1500.50' });
    expect(res.status).toBe(200);
    expect(res.body.customer.name).toBe('Convert Me');
    expect(res.body.deal.value).toBe('1500.5');
    const after = await h.as(mgr, C).get(`/leads/${lead.body.id}`);
    expect(after.body.status).toBe('CONVERTED');
    expect(after.body.activities.length).toBeGreaterThan(0);
    expect((await h.as(mgr, C).post(`/leads/${lead.body.id}/convert`).send({})).status).toBe(409);
    expect((await h.as(mgr, C).patch(`/leads/${lead.body.id}`).send({ status: 'CONVERTED' })).status).toBe(400);
  });

  it('soft deletes leads', async () => {
    const lead = await h.as(mgr, C).post('/leads').send({ name: 'Delete Me', email: 'delete@example.com' });
    expect((await h.as(mgr, C).delete(`/leads/${lead.body.id}`)).status).toBe(204);
    expect((await h.as(mgr, C).get(`/leads/${lead.body.id}`)).status).toBe(404);
    expect((await h.as(exec, C).delete(`/leads/${lead.body.id}`)).status).toBe(403);
  });
});

describe('public enquiries', () => {
  it('exposes only branding for a valid key', async () => {
    const res = await h.http().get(`/api/public/enquiries/${key}`);
    expect(res.status).toBe(200);
    expect(Object.keys(res.body).sort()).toEqual(['brandColor', 'logoUrl', 'name']);
    expect((await h.http().get('/api/public/enquiries/00000000-0000-4000-8000-000000000000')).status).toBe(404);
  });

  it('creates an auto-assigned lead tagged with its social source, and requires consent', async () => {
    const body = { name: 'Web Visitor', email: 'visitor@example.com', message: 'Interested in your services please call', source: 'instagram', consent: true };
    expect((await h.http().post(`/api/public/enquiries/${key}`).send({ ...body, consent: false })).status).toBe(400);
    expect((await h.http().post(`/api/public/enquiries/${key}`).send({ name: 'No Contact', consent: true })).status).toBe(400);
    expect((await h.http().post(`/api/public/enquiries/${key}`).send(body)).status).toBe(201);
    const lead = await h.prisma.lead.findFirstOrThrow({ where: { companyId: C, email: 'visitor@example.com' } });
    expect(lead.source).toBe('instagram');
    expect(lead.consentGiven).toBe(true);
    expect(lead.assignedToId).toBe(execId);

    await h.http().post(`/api/public/enquiries/${key}`).send({ ...body, message: 'Second message from same person' }).expect(201);
    expect(await h.prisma.lead.count({ where: { companyId: C, email: 'visitor@example.com' } })).toBe(1);
    expect(await h.prisma.activity.count({ where: { leadId: lead.id } })).toBe(1);
  });

  it('silently drops honeypot submissions and rejects invalid sources', async () => {
    const before = await h.prisma.lead.count({ where: { companyId: C } });
    await h.http().post(`/api/public/enquiries/${key}`).send({ name: 'Bot', email: 'bot@example.com', consent: true, hp: 'gotcha' }).expect(201);
    expect(await h.prisma.lead.count({ where: { companyId: C } })).toBe(before);
    expect((await h.http().post(`/api/public/enquiries/${key}`).send({ name: 'Bad Src', email: 'bs@example.com', consent: true, source: '<script>' })).status).toBe(400);
  });

  it('allows cross-origin form posts on public routes only', async () => {
    const pub = await h.http().get(`/api/public/enquiries/${key}`).set('Origin', 'https://some-company-site.example');
    expect(pub.headers['access-control-allow-origin']).toBe('https://some-company-site.example');
    expect(pub.headers['access-control-allow-credentials']).toBeUndefined();
    const priv = await h.as(mgr, C).get('/leads').set('Origin', 'https://evil.example');
    expect(priv.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('customers, deals and pipeline', () => {
  it('manages customers and contacts', async () => {
    const c = await h.as(mgr, C).post('/customers').send({ name: 'Acme Corp', gstin: '33ABCDE1234F1Z5' });
    expect(c.status).toBe(201);
    const contact = await h.as(mgr, C).post(`/customers/${c.body.id}/contacts`).send({ name: 'Priya', designation: 'Purchasing' });
    expect(contact.status).toBe(201);
    const full = await h.as(mgr, C).get(`/customers/${c.body.id}`);
    expect(full.body.contacts).toHaveLength(1);
    await h.as(mgr, C).patch(`/customers/${c.body.id}`).send({ status: 'INACTIVE' }).expect(200);
    expect((await h.as(mgr, C).get('/customers?status=ACTIVE&q=acme')).body.total).toBe(0);
    await h.as(mgr, C).delete(`/customers/${c.body.id}/contacts/${contact.body.id}`).expect(204);
  });

  it('runs a deal through the pipeline with decimal-safe totals', async () => {
    const board0 = await h.as(mgr, C).get('/deals/board');
    expect(board0.body.stages.map((s: { name: string }) => s.name)).toEqual(['New lead', 'Contacted', 'Qualified', 'Meeting scheduled', 'Proposal sent', 'Negotiation', 'Won', 'Lost']);
    const stages = board0.body.stages as { id: string; name: string }[];
    const stage = (n: string) => stages.find((s) => s.name === n)!.id;

    const d1 = await h.as(mgr, C).post('/deals').send({ title: 'Deal 1', value: '0.10' });
    const d2 = await h.as(mgr, C).post('/deals').send({ title: 'Deal 2', value: '0.20' });
    expect(d1.status).toBe(201);
    expect((await h.as(mgr, C).post('/deals').send({ title: 'Bad', value: '12.345' })).status).toBe(400);
    expect((await h.as(mgr, C).post('/deals').send({ title: 'Bad', value: 'abc' })).status).toBe(400);

    const board1 = await h.as(mgr, C).get('/deals/board');
    // 1500.50 from the converted lead's deal + 0.10 + 0.20; floating point would give 1500.8000000000002
    expect(board1.body.stages[0].total).toBe('1500.80');

    expect((await h.as(mgr, C).patch(`/deals/${d1.body.id}/stage`).send({ stageId: stage('Lost') })).status).toBe(400);
    const lost = await h.as(mgr, C).patch(`/deals/${d1.body.id}/stage`).send({ stageId: stage('Lost'), lostReason: 'Budget' });
    expect(lost.body.closedAt).toBeTruthy();
    const won = await h.as(mgr, C).patch(`/deals/${d2.body.id}/stage`).send({ stageId: stage('Won') });
    expect(won.body.closedAt).toBeTruthy();
    const reopened = await h.as(mgr, C).patch(`/deals/${d1.body.id}/stage`).send({ stageId: stage('Negotiation') });
    expect(reopened.body.closedAt).toBeNull();
    expect((await h.as(mgr, C).patch(`/deals/${d1.body.id}/stage`).send({ stageId: '00000000-0000-4000-8000-000000000000' })).status).toBe(400);
  });

  it('supports custom stages and protects stages that hold deals', async () => {
    const pipelines = await h.as(mgr, C).get('/pipelines');
    const p = pipelines.body[0];
    const added = await h.as(mgr, C).post(`/pipelines/${p.id}/stages`).send({ name: 'Demo scheduled', position: 3, probability: 55 });
    expect(added.status).toBe(201);
    const after = await h.as(mgr, C).get('/pipelines');
    expect(after.body[0].stages.map((s: { name: string }) => s.name)[3]).toBe('Demo scheduled');
    expect(after.body[0].stages.map((s: { position: number }) => s.position)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    const deal = await h.as(mgr, C).post('/deals').send({ title: 'In custom', stageId: added.body.id });
    expect(deal.status).toBe(201);
    expect((await h.as(mgr, C).delete(`/pipelines/${p.id}/stages/${added.body.id}`)).status).toBe(400);
    expect((await h.as(exec, C).post(`/pipelines/${p.id}/stages`).send({ name: 'nope' })).status).toBe(403);
  });
});

describe('dashboard and targets', () => {
  it('computes figures from real records and target progress from won deals', async () => {
    const tgt = await h.as(mgr, C).post('/targets').send({ name: 'Revenue goal', metric: 'REVENUE', targetValue: '50000', periodStart: new Date(Date.now() - 86_400_000).toISOString(), periodEnd: new Date(Date.now() + 30 * 86_400_000).toISOString() });
    expect(tgt.status).toBe(201);
    const stages = (await h.as(mgr, C).get('/deals/board')).body.stages as { id: string; name: string }[];
    const won = stages.find((s) => s.name === 'Won')!.id;
    const deal = await h.as(mgr, C).post('/deals').send({ title: 'Big win', value: '12500.50', stageId: won });
    expect(deal.status).toBe(201);

    const dash = await h.as(mgr, C).get('/dashboard');
    expect(dash.status).toBe(200);
    const totalLeads = await h.prisma.lead.count({ where: { companyId: C, deletedAt: null } });
    expect(dash.body.leads.total).toBe(totalLeads);
    expect(dash.body.deals.wonCount).toBe(2);
    expect(dash.body.deals.wonValue).toBe('12500.70');
    const target = dash.body.targets.find((t: { name: string }) => t.name === 'Revenue goal');
    expect(target.achieved).toBe('12500.70');
    expect(target.percent).toBe(25);
    expect(dash.body.leads.bySource.find((s: { source: string }) => s.source === 'instagram').count).toBe(1);

    const targetsList = await h.as(exec, C).get('/targets');
    expect(targetsList.status).toBe(200);
    expect((await h.as(exec, C).post('/targets').send({ name: 'x', metric: 'REVENUE', targetValue: '1', periodStart: '2030-01-01', periodEnd: '2030-02-01' })).status).toBe(403);
  });

  it('shows executives only their own numbers', async () => {
    const dash = await h.as(exec, C).get('/dashboard');
    expect(dash.status).toBe(200);
    expect(dash.body.leads.total).toBe(await h.prisma.lead.count({ where: { companyId: C, deletedAt: null, assignedToId: execId } }));
  });

  it('provides the consolidated group dashboard only to org-level roles', async () => {
    const admin = (await h.login(ADMIN.email, ADMIN.password)).token;
    const group = await h.as(admin).get('/group/dashboard');
    expect(group.status).toBe(200);
    expect(group.body.totals.companies).toBeGreaterThanOrEqual(6);
    const row = group.body.companies.find((c: { id: string }) => c.id === C);
    expect(row.wonRevenue).toBe('12500.70');
    expect((await h.as(mgr).get('/group/dashboard')).status).toBe(403);
    expect((await h.as(mgr, C).get('/group/dashboard')).status).toBe(403);
  });
});

describe('activities', () => {
  it('creates follow-ups and completes them', async () => {
    const lead = await h.as(mgr, C).post('/leads').send({ name: 'Follow Up', email: 'fu@example.com', assignedToId: execId });
    const due = new Date(Date.now() - 3600_000).toISOString();
    const act = await h.as(exec, C).post('/activities').send({ type: 'CALL', subject: 'Call back', leadId: lead.body.id, dueAt: due });
    expect(act.status).toBe(201);
    expect((await h.as(exec, C).post('/activities').send({ type: 'CALL', subject: 'orphan' })).status).toBe(400);
    const pending = await h.as(exec, C).get('/activities?pending=true');
    expect(pending.body.map((a: { id: string }) => a.id)).toContain(act.body.id);
    expect((await h.as(exec, C).get('/dashboard')).body.followUpsDue).toBe(1);
    await h.as(exec, C).patch(`/activities/${act.body.id}`).send({ completed: true }).expect(200);
    expect((await h.as(exec, C).get('/activities?pending=true')).body).toHaveLength(0);
  });
});

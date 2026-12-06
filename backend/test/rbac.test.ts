import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ADMIN, Harness, PASSWORD, createHarness } from './helpers';

let h: Harness;
let A: string; // company A id
let B: string; // company B id
let admin: string;
let manager: string;
let exec1: string;
let exec1Id: string;
let exec2: string;
let execB: string;

const mkUser = async (email: string, roleKey: string, companyId: string) => {
  const res = await h.as(admin).post('/admin/users').send({ name: email.split('@')[0], email, password: PASSWORD, roleKey, companyId });
  expect(res.status).toBe(201);
  return res.body.id as string;
};

beforeAll(async () => {
  h = await createHarness();
  admin = (await h.login(ADMIN.email, ADMIN.password)).token;
  const a = await h.as(admin).post('/companies').send({ name: 'Tenant A', slug: 'tenant-a' });
  const b = await h.as(admin).post('/companies').send({ name: 'Tenant B', slug: 'tenant-b' });
  expect(a.status).toBe(201);
  A = a.body.id;
  B = b.body.id;
  await mkUser('mgr.a@test.example', 'sales_manager', A);
  exec1Id = await mkUser('exec1.a@test.example', 'sales_executive', A);
  await mkUser('exec2.a@test.example', 'sales_executive', A);
  await mkUser('exec.b@test.example', 'sales_executive', B);
  manager = (await h.login('mgr.a@test.example')).token;
  exec1 = (await h.login('exec1.a@test.example')).token;
  exec2 = (await h.login('exec2.a@test.example')).token;
  execB = (await h.login('exec.b@test.example')).token;
});
afterAll(() => h.close());

describe('RBAC and tenant isolation', () => {
  it('requires the company header and a company the user belongs to', async () => {
    expect((await h.as(exec1).get('/leads')).status).toBe(400);
    expect((await h.as(exec1, B).get('/leads')).status).toBe(403);
    expect((await h.as(execB, A).get('/leads')).status).toBe(403);
  });

  it('enforces permissions on the backend', async () => {
    expect((await h.as(exec1, A).get('/users')).status).toBe(403);
    expect((await h.as(exec1, A).post('/users').send({ name: 'x', email: 'x@y.example', password: PASSWORD, roleKey: 'employee' })).status).toBe(403);
    expect((await h.as(exec1, A).get('/leads/export')).status).toBe(403);
    expect((await h.as(exec1, A).post('/pipelines').send({ name: 'P' })).status).toBe(403);
    expect((await h.as(exec1, A).get('/audit-logs')).status).toBe(403);
    expect((await h.as(exec1).get('/companies')).status).toBe(403);
    expect((await h.as(manager).post('/companies').send({ name: 'Rogue', slug: 'rogue' })).status).toBe(403);
  });

  it('prevents privilege escalation when granting roles', async () => {
    const companyAdminLogin = await mkUser('cadmin.a@test.example', 'company_admin', A);
    expect(companyAdminLogin).toBeTruthy();
    const ca = (await h.login('cadmin.a@test.example')).token;
    const org = await h.as(ca, A).post('/users').send({ name: 'Evil', email: 'evil@test.example', password: PASSWORD, roleKey: 'super_admin' });
    expect(org.status).toBe(403);
    const ok = await h.as(ca, A).post('/users').send({ name: 'Fine', email: 'fine@test.example', password: PASSWORD, roleKey: 'sales_executive' });
    expect(ok.status).toBe(201);
    expect((await h.as(ca, A).get('/users')).body.some((u: { email: string }) => u.email === 'fine@test.example')).toBe(true);
    // company admins cannot reach the org-level company list
    expect((await h.as(ca).get('/companies')).status).toBe(403);
  });

  it('never leaks records across companies', async () => {
    const lead = await h.as(manager, A).post('/leads').send({ name: 'Tenant A lead', email: 'a-lead@example.com' });
    expect(lead.status).toBe(201);
    const id = lead.body.id;
    expect((await h.as(execB, B).get(`/leads/${id}`)).status).toBe(404);
    expect((await h.as(admin, B).get(`/leads/${id}`)).status).toBe(404);
    expect((await h.as(admin, B).patch(`/leads/${id}`).send({ name: 'hijack' })).status).toBe(404);
    const listB = await h.as(execB, B).get('/leads');
    expect(listB.body.items.map((l: { id: string }) => l.id)).not.toContain(id);
    // references to another company's records are rejected
    const custB = await h.as(admin, B).post('/customers').send({ name: 'B customer' });
    const crossDeal = await h.as(manager, A).post('/deals').send({ title: 'Cross', customerId: custB.body.id });
    expect(crossDeal.status).toBe(400);
    const crossAssign = await h.as(manager, A).post('/leads').send({ name: 'Cross assign', email: 'ca@example.com', assignedToId: (await h.prisma.user.findUniqueOrThrow({ where: { email: 'exec.b@test.example' } })).id });
    expect(crossAssign.status).toBe(400);
    const act = await h.as(manager, A).post('/activities').send({ type: 'NOTE', subject: 'n', leadId: id });
    expect(act.status).toBe(201);
    expect((await h.as(execB, B).post('/activities').send({ type: 'NOTE', subject: 'n', leadId: id })).status).toBe(404);
  });

  it('limits sales executives to their own leads and deals', async () => {
    const mine = await h.as(manager, A).post('/leads').send({ name: 'Mine', email: 'mine@example.com', assignedToId: exec1Id });
    const other = await h.as(manager, A).post('/leads').send({ name: 'Other', email: 'other@example.com' });
    const list = await h.as(exec1, A).get('/leads');
    const ids = list.body.items.map((l: { id: string }) => l.id);
    expect(ids).toContain(mine.body.id);
    expect(ids).not.toContain(other.body.id);
    expect((await h.as(exec1, A).get(`/leads/${other.body.id}`)).status).toBe(404);
    expect((await h.as(exec2, A).get(`/leads/${mine.body.id}`)).status).toBe(404);
    expect((await h.as(exec1, A).patch(`/leads/${mine.body.id}`).send({ assignedToId: exec1Id })).status).toBe(400);
  });

  it('records audit logs scoped to the company', async () => {
    const logs = await h.as(admin, A).get('/audit-logs');
    expect(logs.status).toBe(200);
    expect(logs.body.items.length).toBeGreaterThan(0);
    expect(logs.body.items.every((l: { companyId: string }) => l.companyId === A)).toBe(true);
  });

  it('suspended companies are locked out', async () => {
    const c = await h.as(admin).post('/companies').send({ name: 'Tenant C', slug: 'tenant-c' });
    const uid = await mkUser('exec.c@test.example', 'sales_executive', c.body.id);
    expect(uid).toBeTruthy();
    const t = (await h.login('exec.c@test.example')).token;
    expect((await h.as(t, c.body.id).get('/leads')).status).toBe(200);
    await h.as(admin).patch(`/companies/${c.body.id}`).send({ status: 'SUSPENDED' }).expect(200);
    expect((await h.as(t, c.body.id).get('/leads')).status).toBe(403);
    expect((await h.as(admin, c.body.id).get('/company')).status).toBe(200);
  });
});

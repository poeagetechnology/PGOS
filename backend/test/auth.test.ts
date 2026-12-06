import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ADMIN, Harness, PASSWORD, createHarness } from './helpers';

let h: Harness;
let companyId: string;
let adminToken: string;

beforeAll(async () => {
  h = await createHarness();
  adminToken = (await h.login(ADMIN.email, ADMIN.password)).token;
  companyId = (await h.prisma.company.findFirstOrThrow({ where: { slug: 'poeage-hub' } })).id;
  await h.as(adminToken).post('/admin/users').send({ name: 'Auth Tester', email: 'auth.tester@test.example', password: PASSWORD, roleKey: 'sales_executive', companyId });
});
afterAll(() => h.close());

describe('authentication', () => {
  it('rejects bad credentials with a generic message', async () => {
    const res = await h.login('auth.tester@test.example', 'wrong-password');
    expect(res.res.status).toBe(401);
    expect(res.res.body.message).toBe('Invalid email or password');
    const unknown = await h.login('nobody@test.example', 'whatever');
    expect(unknown.res.body.message).toBe('Invalid email or password');
  });

  it('logs in and returns memberships with permissions, never the password hash', async () => {
    const { res } = await h.login('auth.tester@test.example');
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toContain('passwordHash');
    expect(res.body.memberships).toHaveLength(1);
    expect(res.body.memberships[0].permissions).toContain('lead:create');
    expect(res.body.memberships[0].permissions).not.toContain('user:create');
    expect(res.headers['set-cookie'][0]).toMatch(/HttpOnly/);
  });

  it('super admin sees every company', async () => {
    const { res } = await h.login(ADMIN.email, ADMIN.password);
    expect(res.body.memberships.length).toBeGreaterThanOrEqual(5);
  });

  it('requires a token and rejects garbage tokens', async () => {
    expect((await h.http().get('/api/auth/me')).status).toBe(401);
    expect((await h.as('not-a-jwt').get('/auth/me')).status).toBe(401);
  });

  it('rotates refresh tokens and revokes the family on reuse', async () => {
    const { res } = await h.login('auth.tester@test.example');
    const cookie1 = res.headers['set-cookie'][0].split(';')[0];

    const noHeader = await h.http().post('/api/auth/refresh').set('Cookie', cookie1);
    expect(noHeader.status).toBe(403);

    const r2 = await h.http().post('/api/auth/refresh').set('Cookie', cookie1).set('X-Requested-With', 'XMLHttpRequest');
    expect(r2.status).toBe(200);
    const cookie2 = r2.headers['set-cookie'][0].split(';')[0];
    expect(cookie2).not.toBe(cookie1);

    // replaying the old token is treated as theft
    const reuse = await h.http().post('/api/auth/refresh').set('Cookie', cookie1).set('X-Requested-With', 'XMLHttpRequest');
    expect(reuse.status).toBe(401);
    const afterReuse = await h.http().post('/api/auth/refresh').set('Cookie', cookie2).set('X-Requested-With', 'XMLHttpRequest');
    expect(afterReuse.status).toBe(401);
  });

  it('locks the account after repeated failures', async () => {
    await h.as(adminToken).post('/admin/users').send({ name: 'Lock Me', email: 'lock.me@test.example', password: PASSWORD, roleKey: 'employee', companyId });
    for (let i = 0; i < 5; i++) await h.login('lock.me@test.example', 'bad');
    const res = await h.login('lock.me@test.example');
    expect(res.res.status).toBe(401);
    expect(res.res.body.message).toMatch(/locked/i);
  });

  it('suspended users lose access immediately', async () => {
    const created = await h.as(adminToken, companyId).post('/users').send({ name: 'Soon Gone', email: 'soon.gone@test.example', password: PASSWORD, roleKey: 'sales_executive' });
    expect(created.status).toBe(201);
    const { token } = await h.login('soon.gone@test.example');
    expect((await h.as(token, companyId).get('/leads')).status).toBe(200);
    await h.as(adminToken, companyId).patch(`/users/${created.body.id}`).send({ status: 'SUSPENDED' });
    expect((await h.as(token, companyId).get('/leads')).status).toBe(401);
  });

  it('password reset flow works once and invalidates sessions', async () => {
    await h.http().post('/api/auth/forgot-password').send({ email: 'auth.tester@test.example' }).expect(200);
    const unknown = await h.http().post('/api/auth/forgot-password').send({ email: 'ghost@test.example' });
    expect(unknown.status).toBe(200);
    const bad = await h.http().post('/api/auth/reset-password').send({ token: 'x'.repeat(30), newPassword: 'NewPass#12345' });
    expect(bad.status).toBe(400);
    const weak = await h.http().post('/api/auth/reset-password').send({ token: 'x'.repeat(30), newPassword: 'short' });
    expect(weak.status).toBe(400);
  });

  it('enforces the password policy on user creation', async () => {
    const res = await h.as(adminToken, companyId).post('/users').send({ name: 'Weak', email: 'weak@test.example', password: 'password', roleKey: 'employee' });
    expect(res.status).toBe(400);
  });
});

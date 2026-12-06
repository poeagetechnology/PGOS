import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { AuthProvider } from './lib/auth';

const profile = (permissions: string[], orgPermissions: string[] = []) => ({
  accessToken: 'tok',
  user: { id: 'u1', name: 'Test User', email: 'u@test.example' },
  orgPermissions,
  memberships: [{ company: { id: 'c1', name: 'Acme', slug: 'acme', brandColor: '#1d4ed8', logoUrl: null, status: 'ACTIVE' }, roles: [{ key: 'r', name: 'Role' }], permissions }],
});

function mockFetch(handlers: Record<string, () => { status?: number; body?: unknown }>) {
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const key = `${init?.method ?? 'GET'} ${url}`;
    const match = Object.keys(handlers).find((k) => key.startsWith(k));
    const { status = 200, body = {} } = match ? handlers[match]() : { status: 404, body: { message: 'not found' } };
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  }));
}

function renderApp(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <AuthProvider>
          <App />
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('App', () => {
  it('redirects anonymous visitors to the login page', async () => {
    mockFetch({ 'POST /api/auth/refresh': () => ({ status: 401, body: { message: 'no session' } }) });
    renderApp('/leads');
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  });

  it('shows the API error when sign-in fails', async () => {
    mockFetch({
      'POST /api/auth/refresh': () => ({ status: 401, body: {} }),
      'POST /api/auth/login': () => ({ status: 401, body: { message: 'Invalid email or password' } }),
    });
    renderApp('/login');
    await userEvent.type(await screen.findByLabelText('Email'), 'a@b.example');
    await userEvent.type(screen.getByLabelText('Password'), 'wrong');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password');
  });

  it('only shows navigation the user has permission for and blocks other pages', async () => {
    mockFetch({
      'POST /api/auth/refresh': () => ({ body: profile(['lead:read', 'dashboard:read']) }),
      'GET /api/leads': () => ({ body: { items: [], total: 0, page: 1, pageSize: 25 } }),
      'GET /api/dashboard': () => ({ body: { leads: { total: 0, inPeriod: 0, byStatus: {}, bySource: [], conversionRate: 0 }, customers: 0, deals: { openCount: 0, openValue: '0', wonCount: 0, wonValue: '0', byStage: [] }, followUpsDue: 0, targets: [] } }),
    });
    renderApp('/team');
    expect(await screen.findByRole('alert')).toHaveTextContent('do not have permission');
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(nav).toHaveTextContent('Leads');
    expect(nav).not.toHaveTextContent('Team & roles');
    expect(nav).not.toHaveTextContent('Audit log');
  });

  it('lists leads from the API and hides create actions without permission', async () => {
    mockFetch({
      'POST /api/auth/refresh': () => ({ body: profile(['lead:read']) }),
      'GET /api/leads': () => ({ body: { items: [{ id: 'l1', name: 'Ravi Kumar', email: 'ravi@example.com', phone: '9876543210', businessName: 'Ravi Textiles', industry: null, city: 'Tiruppur', message: null, source: 'instagram', sourceDetail: null, status: 'NEW', score: 55, createdAt: '2026-01-01T00:00:00Z', consentGiven: true, optedOut: false, assignedTo: null }], total: 1, page: 1, pageSize: 25 } }),
    });
    renderApp('/leads');
    expect(await screen.findByText('Ravi Kumar')).toBeInTheDocument();
    expect(screen.getByRole('row', { name: /Ravi Kumar/ })).toHaveTextContent('instagram');
    expect(screen.queryByRole('button', { name: /add lead/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /export/i })).not.toBeInTheDocument();
  });

  it('validates the public enquiry form and requires consent before submitting', async () => {
    const posts: unknown[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') { posts.push(JSON.parse(String(init.body))); return new Response('{"received":true}', { status: 201 }); }
      return new Response(JSON.stringify({ name: 'Acme', brandColor: '#1d4ed8' }), { status: 200 });
    }));
    renderApp('/enquiry/11111111-1111-4111-8111-111111111111?source=facebook');
    await userEvent.type(await screen.findByLabelText(/your name/i), 'Meena');
    await userEvent.type(screen.getByLabelText('Phone'), '9000000000');
    await userEvent.click(screen.getByRole('button', { name: /send enquiry/i }));
    expect(await screen.findByText(/please agree/i)).toBeInTheDocument();
    expect(posts).toHaveLength(0);

    await userEvent.click(screen.getByRole('checkbox'));
    await userEvent.click(screen.getByRole('button', { name: /send enquiry/i }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toMatchObject({ name: 'Meena', phone: '9000000000', source: 'facebook', consent: true });
    expect(await screen.findByText(/thank you/i)).toBeInTheDocument();
  });
});

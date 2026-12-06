import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { AuthProvider } from './lib/auth';
import { gridStart } from './pages/CalendarPage';

const profile = (permissions: string[]) => ({
  accessToken: 'tok',
  user: { id: 'u1', name: 'Test User', email: 'u@test.example' },
  orgPermissions: [],
  memberships: [{ company: { id: 'c1', name: 'Acme', slug: 'acme', brandColor: '#1d4ed8', logoUrl: null, status: 'ACTIVE' }, roles: [{ key: 'r', name: 'Role' }], permissions }],
});

type Handler = (url: string, init?: RequestInit) => { status?: number; body?: unknown };
const calls: { method: string; url: string; body?: unknown }[] = [];

function mockApi(handlers: Record<string, Handler>) {
  calls.length = 0;
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    calls.push({ method, url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const key = Object.keys(handlers).find((k) => `${method} ${url}`.startsWith(k));
    const { status = 200, body = {} } = key ? handlers[key](url, init) : { status: 404, body: { message: 'not found' } };
    return new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  }));
}

function renderAt(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <AuthProvider><App /></AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

describe('notifications bell', () => {
  it('shows the unread count, lists notifications and marks one read before opening it', async () => {
    mockApi({
      'POST /api/auth/refresh': () => ({ body: profile(['calendar:read', 'lead:read', 'dashboard:read']) }),
      'GET /api/notifications/unread-count': () => ({ body: { count: 3 } }),
      'GET /api/notifications?pageSize=8': () => ({ body: { items: [{ id: 'n1', type: 'lead_new', title: 'New lead: Asha', body: 'via justdial', link: '/leads', readAt: null, createdAt: '2026-12-07T04:00:00Z' }], total: 1, page: 1, pageSize: 8 } }),
      'POST /api/notifications/n1/read': () => ({ body: { updated: 1 } }),
      'GET /api/leads': () => ({ body: { items: [], total: 0, page: 1, pageSize: 25 } }),
      'GET /api/dashboard': () => ({ body: { leads: { total: 0, inPeriod: 0, byStatus: {}, bySource: [], conversionRate: 0 }, customers: 0, deals: { openCount: 0, openValue: '0', wonCount: 0, wonValue: '0', byStage: [] }, followUpsDue: 0, targets: [] } }),
    });
    renderAt('/dashboard');
    const bell = await screen.findByRole('button', { name: 'Notifications, 3 unread' });
    await userEvent.click(bell);
    await userEvent.click(await screen.findByText('New lead: Asha'));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url === '/api/notifications/n1/read')).toBe(true));
    expect(await screen.findByRole('heading', { name: 'Leads' })).toBeInTheDocument(); // followed the link
  });
});

describe('integrations', () => {
  const integrationsHandlers = (perms: string[]) => ({
    'POST /api/auth/refresh': () => ({ body: profile(perms) }),
    'GET /api/integrations': () => ({ body: [{ id: 'i1', provider: 'JUSTDIAL', name: 'JustDial Erode', tokenHint: 'ab12', enabled: true, lastEventAt: null, createdAt: '2026-12-07T00:00:00Z', last7Days: { created: 2, duplicates: 1, failed: 0 } }] }),
  });

  it('shows the secret once after connecting and never lists it again', async () => {
    mockApi({
      ...integrationsHandlers(['integration:read', 'integration:create', 'integration:update', 'integration:delete']),
      'POST /api/integrations': () => ({ status: 201, body: { integration: { id: 'i2', provider: 'JUSTDIAL', name: 'JustDial', tokenHint: 'wxyz', enabled: true, lastEventAt: null, createdAt: '2026-12-07T00:00:00Z', last7Days: { created: 0, duplicates: 0, failed: 0 } }, token: 'SECRET-TOKEN-1234567890abcdefghij', webhook: { path: '/api/hooks/SECRET-TOKEN-1234567890abcdefghij', url: null } } }),
    });
    renderAt('/integrations');
    expect(await screen.findByText('JustDial Erode')).toBeInTheDocument();
    expect(screen.getByText('…ab12')).toBeInTheDocument();
    expect(screen.queryByText(/SECRET-TOKEN/)).not.toBeInTheDocument();

    const card = screen.getByRole('heading', { name: 'JustDial' }).closest('section, div')!.parentElement!;
    await userEvent.click(within(card).getByRole('button', { name: /connect/i }));
    await userEvent.click(await screen.findByRole('button', { name: 'Create connection' }));

    const url = (await screen.findByLabelText('Webhook URL')) as HTMLInputElement;
    expect(url.value).toMatch(/\/api\/hooks\/SECRET-TOKEN-1234567890abcdefghij$/);
    expect((screen.getByLabelText('Secret key') as HTMLInputElement).value).toBe('SECRET-TOKEN-1234567890abcdefghij');
    expect(screen.getByRole('alert')).toHaveTextContent(/only once/i);
    expect(calls.find((c) => c.method === 'POST' && c.url === '/api/integrations')?.body).toEqual({ provider: 'JUSTDIAL', name: 'JustDial' });
  });

  it('hides connect and management actions from read-only roles', async () => {
    mockApi(integrationsHandlers(['integration:read']));
    renderAt('/integrations');
    expect(await screen.findByText('JustDial Erode')).toBeInTheDocument();
    expect(screen.queryByText('Connect a platform')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /send test lead/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /activity/i })).toBeInTheDocument();
  });
});

describe('calendar', () => {
  it('starts the month grid on Monday', () => {
    expect(gridStart(new Date(2026, 11, 1)).toDateString()).toBe(new Date(2026, 10, 30).toDateString()); // 1 Dec 2026 is a Tuesday
    expect(gridStart(new Date(2026, 5, 1)).getDay()).toBe(1);
  });

  it('shows events, follow-ups and invoices on their day and the day panel', async () => {
    const now = new Date();
    const at = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 15, 0);
    mockApi({
      'POST /api/auth/refresh': () => ({ body: profile(['calendar:read', 'calendar:create', 'invoice:read']) }),
      'GET /api/calendar': () => ({ body: {
        events: [{ id: 'e1', title: 'Client demo', description: null, location: 'Office', kind: 'MEETING', startsAt: at.toISOString(), endsAt: new Date(at.getTime() + 3_600_000).toISOString(), allDay: false, shared: false, createdBy: { id: 'u1', name: 'Test User' }, attendees: [], canEdit: true }],
        followUps: [{ id: 'f1', type: 'CALL', subject: 'Call Ramesh', dueAt: at.toISOString(), completedAt: null, leadId: 'l1', customerId: null, dealId: null }],
        invoicesDue: [{ id: 'inv1', number: 'INV-2026-0001', dueDate: at.toISOString(), customer: 'Kumar', balance: '1500.00' }],
      } }),
    });
    renderAt('/calendar');
    const panel = await screen.findByRole('complementary', { name: 'Selected day' });
    expect(await within(panel).findByText('Client demo')).toBeInTheDocument();
    expect(within(panel).getByText('Call Ramesh')).toBeInTheDocument();
    expect(within(panel).getByText('INV-2026-0001 due')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /new event/i })).toBeInTheDocument();
  });
});

describe('idea boards', () => {
  it('opens an empty board and adds the first card to a column', async () => {
    const board = { board: { id: 'b1', name: 'Ideas', description: null, canEdit: true }, columns: ['Ideas', 'Exploring', 'In progress', 'Done'].map((name, position) => ({ id: `col${position}`, name, position, cards: [] })) };
    mockApi({
      'POST /api/auth/refresh': () => ({ body: profile(['board:read', 'board:create', 'board:update', 'board:delete']) }),
      'GET /api/boards/b1': () => ({ body: board }),
      'POST /api/boards/b1/cards': () => ({ status: 201, body: { id: 'card1' } }),
    });
    renderAt('/boards/b1');
    expect(await screen.findByText(/This board is empty/)).toBeInTheDocument();
    const col = screen.getByRole('region', { name: 'Ideas column' });
    await userEvent.click(within(col).getByRole('button', { name: /add a card/i }));
    await userEvent.type(within(col).getByLabelText('New card in Ideas'), 'WhatsApp quotes');
    await userEvent.click(within(col).getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'POST' && c.url === '/api/boards/b1/cards')?.body).toEqual({ columnId: 'col0', title: 'WhatsApp quotes' }));
  });
});

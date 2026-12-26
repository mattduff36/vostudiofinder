import { fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import Reservations from '@/app/admin/reservations/page';
import NewTemplate from '@/app/admin/emails/template/new/page';
import Emails from '@/app/admin/emails/page';
import { AdminTabs } from '@/components/admin/AdminTabs';
import { AdminDashboard } from '@/components/admin/AdminDashboard';
import { AdminSandbox } from '@/components/admin/AdminSandbox';
import { WaitlistTable } from '@/components/admin/WaitlistTable';
import { readWaitlist } from '@/app/admin/waitlist/queries';
import { useAdminStudioList } from '@/hooks/useAdminStudioList';

jest.mock('next-auth/react', () => ({
  useSession: () => ({ status: 'authenticated', data: { user: { role: 'ADMIN' } } }),
}));
jest.mock('@/lib/toast', () => ({ showSuccess: jest.fn(), showError: jest.fn() }));
jest.mock('@/components/ui/ConfirmDialog', () => ({ showConfirm: jest.fn() }));
jest.mock('@/hooks/useScrollDrivenNav', () => ({ useScrollDrivenNav: () => ({ translateY: 0 }) }));
jest.mock('@/components/admin/emails/TemplatePlayground', () => ({ emailResponse: (response: Response) => response.json() }));
jest.mock('@/components/admin/AdminStickyNotes', () => ({ AdminStickyNotes: () => null }));
jest.mock('@/components/admin/AdminInsights', () => ({ AdminInsights: () => null }));
jest.mock('@/app/admin/waitlist/queries', () => ({ readWaitlist: jest.fn(), exportWaitlistCsv: jest.fn() }));

const response = (body: object) => ({ ok: true, json: async () => body });
const originalFetch = global.fetch;
afterEach(() => { global.fetch = originalFetch; });

it('links the two studio counts to matching lists and labels payment amounts without rounding', () => {
  render(<AdminDashboard
    stats={{
      totalUsers: 10, totalStudios: 9, activeStudios: 8, activeVisible: 5, activeHidden: 3, visibleStudios: 6, hiddenStudios: 3,
      verifiedStudios: 2, featuredStudios: 1, activeUsers30d: 4, pendingReservations: 0,
      totalReservations: 0, totalSuggestions: 0, openSuggestions: 0, visitors24h: null, visitors7d: null,
    }}
    insights={{
      customConnectionsStats: [], locationStats: [], studioTypeStats: [], studioTypeCombinationsStats: [], signupTrend: [],
      payments: [{ currency: 'GBP', allTime: { gross: 1551, refunds: 105, net: 1446 },
        recent: { gross: 551, refunds: 105, net: 446 }, trend: [] }],
    }}
    recentActivity={{ studios: [], users: [], payments: [], reviews: [], customConnections: [], customConnectionsStats: [] }}
  />);
  expect(screen.getByRole('link', { name: /Verified Studios/ })).toHaveAttribute('href', '/admin/studios?filter=verified');
  expect(screen.getByRole('link', { name: /Featured Studios/ })).toHaveAttribute('href', '/admin/studios?filter=featured');
  expect(screen.getByText(/8 active.*5 visible, 3 hidden/)).toBeInTheDocument();
  expect(screen.getByText('Net £14.46')).toBeInTheDocument();
  expect(screen.getByText('Net £4.46')).toBeInTheDocument();
  expect(screen.getByText(/Gross £5\.51.*Refunds £1\.05/)).toBeInTheDocument();
});

it('labels the sandbox numeric inputs', () => {
  render(<AdminSandbox />);
  expect(screen.getByRole('spinbutton', { name: 'Profile completion (%)' })).toBeInTheDocument();
  expect(screen.getByRole('spinbutton', { name: /Featured slots remaining/ })).toBeInTheDocument();
});

it('retains waitlist filters across pages and prevents actions on stale rows after a failed refresh', async () => {
  const entry = { id: 'fixture', name: 'Test', email: 'fixture@example.invalid', type: 'FEATURED' as const, created_at: new Date(0) };
  const first = { entries: [entry], pagination: { page: 1, totalPages: 2, total: 51 } };
  jest.mocked(readWaitlist).mockResolvedValueOnce(first).mockRejectedValueOnce(new Error('unavailable'))
    .mockResolvedValueOnce({ entries: [{ ...entry, id: 'last', name: 'Test last' }], pagination: { ...first.pagination, page: 2 } });
  render(<WaitlistTable initial={first} />);
  expect(readWaitlist).not.toHaveBeenCalled();
  fireEvent.change(screen.getByRole('textbox', { name: 'Search waitlist entries' }), { target: { value: 'test' } });
  fireEvent.change(screen.getByRole('combobox', { name: 'Filter waitlist by type' }), { target: { value: 'FEATURED' } });
  const next = screen.getByRole('button', { name: 'Next' });
  await waitFor(() => expect(next).toBeEnabled());
  expect(readWaitlist).toHaveBeenCalledWith({ search: 'test', type: 'FEATURED', page: 1 });
  fireEvent.click(next);
  expect(await screen.findByRole('alert')).toHaveTextContent('Previous results are shown');
  expect(screen.getByRole('button', { name: 'Delete' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  await screen.findByText(/Page 2 of 2/);
  expect(readWaitlist).toHaveBeenLastCalledWith({ search: 'test', type: 'FEATURED', page: 2 });
  expect(screen.getByRole('heading', { name: 'Test last' })).toBeInTheDocument();
});

it('associates reservation labels, retains the applied search when paging and resets on status change', async () => {
  global.fetch = jest.fn(async (url: string) => response({
    users: [], stats: {}, pagination: { total: 51, totalPages: 2, page: Number(new URL(url, 'http://localhost').searchParams.get('page')) },
  })) as jest.Mock;
  render(<Reservations />);
  fireEvent.change(screen.getByRole('textbox', { name: 'Search by Email or Username' }), { target: { value: 'fixture' } });
  fireEvent.click(screen.getByRole('button', { name: 'Search reservations' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Next' }));
  await screen.findByText(/Page 2 of 2/);
  expect(fetch).toHaveBeenLastCalledWith('/api/admin/reservations?page=2&search=fixture', expect.anything());
  fireEvent.change(screen.getByRole('combobox', { name: 'Status' }), { target: { value: 'EXPIRED' } });
  await screen.findByText(/Page 1 of 2/);
  expect(fetch).toHaveBeenLastCalledWith('/api/admin/reservations?page=1&search=fixture&status=EXPIRED', expect.anything());
});

it('names template select and remove controls by row', () => {
  render(<NewTemplate />);
  expect(screen.getByRole('combobox', { name: 'Layout' })).toBeInTheDocument();
  expect(screen.getByRole('combobox', { name: 'Variable type 1' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Remove variable 1' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Add Paragraph/ }));
  expect(screen.getByRole('button', { name: 'Remove body paragraph 2' })).toBeInTheDocument();
});

it('shows the template repair warning without hiding available templates', async () => {
  global.fetch = jest.fn().mockResolvedValue(response({
    templates: [{ key: 'valid', name: 'Available fixture', layout: 'STANDARD' }], invalidTemplateKeys: ['needs-repair'],
    campaigns: [], sentToday: 0, optInUsers: 0,
  }));
  render(<Emails />);
  expect(await screen.findByRole('alert')).toHaveTextContent(/repair.*needs-repair/);
  fireEvent.click(screen.getByRole('button', { name: 'Templates (1)' }));
  expect(screen.getByText('Available fixture')).toBeInTheDocument();
});

it.each(['verified', 'featured'])('carries dashboard %s filters through the list controller', async filter => {
  global.fetch = jest.fn().mockResolvedValue(response({ studios: [], pagination: { total: 0 } }));
  const query = { search: '', status: 'all', sortBy: 'updated_at', sortOrder: 'desc' as const, filter };
  const { result } = renderHook(() => useAdminStudioList(query));
  await waitFor(() => expect(result.current.pending).toBe(false));
  expect(fetch).toHaveBeenCalledWith(expect.stringContaining(`filter=${filter}`), expect.anything());
});

it('closes the mobile dropdown at the tablet breakpoint and restores focus on desktop Escape', () => {
  const width = window.innerWidth;
  try {
    window.innerWidth = 375;
    render(<AdminTabs activeTab="overview" />);
    const mobile = screen.getByRole('button', { name: 'Admin pages' });
    fireEvent.click(mobile);
    expect(mobile).toHaveAttribute('aria-expanded', 'true');
    window.innerWidth = 768;
    fireEvent(window, new Event('resize'));
    expect(mobile).toHaveAttribute('aria-expanded', 'false');
    const desktop = screen.getByRole('button', { name: 'More admin pages' });
    fireEvent.click(desktop);
    expect(screen.getByRole('link', { name: "What's New" })).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(desktop).toHaveFocus();
    expect(desktop).toHaveAttribute('aria-expanded', 'false');
  } finally { window.innerWidth = width; }
});

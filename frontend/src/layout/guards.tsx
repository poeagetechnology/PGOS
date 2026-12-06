import { Navigate, Outlet } from 'react-router-dom';
import { Spinner } from '../components/ui';
import { useAuth } from '../lib/auth';

export function RequireAuth() {
  const { status } = useAuth();
  if (status === 'loading') return <Spinner label="Restoring session…" />;
  if (status === 'anon') return <Navigate to="/login" replace />;
  return <Outlet />;
}

/** UI-level gate only; the API enforces the same permission on every request. */
export function RequirePerm({ perm, org, children }: { perm: string; org?: boolean; children: React.ReactNode }) {
  const { can, canOrg, membership } = useAuth();
  const ok = org ? canOrg(perm) : perm === '' || can(perm);
  if (!org && !membership) {
    return <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-slate-600 dark:border-slate-800 dark:bg-slate-900">You are not assigned to any company yet. Ask an administrator for access.</div>;
  }
  if (!ok) return <div role="alert" className="rounded-xl border border-slate-200 bg-white p-8 text-center text-slate-600 dark:border-slate-800 dark:bg-slate-900">You do not have permission to view this page.</div>;
  return <>{children}</>;
}

export function HomeRedirect() {
  const { can, canOrg } = useAuth();
  if (can('dashboard:read')) return <Navigate to="/dashboard" replace />;
  if (can('lead:read')) return <Navigate to="/leads" replace />;
  if (canOrg('group:read')) return <Navigate to="/group" replace />;
  if (can('customer:read')) return <Navigate to="/customers" replace />;
  if (can('calendar:read')) return <Navigate to="/calendar" replace />;
  return <RequirePerm perm="dashboard:read">{null}</RequirePerm>;
}

import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AuthPayload, Membership, login as apiLogin, logoutRequest, refreshSession, setAccessToken, setCompanyId, setSessionLostHandler } from './api';

interface AuthState {
  status: 'loading' | 'anon' | 'authed';
  user: AuthPayload['user'] | null;
  memberships: Membership[];
  orgPermissions: string[];
  membership: Membership | null;
  companyId: string | null;
  switchCompany: (id: string) => void;
  /** Permission in the currently selected company. */
  can: (perm: string) => boolean;
  /** Permission held through an org-wide role (Super Admin / Group Admin). */
  canOrg: (perm: string) => boolean;
  signIn: (email: string, password: string) => Promise<void>;
  /** Re-read memberships (e.g. after creating a company). */
  reload: () => Promise<void>;
  signOut: () => Promise<void>;
}

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [status, setStatus] = useState<AuthState['status']>('loading');
  const [profile, setProfile] = useState<AuthPayload | null>(null);
  const [companyId, setCompany] = useState<string | null>(localStorage.getItem('pg_company'));

  const apply = useCallback((p: AuthPayload) => {
    setProfile(p);
    setAccessToken(p.accessToken);
    const saved = localStorage.getItem('pg_company');
    const next = p.memberships.find((m) => m.company.id === saved)?.company.id ?? p.memberships[0]?.company.id ?? null;
    setCompanyId(next);
    setCompany(next);
    setStatus('authed');
  }, []);

  const clear = useCallback(() => {
    setProfile(null);
    setStatus('anon');
    qc.clear();
  }, [qc]);

  useEffect(() => {
    setSessionLostHandler(clear);
    refreshSession().then((p) => (p ? apply(p) : setStatus('anon')));
  }, [apply, clear]);

  const value = useMemo<AuthState>(() => {
    const membership = profile?.memberships.find((m) => m.company.id === companyId) ?? null;
    return {
      status,
      user: profile?.user ?? null,
      memberships: profile?.memberships ?? [],
      orgPermissions: profile?.orgPermissions ?? [],
      membership,
      companyId,
      switchCompany: (id) => {
        setCompanyId(id);
        setCompany(id);
      },
      can: (perm) => !!membership?.permissions.includes(perm),
      canOrg: (perm) => !!profile?.orgPermissions.includes(perm),
      signIn: async (email, password) => apply(await apiLogin(email, password)),
      reload: async () => {
        const p = await refreshSession();
        if (p) apply(p);
      },
      signOut: async () => {
        await logoutRequest();
        clear();
      },
    };
  }, [status, profile, companyId, apply, clear]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth must be used inside AuthProvider');
  return v;
}

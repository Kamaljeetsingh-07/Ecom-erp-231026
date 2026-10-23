'use client';
import { ModulePermissions, normalizeStoredModulePermissions } from './module-permissions';

import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  ReactNode,
} from 'react';
import { supabase, type Company, type UserRole } from './supabase';

type CompanyAccess = {
  company_id: string;
  company_name: string;
  company_code: string;
  role: UserRole;
  can_switch_company: boolean;
  modulePermissions: ModulePermissions | null;
};

type Session = {
  userId: string;
  email: string;
  fullName: string;
  companyId: string;
  companyName: string;
  companyCode: string;
  role: string; // primary role
  roles: string[]; // all assigned roles (split from DB)
  canSwitch: boolean;
  availableCompanies: CompanyAccess[];
  modulePermissions: ModulePermissions | null;
};

type AppContextValue = {
  session: Session | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signUp: (email: string, password: string, fullName: string) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
  switchCompany: (companyId: string) => void;
  currentCompanyId: string | null;
  currentRole: string | null;
  currentRoles: string[];
};

const AppContext = createContext<AppContextValue | undefined>(undefined);

const STORAGE_KEY = 'erp_active_company_id';

export function AppProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  const buildSession = useCallback(
    async (email: string, userId: string, preferredCompanyId?: string): Promise<Session | null> => {
      const { data: appUser } = await supabase
        .from('app_users')
        .select('id, full_name, email')
        .eq('email', email)
        .maybeSingle();

      if (!appUser) return null;

      const { data: accessRows } = await supabase
        .from('user_company_access')
        .select(`
          company_id,
          role,
          can_switch_company,
          module_permissions,
          companies:company_id (name, code)
        `)
        .eq('user_id', appUser.id)
        .execute();

      if (!accessRows || accessRows.length === 0) return null;

      const availableCompanies: CompanyAccess[] = accessRows.map((r: any) => ({
        company_id: r.company_id,
        company_name: r.companies?.name ?? '',
        company_code: r.companies?.code ?? '',
        role: r.role, // comma-separated roles stored in DB
        can_switch_company: Boolean(r.can_switch_company),
        modulePermissions: normalizeStoredModulePermissions(r.module_permissions),
      }));

      // Determine active company
      const storedCompanyId = typeof window !== 'undefined'
        ? localStorage.getItem(STORAGE_KEY)
        : null;
      const activeAccess =
        availableCompanies.find((c) => c.company_id === preferredCompanyId) ??
        availableCompanies.find((c) => c.company_id === storedCompanyId) ??
        availableCompanies[0];

      const roles = (activeAccess.role || '').split(',').map((s: string) => s.trim()).filter(Boolean);
      return {
        userId: appUser.id,
        email: appUser.email,
        fullName: appUser.full_name ?? email,
        companyId: activeAccess.company_id,
        companyName: activeAccess.company_name,
        companyCode: activeAccess.company_code,
        role: roles[0] ?? '',
        roles,
        canSwitch: activeAccess.can_switch_company,
        modulePermissions: activeAccess.modulePermissions,
        availableCompanies,
      };
    },
    []
  );

  useEffect(() => {
    let isMounted = true;

    const initialize = async () => {
      const { data: { session: supaSession } } = await supabase.auth.getSession();
      if (isMounted && supaSession?.user?.email) {
        const built = await buildSession(supaSession.user.email, supaSession.user.id);
        if (built && isMounted) setSession(built);
      }
      if (isMounted) setLoading(false);
    };

    void initialize();

    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      async (event, supaSession) => {
        if (event === 'SIGNED_OUT' || !supaSession?.user?.email) {
          setSession(null);
          return;
        }
        if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') {
          const built = await buildSession(supaSession.user.email, supaSession.user.id);
          if (built) setSession(built);
        }
      }
    );

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, [buildSession]);

  const signIn = useCallback(
    async (email: string, password: string) => {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) return { error: error.message };
      // onAuthStateChange will fire and build the session
      return { error: null };
    },
    []
  );

  const signUp = useCallback(
    async (email: string, password: string, fullName: string) => {
      const { error } = await supabase.auth.signUp({ email, password, fullName });
      if (error) return { error: error.message };

      return { error: null };
    },
    []
  );

  const signOut = useCallback(async () => {
    const { error } = await supabase.auth.signOut();
    if (error) throw new Error(error.message);
    setSession(null);
    if (typeof window !== 'undefined') localStorage.removeItem(STORAGE_KEY);
  }, []);

  const switchCompany = useCallback(
    (companyId: string) => {
      if (!session || !session.canSwitch) return;
      const target = session.availableCompanies.find((c) => c.company_id === companyId);
      if (!target) return;
      const roles = (target.role || '').split(',').map((s: string) => s.trim()).filter(Boolean);
      const updated: Session = {
        ...session,
        companyId: target.company_id,
        companyName: target.company_name,
        companyCode: target.company_code,
        role: roles[0] ?? '',
        roles,
        canSwitch: target.can_switch_company,
        modulePermissions: target.modulePermissions,
      };
      setSession(updated);
      if (typeof window !== 'undefined') localStorage.setItem(STORAGE_KEY, companyId);
    },
    [session]
  );

  return (
    <AppContext.Provider
      value={{
        session,
        loading,
        signIn,
        signUp,
        signOut,
        switchCompany,
          currentCompanyId: session?.companyId ?? null,
          currentRole: session?.role ?? null,
          currentRoles: session?.roles ?? [],
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used within AppProvider');
  return ctx;
}

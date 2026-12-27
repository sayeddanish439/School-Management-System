import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { auth, logOut, signInWithGoogle } from '../lib/firebase.ts';
import type { AuthUserProfile, PermissionKey, RoleKey } from '../shared/types.ts';

interface AuthContextValue {
  firebaseUser: User | null;
  profile: AuthUserProfile | null;
  isRealSuperAdmin: boolean;
  loading: boolean;
  error: string | null;
  activeRole: RoleKey | null;
  activeSchoolId: number | null;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
  switchRole: (role: RoleKey) => void;
  switchSchool: (schoolId: number) => void;
  refreshProfile: () => Promise<void>;
  apiFetch: <T = unknown>(path: string, init?: RequestInit) => Promise<T>;
  hasPermission: (perm: PermissionKey) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<AuthUserProfile | null>(null);
  const [isRealSuperAdmin, setIsRealSuperAdmin] = useState(false);
  const [activeRole, setActiveRole] = useState<RoleKey | null>(null);
  const [activeSchoolId, setActiveSchoolId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const apiFetch = useCallback(
    async <T = unknown>(path: string, init: RequestInit = {}): Promise<T> => {
      await auth.authStateReady();
      const user = auth.currentUser;
      if (!user) {
        throw new Error('Please sign in to continue.');
      }
      const token = await user.getIdToken();
      const headers = new Headers(init.headers);
      headers.set('Authorization', `Bearer ${token}`);
      if (activeRole) {
        headers.set('X-Active-Role', activeRole);
      }
      if (activeSchoolId) {
        headers.set('X-School-Id', String(activeSchoolId));
      }
      if (typeof init.body === 'string' && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }
      const res = await fetch(path, { ...init, headers });
      const text = await res.text();
      let payload: unknown = null;
      try {
        payload = text ? JSON.parse(text) : null;
      } catch {
        payload = { error: text || 'Unexpected server response.' };
      }
      if (!res.ok) {
        const msg =
          payload && typeof payload === 'object' && 'error' in payload
            ? String((payload as { error: unknown }).error)
            : `Request failed (${res.status})`;
        throw new Error(msg);
      }
      return payload as T;
    },
    [activeRole, activeSchoolId],
  );

  const loadProfile = useCallback(
    async (user: User, roleOverride?: RoleKey | null, schoolOverride?: number | null) => {
      setError(null);
      try {
        const token = await user.getIdToken();
        const headers = new Headers({ Authorization: `Bearer ${token}` });
        if (roleOverride) headers.set('X-Active-Role', roleOverride);
        if (schoolOverride) headers.set('X-School-Id', String(schoolOverride));
        const res = await fetch('/api/me', { headers });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error ?? 'Failed to load account profile.');
        }
        setProfile(data.user);
        setIsRealSuperAdmin(Boolean(data.isRealSuperAdmin));
        setActiveRole(data.user.activeRole);
        setActiveSchoolId(data.user.schoolId);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load profile.');
      }
    },
    [],
  );

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (user) {
        await loadProfile(user, null, null);
      } else {
        setProfile(null);
        setIsRealSuperAdmin(false);
        setActiveRole(null);
        setActiveSchoolId(null);
      }
      setLoading(false);
    });
    return () => unsub();
  }, [loadProfile]);

  const signIn = async () => {
    setError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in was cancelled or failed.');
    }
  };

  const signOut = async () => {
    await logOut();
    setProfile(null);
    setActiveRole(null);
    setActiveSchoolId(null);
  };

  const switchRole = (role: RoleKey) => {
    if (!firebaseUser) return;
    setActiveRole(role);
    void loadProfile(firebaseUser, role, activeSchoolId);
  };

  const switchSchool = (schoolId: number) => {
    if (!firebaseUser) return;
    setActiveSchoolId(schoolId);
    void loadProfile(firebaseUser, activeRole, schoolId);
  };

  const refreshProfile = async () => {
    if (!firebaseUser) return;
    await loadProfile(firebaseUser, activeRole, activeSchoolId);
  };

  const hasPermission = (perm: PermissionKey) => {
    return Boolean(profile?.permissions.includes(perm));
  };

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        profile,
        isRealSuperAdmin,
        loading,
        error,
        activeRole,
        activeSchoolId,
        signIn,
        signOut,
        switchRole,
        switchSchool,
        refreshProfile,
        apiFetch,
        hasPermission,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

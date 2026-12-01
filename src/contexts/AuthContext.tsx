import React, { createContext, useCallback, useContext, useState } from 'react';
import { api } from '../lib/api.ts';
import type { UserProfile } from '../types/inventory.ts';

export interface AuthUser {
  id: number;
  username: string;
  email: string;
}

interface AuthContextValue {
  user: AuthUser | null;
  profile: UserProfile | null;
  authModalOpen: boolean;
  openAuthModal: () => void;
  closeAuthModal: () => void;
  login: (email: string, password: string) => Promise<void>;
  register: (username: string, email: string, password: string) => Promise<void>;
  signOut: () => void;
  getToken: () => Promise<string | null>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const openAuthModal = useCallback(() => setAuthModalOpen(true), []);
  const closeAuthModal = useCallback(() => setAuthModalOpen(false), []);

  const login = useCallback(async (email: string, password: string) => {
    const tokenRes = await api.authLogin({ email, password });
    const me = await api.authMe(tokenRes.access_token);
    setAccessToken(tokenRes.access_token);
    setUser({ id: me.id, username: me.username, email: me.email });
    setProfile({
      id: me.id,
      username: me.username,
      email: me.email,
      is_active: true,
    });
    setAuthModalOpen(false);
  }, []);

  const register = useCallback(
    async (username: string, email: string, password: string) => {
      await api.authRegister({ username, email, password });
      await login(email, password);
    },
    [login]
  );

  const signOut = useCallback(() => {
    setAccessToken(null);
    setUser(null);
    setProfile(null);
  }, []);

  const getToken = useCallback(async () => accessToken, [accessToken]);

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        authModalOpen,
        openAuthModal,
        closeAuthModal,
        login,
        register,
        signOut,
        getToken,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}

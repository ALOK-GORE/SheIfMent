import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import { auth, googleAuthProvider } from '../lib/firebase.ts';
import { api, IS_FASTAPI_MODE } from '../lib/api.ts';
import type { UserProfile } from '../types/inventory.ts';

const FASTAPI_TOKEN_KEY = 'sheifment_access_token';

export interface AuthUser {
  email: string;
  username?: string;
}

interface AuthContextValue {
  user: AuthUser | null;
  profile: UserProfile | null;
  loading: boolean;
  authError: string | null;
  authMode: 'firebase' | 'fastapi';
  authModalOpen: boolean;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
  getToken: () => Promise<string | null>;
  loginWithFastApi: (email: string, password: string) => Promise<void>;
  registerWithFastApi: (username: string, email: string, password: string) => Promise<void>;
  closeAuthModal: () => void;
  clearAuthError: () => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [fastApiToken, setFastApiToken] = useState<string | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);

  const authMode = IS_FASTAPI_MODE ? 'fastapi' : 'firebase';

  const syncFirebaseProfile = useCallback(async (firebaseUser: FirebaseUser) => {
    try {
      const token = await firebaseUser.getIdToken();
      const res = await fetch('/api/auth/me', {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      if (res.ok) {
        const data = (await res.json()) as UserProfile;
        setProfile(data);
      }
    } catch {
      // Keep Firebase user even if profile sync fails momentarily
    }
  }, []);

  useEffect(() => {
    if (IS_FASTAPI_MODE) {
      let active = true;
      const savedToken = window.sessionStorage.getItem(FASTAPI_TOKEN_KEY);
      if (!savedToken) {
        setLoading(false);
        return;
      }

      api
        .authMe(savedToken)
        .then((me) => {
          if (!active) return;
          setFastApiToken(savedToken);
          setUser({ email: me.email, username: me.username });
        })
        .catch(() => {
          if (!active) return;
          window.sessionStorage.removeItem(FASTAPI_TOKEN_KEY);
          setFastApiToken(null);
          setUser(null);
        })
        .finally(() => {
          if (active) setLoading(false);
        });

      return () => {
        active = false;
      };
    }

    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      if (nextUser && nextUser.email) {
        setUser({ email: nextUser.email, username: nextUser.displayName ?? undefined });
        await syncFirebaseProfile(nextUser);
      } else {
        setUser(null);
        setProfile(null);
      }
      setLoading(false);
    });
    return () => unsubscribe();
  }, [syncFirebaseProfile]);

  const signIn = useCallback(async () => {
    setAuthError(null);
    if (IS_FASTAPI_MODE) {
      setAuthModalOpen(true);
      return;
    }

    try {
      const credential = await signInWithPopup(auth, googleAuthProvider);
      if (credential.user) {
        await syncFirebaseProfile(credential.user);
      }
    } catch (error) {
      const message =
        error instanceof Error && error.message.includes('popup-closed-by-user')
          ? 'Sign-in was canceled.'
          : 'Could not complete Google Sign-In. Please try again.';
      setAuthError(message);
    }
  }, [syncFirebaseProfile]);

  const loginWithFastApi = useCallback(async (email: string, password: string) => {
    const tokenRes = await api.authLogin({ email, password });
    const me = await api.authMe(tokenRes.access_token);
    window.sessionStorage.setItem(FASTAPI_TOKEN_KEY, tokenRes.access_token);
    setFastApiToken(tokenRes.access_token);
    setUser({ email: me.email, username: me.username });
    setAuthError(null);
    setAuthModalOpen(false);
  }, []);

  const registerWithFastApi = useCallback(
    async (username: string, email: string, password: string) => {
      await api.authRegister({ username, email, password });
      await loginWithFastApi(email, password);
    },
    [loginWithFastApi]
  );

  const signOut = useCallback(async () => {
    setAuthError(null);
    if (IS_FASTAPI_MODE) {
      window.sessionStorage.removeItem(FASTAPI_TOKEN_KEY);
      setFastApiToken(null);
      setUser(null);
      setProfile(null);
      return;
    }

    try {
      await firebaseSignOut(auth);
      setUser(null);
      setProfile(null);
    } catch {
      setAuthError('Failed to sign out. Please try again.');
    }
  }, []);

  const getToken = useCallback(async () => {
    if (IS_FASTAPI_MODE) {
      return fastApiToken ?? window.sessionStorage.getItem(FASTAPI_TOKEN_KEY);
    }
    if (!auth.currentUser) return null;
    return auth.currentUser.getIdToken();
  }, [fastApiToken]);

  const closeAuthModal = useCallback(() => setAuthModalOpen(false), []);
  const clearAuthError = useCallback(() => setAuthError(null), []);

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        loading,
        authError,
        authMode,
        authModalOpen,
        signIn,
        signOut,
        getToken,
        loginWithFastApi,
        registerWithFastApi,
        closeAuthModal,
        clearAuthError,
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

import React, { createContext, useCallback, useContext, useState } from 'react';
import { apiRequest, setAuthToken } from '../services/apiClient.ts';
import type { User } from '../types/bi.ts';

interface AuthContextValue {
  user: User | null;
  isAuthenticated: boolean;
  activeDatasetId: number | null;
  setActiveDatasetId: (id: number | null) => void;
  login: (email: string, password: string) => Promise<void>;
  register: (params: {
    name: string;
    email: string;
    password: string;
    organization: string;
  }) => Promise<void>;
  loginDemo: () => Promise<void>;
  logout: () => void;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [activeDatasetId, setActiveDatasetId] = useState<number | null>(null);

  const login = useCallback(async (email: string, password: string) => {
    const res = await apiRequest<{ token: string; user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    setAuthToken(res.token);
    setUser(res.user);
    setActiveDatasetId(null);
  }, []);

  const register = useCallback(
    async (params: { name: string; email: string; password: string; organization: string }) => {
      const res = await apiRequest<{ token: string; user: User }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify(params),
      });
      setAuthToken(res.token);
      setUser(res.user);
      setActiveDatasetId(null);
    },
    []
  );

  const loginDemo = useCallback(async () => {
    const res = await apiRequest<{ token: string; user: User }>('/api/auth/demo', {
      method: 'POST',
    });
    setAuthToken(res.token);
    setUser(res.user);
    setActiveDatasetId(null);
  }, []);

  const logout = useCallback(() => {
    setAuthToken(null);
    setUser(null);
    setActiveDatasetId(null);
  }, []);

  const refreshProfile = useCallback(async () => {
    const res = await apiRequest<{ user: User }>('/api/auth/me');
    setUser(res.user);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: Boolean(user),
        activeDatasetId,
        setActiveDatasetId,
        login,
        register,
        loginDemo,
        logout,
        refreshProfile,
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

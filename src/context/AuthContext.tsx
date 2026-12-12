import React, { createContext, useContext, useState, useEffect } from 'react';
import { User, Organization } from '../types.ts';

interface AuthContextType {
  user: User | null;
  organization: Organization | null;
  token: string | null;
  loading: boolean;
  login: (username: string, password: string, totpCode?: string) => Promise<{ success: boolean; requires2FA?: boolean; error?: string }>;
  logout: () => Promise<void>;
  quickLoginAs: (role: 'AGENT' | 'ORG_ADMIN' | 'SUPER_ADMIN') => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [organization, setOrganization] = useState<Organization | null>(null);
  const [token, setToken] = useState<string | null>(localStorage.getItem('agentflow_token'));
  const [loading, setLoading] = useState<boolean>(true);

  const fetchCurrentUser = async (authToken: string) => {
    try {
      const res = await fetch('/api/v1/auth/me', {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (res.ok) {
        const data = await res.json();
        setUser(data.user);
        setOrganization(data.organization);
      } else {
        localStorage.removeItem('agentflow_token');
        setToken(null);
        setUser(null);
      }
    } catch {
      localStorage.removeItem('agentflow_token');
      setToken(null);
      setUser(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (token) {
      fetchCurrentUser(token);
    } else {
      setLoading(false);
    }
  }, [token]);

  const login = async (username: string, password: string, totpCode?: string) => {
    try {
      const res = await fetch('/api/v1/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password, totpCode }),
      });
      const data = await res.json();
      if (!res.ok) {
        return { success: false, error: data.error?.message || 'Login failed' };
      }
      if (data.requires2FA) {
        return { success: false, requires2FA: true };
      }
      localStorage.setItem('agentflow_token', data.token);
      setToken(data.token);
      setUser(data.user);
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message || 'Network error' };
    }
  };

  const logout = async () => {
    if (token) {
      try {
        await fetch('/api/v1/auth/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        });
      } catch {}
    }
    localStorage.removeItem('agentflow_token');
    setToken(null);
    setUser(null);
  };

  const quickLoginAs = async (role: 'AGENT' | 'ORG_ADMIN' | 'SUPER_ADMIN') => {
    let username = 'agent.mwangi';
    let password = 'Agent@12345';
    if (role === 'ORG_ADMIN') {
      username = 'orgadmin';
      password = 'Admin@12345';
    } else if (role === 'SUPER_ADMIN') {
      username = 'superadmin';
      password = 'Admin@12345';
    }
    await login(username, password);
  };

  const refreshProfile = async () => {
    if (token) {
      await fetchCurrentUser(token);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        organization,
        token,
        loading,
        login,
        logout,
        quickLoginAs,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

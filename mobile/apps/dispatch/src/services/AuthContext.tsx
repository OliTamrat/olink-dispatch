import React, { createContext, useContext, useEffect, useState } from 'react';
import * as SecureStore from 'expo-secure-store';
import api, { setAuthExpiredHandler } from './api';
import type { TokenResponse } from '../types';

interface AuthState {
  isReady: boolean;
  isLoggedIn: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthState>({
  isReady: false,
  isLoggedIn: false,
  login: async () => {},
  logout: async () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [isReady, setIsReady] = useState(false);
  const [isLoggedIn, setIsLoggedIn] = useState(false);

  const logout = async () => {
    await SecureStore.deleteItemAsync('auth_token');
    await SecureStore.deleteItemAsync('carrier_id');
    await SecureStore.deleteItemAsync('user_role');
    setIsLoggedIn(false);
  };

  useEffect(() => {
    // A keychain read can fail (restored backup, missing entitlement). Treat that
    // as signed out; never leave the app on the startup spinner.
    SecureStore.getItemAsync('auth_token')
      .then((token) => setIsLoggedIn(!!token))
      .catch(() => setIsLoggedIn(false))
      .finally(() => setIsReady(true));

    // Register 401 handler so API interceptor can trigger logout
    setAuthExpiredHandler(() => {
      setIsLoggedIn(false);
    });
  }, []);

  const login = async (email: string, password: string) => {
    const body = `username=${encodeURIComponent(email)}&password=${encodeURIComponent(password)}`;

    const { data } = await api.post<TokenResponse>('/auth/token', body, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    });

    await SecureStore.setItemAsync('auth_token', data.access_token);
    await SecureStore.setItemAsync('carrier_id', data.carrier_id);
    await SecureStore.setItemAsync('user_role', data.role);

    setIsLoggedIn(true);
  };

  return (
    <AuthContext.Provider value={{ isReady, isLoggedIn, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}

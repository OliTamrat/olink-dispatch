/**
 * Global state store — Zustand.
 * Lightweight, no boilerplate, works with React Native.
 */

import { create } from 'zustand'

interface AuthState {
  isAuthenticated: boolean
  role: 'driver' | 'operator' | 'owner' | 'dispatcher' | null
  userName: string | null
  carrierName: string | null
  carrierId: string | null
  driverId: string | null
  setAuth: (data: {
    role: string
    userName?: string
    carrierName?: string
    carrierId?: string
    driverId?: string
  }) => void
  clearAuth: () => void
}

export const useAuthStore = create<AuthState>((set) => ({
  isAuthenticated: false,
  role: null,
  userName: null,
  carrierName: null,
  carrierId: null,
  driverId: null,
  setAuth: (data) =>
    set({
      isAuthenticated: true,
      role: data.role as AuthState['role'],
      userName: data.userName ?? null,
      carrierName: data.carrierName ?? null,
      carrierId: data.carrierId ?? null,
      driverId: data.driverId ?? null,
    }),
  clearAuth: () =>
    set({
      isAuthenticated: false,
      role: null,
      userName: null,
      carrierName: null,
      carrierId: null,
      driverId: null,
    }),
}))

interface UIState {
  isDark: boolean
  toggleTheme: () => void
  setDark: (dark: boolean) => void
}

export const useUIStore = create<UIState>((set) => ({
  isDark: false,
  toggleTheme: () => set((s) => ({ isDark: !s.isDark })),
  setDark: (dark) => set({ isDark: dark }),
}))

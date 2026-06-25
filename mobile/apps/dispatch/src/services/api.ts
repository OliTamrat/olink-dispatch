import axios from 'axios';
import * as SecureStore from 'expo-secure-store';
import { config } from '../constants/config';

// Shared logout callback — set by AuthContext so interceptor can trigger logout
let onAuthExpired: (() => void) | null = null;
export function setAuthExpiredHandler(handler: () => void) {
  onAuthExpired = handler;
}

const api = axios.create({
  baseURL: config.API_BASE_URL,
  timeout: 15000,
  headers: { 'Content-Type': 'application/json' },
});

api.interceptors.request.use(async (cfg) => {
  const token = await SecureStore.getItemAsync('auth_token');
  if (token) {
    cfg.headers.Authorization = `Bearer ${token}`;
  }
  return cfg;
});

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    if (error.response?.status === 401) {
      // Token expired or invalid — trigger full logout + redirect
      await SecureStore.deleteItemAsync('auth_token');
      await SecureStore.deleteItemAsync('carrier_id');
      await SecureStore.deleteItemAsync('user_role');
      onAuthExpired?.();
    }
    return Promise.reject(error);
  }
);

export default api;

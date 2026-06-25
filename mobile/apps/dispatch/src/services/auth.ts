import api from './api';
import type { UserProfile } from '../types';

export async function getMe(): Promise<UserProfile> {
  const { data } = await api.get<UserProfile>('/auth/me');
  return data;
}

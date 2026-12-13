import { useEffect, useState } from 'react';
import * as SecureStore from 'expo-secure-store';
import { getMe } from '../services/auth';

/**
 * This person's office role on the carrier (owner, dispatcher, driver_manager,
 * accountant, read_only). Starts from the role saved at sign-in so buttons
 * don't flicker, then asks the server, because an owner can change a role
 * after sign-in. The server still checks every change; this only hides
 * buttons someone can't use.
 */
export default function useMyRole(): string | null {
  const [role, setRole] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    SecureStore.getItemAsync('user_role').then((r) => { if (live && r) setRole((cur) => cur ?? r); }).catch(() => {});
    getMe()
      .then((me) => {
        if (!live || !me.role) return;
        setRole(me.role);
        SecureStore.setItemAsync('user_role', me.role).catch(() => {});
      })
      .catch(() => {});
    return () => { live = false; };
  }, []);
  return role;
}

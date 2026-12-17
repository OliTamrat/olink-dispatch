// Web stand-in for expo-secure-store: localStorage under an "ss:" prefix.
const k = (n) => 'ss:' + n;
export const AFTER_FIRST_UNLOCK = 0;
export const WHEN_UNLOCKED = 1;
export async function getItemAsync(n) { return window.localStorage.getItem(k(n)); }
export async function setItemAsync(n, v) { window.localStorage.setItem(k(n), String(v)); }
export async function deleteItemAsync(n) { window.localStorage.removeItem(k(n)); }
export function getItem(n) { return window.localStorage.getItem(k(n)); }
export function setItem(n, v) { window.localStorage.setItem(k(n), String(v)); }
export async function isAvailableAsync() { return true; }

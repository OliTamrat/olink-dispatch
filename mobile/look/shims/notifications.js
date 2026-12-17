// Web stand-in for expo-notifications: permission denied, no listeners fire.
export const AndroidImportance = { MAX: 5, HIGH: 4, DEFAULT: 3 };
export function setNotificationHandler() {}
export async function setNotificationChannelAsync() {}
export async function getPermissionsAsync() { return { status: 'denied', granted: false, canAskAgain: false }; }
export async function requestPermissionsAsync() { return { status: 'denied', granted: false, canAskAgain: false }; }
export async function getExpoPushTokenAsync() { return { data: 'ExponentPushToken[look]' }; }
const sub = { remove() {} };
export function addNotificationResponseReceivedListener() { return sub; }
export function addNotificationReceivedListener() { return sub; }
export async function getLastNotificationResponseAsync() { return null; }

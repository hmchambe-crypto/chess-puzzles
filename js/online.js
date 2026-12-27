// Talks to the online side of the app: login, games with friends, notifications.
// The Supabase library is only loaded once it's needed.

import { ONLINE } from './online-config.js';

export const available = Boolean(ONLINE.url);

const SESSION_KEY = 'chess-online-session';
let loading = null;
const authListeners = [];

function client() {
  loading ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = new URL('./vendor/supabase.js', import.meta.url).href;
    s.onload = () => {
      const c = window.supabase.createClient(ONLINE.url, ONLINE.key, {
        auth: { storageKey: SESSION_KEY, detectSessionInUrl: false },
      });
      // Listeners run a moment later, because the library can't be called from inside this one.
      c.auth.onAuthStateChange(() => setTimeout(() => authListeners.forEach((fn) => fn())));
      resolve(c);
    };
    s.onerror = () => { loading = null; reject(new Error('Could not load the online part of the app.')); };
    document.head.append(s);
  });
  return loading;
}

/** True if someone logged in on this device before (without loading anything). */
export function remembered() {
  try { return Boolean(localStorage.getItem(SESSION_KEY)); } catch { return false; }
}

/** Calls `fn` after someone logs in or out on this device. */
export function onAuth(fn) {
  authListeners.push(fn);
}

function friendly(error) {
  const msg = error?.message || String(error);
  if (!navigator.onLine || /fetch|network|load failed/i.test(msg)) return new Error("Can't reach the game server. Check your internet and try again.");
  if (error?.status === 429 || /rate limit/i.test(msg)) return new Error('Too many codes were sent. Wait a while and try again.');
  if (/expired|invalid.*token|token.*invalid/i.test(msg)) return new Error('That code is wrong or too old.');
  return new Error(msg);
}

// ---------- Login ----------

/**
 * The saved login, or null if nobody is logged in on this device. When a login is saved but can't be
 * checked right now (no connection, or the server stumbled), that is not "logged out": it throws,
 * so nobody is asked for a new code while the old login is still good.
 */
async function session() {
  const c = await client();
  const { data, error } = await c.auth.getSession();
  if (!data.session && error && remembered()) throw new Error("Can't reach the game server. Check your internet and try again.");
  return data.session;
}

/** The logged-in player's id, or null. */
export async function userId() {
  return (await session())?.user.id || null;
}

export async function sendCode(email) {
  const c = await client();
  const { error } = await c.auth.signInWithOtp({ email });
  if (error) throw friendly(error);
}

export async function checkCode(email, code) {
  const c = await client();
  const { error } = await c.auth.verifyOtp({ email, token: code, type: 'email' });
  if (error) throw friendly(error);
}

export async function logOut() {
  await stopNotifications().catch(() => {});
  const c = await client();
  await c.auth.signOut({ scope: 'local' });
}

// ---------- Games and friends ----------

/** Runs a database function (see supabase/migrations). */
export async function rpc(name, args) {
  const c = await client();
  const { data, error } = await c.rpc(name, args);
  if (error) throw friendly(error);
  return data;
}

/** Does something the other player should hear about (see supabase/functions/play). */
export async function act(action, args = {}) {
  const s = await session();
  if (!s) throw new Error('Log in first.');
  let res;
  try {
    res = await fetch(`${ONLINE.url}/functions/v1/play`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: ONLINE.key, Authorization: `Bearer ${s.access_token}` },
      body: JSON.stringify({ action, ...args }),
    });
  } catch (err) {
    throw friendly(err);
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body.error || 'Something went wrong. Try again.'), { rejected: res.status === 422 });
  return body;
}

/** Calls `fn` when a game or friend request changes. Returns a function that stops it. */
export async function watch(fn) {
  const c = await client();
  const channel = c.channel('friends')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'matches' }, fn)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'friendships' }, fn)
    .subscribe();
  return () => c.removeChannel(channel);
}

// ---------- Notifications ----------

export const canNotify = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

async function subscription() {
  const reg = await navigator.serviceWorker.getRegistration();
  return reg ? reg.pushManager.getSubscription() : null;
}

export async function notifying() {
  return canNotify && Notification.permission === 'granted' && Boolean(await subscription());
}

async function saveSubscription(sub) {
  const { endpoint, keys } = sub.toJSON();
  await rpc('save_push', { endpoint, p256dh: keys.p256dh, auth: keys.auth });
}

/** Call straight from a tap: iPadOS only shows the question then. */
export async function startNotifications() {
  const answer = await Notification.requestPermission();
  if (answer !== 'granted') throw new Error('Notifications are blocked. You can allow them in your device settings.');
  const { key } = await act('push_key');
  const raw = Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (ch) => ch.charCodeAt(0));
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: raw });
  await saveSubscription(sub);
}

/** Ties this device's notifications to whoever is logged in now. */
export async function keepNotifications() {
  if (await notifying()) await saveSubscription(await subscription());
}

export async function stopNotifications() {
  const sub = canNotify && await subscription();
  if (!sub) return;
  await rpc('remove_push', { endpoint: sub.endpoint }).catch(() => {});
  await sub.unsubscribe();
}

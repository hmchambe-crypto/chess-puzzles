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

// ---------- Signing in with Google or Apple ----------
//
// The player leaves for Google's or Apple's page and comes back to the app with a one-time code in
// the address (?code=…). The code is worthless without the secret kept on this device (PKCE), so
// it can pass through the address bar, or through the browser on the way back to the desktop app.

const PROVIDERS = ['google', 'apple'];
const PROVIDERS_KEY = 'chess-online-providers';
const SIGNIN_KEY = 'chess-online-signin';  // the secret of a sign-in that is under way
const SIGNIN_TIME = 15 * 60 * 1000;

/** Old desktop apps have no way back from the browser, so they keep to the emailed code. */
const canLeave = !window.desktop || Boolean(window.desktop.signIn);

function readProviders() {
  try { return JSON.parse(localStorage.getItem(PROVIDERS_KEY)) || []; } catch { return []; }
}

/**
 * Which of Google and Apple are switched on for the project (in the Supabase dashboard). A button
 * shows up by itself once its sign-in is set up there. Answers from what was seen last time.
 */
export function providers() {
  return canLeave ? readProviders().filter((p) => PROVIDERS.includes(p)) : [];
}

/** Asks the server which sign-ins are switched on. True if the answer changed. */
export async function loadProviders() {
  if (!canLeave) return false;
  const res = await fetch(`${ONLINE.url}/auth/v1/settings`, { headers: { apikey: ONLINE.key } });
  if (!res.ok) return false;
  const { external = {} } = await res.json();
  const now = PROVIDERS.filter((p) => external[p] === true);
  const changed = now.join() !== providers().join();
  localStorage.setItem(PROVIDERS_KEY, JSON.stringify(now));
  return changed;
}

const base64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/**
 * Sends the player to Google's or Apple's sign-in page. In a browser or the Home Screen app this
 * page is left, and the app starts again when they come back. The desktop app opens the computer's
 * browser instead (Google refuses to sign people in inside an app's own window) and stays open;
 * then this returns true.
 *
 * With `link`, the Google or Apple login is added to the account that is logged in now, whatever
 * its email address (Apple can hide the real one). Needs "manual linking" switched on for the project.
 */
export async function signInWith(provider, { link = false } = {}) {
  if (!PROVIDERS.includes(provider)) throw new Error('That sign-in is not set up.');
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(48)));
  const challenge = base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  const back = new URL('./', location.href);
  back.search = '';
  if (window.desktop) {
    // The browser can't hand the code to the app directly. It comes back through the web page,
    // which passes it to a door the desktop app holds open on this computer (see desktop/main.js).
    back.searchParams.set('to', 'desktop');
    back.searchParams.set('port', await window.desktop.signIn());
  }
  let url = new URL(`${ONLINE.url}/auth/v1/${link ? 'user/identities/authorize' : 'authorize'}`);
  url.search = new URLSearchParams({ provider, redirect_to: back.href, code_challenge: challenge, code_challenge_method: 's256' });
  if (link) url = await linkPage(url, provider);
  localStorage.setItem(SIGNIN_KEY, JSON.stringify({ verifier, at: Date.now(), link: link ? provider : undefined }));
  if (window.desktop) {
    window.open(url.href);
    return true;
  }
  location.assign(url.href);
  return false;
}

const NAMES = { google: 'Google', apple: 'Apple' };

/** Asks the server, as the logged-in player, for the page where the other login is added. */
async function linkPage(url, provider) {
  const s = await session();
  if (!s) throw new Error('Log in first.');
  url.searchParams.set('skip_http_redirect', 'true');
  let res;
  try {
    res = await fetch(url, { headers: { apikey: ONLINE.key, Authorization: `Bearer ${s.access_token}` } });
  } catch (err) {
    throw friendly(err);
  }
  const body = await res.json().catch(() => ({}));
  if (res.ok && body.url) return new URL(body.url);
  if (body.error_code === 'manual_linking_disabled' || /manual linking/i.test(body.msg || '')) throw new Error(`Connecting ${NAMES[provider]} to an account isn’t switched on yet.`);
  throw new Error(`Couldn’t connect ${NAMES[provider]}. Try again.`);
}

/** The ways the logged-in player can sign in to this account, such as ['email', 'google']. */
export async function linked() {
  const user = (await session())?.user;
  return [...new Set((user?.identities || []).map((i) => i.provider).concat(user?.app_metadata?.providers || []))];
}

/**
 * In the browser, on the way back to the desktop app: where to pass the code on to, or null.
 * Only ever an address on this computer.
 */
export function desktopHandoff(params) {
  if (params.get('to') !== 'desktop' || window.desktop) return null;
  const port = Number(params.get('port'));
  if (!Number.isInteger(port) || port < 1024 || port > 65535) return null;
  const to = new URL(`http://127.0.0.1:${port}/`);
  for (const key of ['code', 'error', 'error_code', 'error_description']) if (params.has(key)) to.searchParams.set(key, params.get(key));
  return to.href;
}

/** Is this the app starting again after a trip to Google's or Apple's page? */
export function returning(params) {
  return available && (params.has('code') || params.has('error_description')) && Boolean(localStorage.getItem(SIGNIN_KEY));
}

/** Finishes the sign-in with what came back in the address. */
export async function finishSignIn(params) {
  let started = null;
  try { started = JSON.parse(localStorage.getItem(SIGNIN_KEY)); } catch { /* treated as too old */ }
  localStorage.removeItem(SIGNIN_KEY);
  const code = params.get('code');
  const linking = NAMES[started?.link];
  if (!code) {
    if (linking && (params.get('error_code') === 'identity_already_exists' || /already linked/i.test(params.get('error_description') || ''))) {
      throw new Error(`That ${linking} login already has its own account here, so it can’t be connected to this one yet. Log out, sign in with ${linking}, and delete that account. Then log back in here and connect ${linking} again.`);
    }
    if (linking) throw new Error(`Couldn’t connect ${linking}. Nothing changed in your account. Try again.`);
    if (params.get('error') === 'access_denied') throw new Error('You left before signing in. Try again when you’re ready.');
    throw new Error(`Signing in didn’t work: ${params.get('error_description') || 'no reason was given'}. Try again, or use a code by email.`);
  }
  if (!started?.verifier || Date.now() - started.at > SIGNIN_TIME) throw new Error('That took too long. Try signing in again.');
  let res;
  try {
    res = await fetch(`${ONLINE.url}/auth/v1/token?grant_type=pkce`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: ONLINE.key },
      body: JSON.stringify({ auth_code: code, code_verifier: started.verifier }),
    });
  } catch (err) {
    throw friendly(err);
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.access_token) {
    // The same code can arrive twice (an iPhone sometimes loads the page again). The first one already signed in.
    if (!linking && await userId().catch(() => null)) return;
    throw new Error(linking ? `Couldn’t connect ${linking}. Nothing changed in your account. Try again.` : 'Signing in didn’t work. Try again, or use a code by email.');
  }
  const c = await client();
  const { error } = await c.auth.setSession({ access_token: body.access_token, refresh_token: body.refresh_token });
  if (error) throw friendly(error);
  return linking ? `${linking} is connected. You can sign in to this account with it from now on.` : '';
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

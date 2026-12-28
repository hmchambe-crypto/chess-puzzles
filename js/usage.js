// Counts how many people use the app, without knowing who they are.
//
// The first time the app opens on a device it makes up a random number, and
// at most once a day it sends that number with how the app was opened (in a
// browser, from the Home Screen, or as the Mac or Windows app) and whether an
// account is logged in. Nothing else is sent, and the server keeps no name,
// email or address with it (see supabase/migrations/*_usage.sql).
//
// The numbers can only be read by the app's owner, at the end of Settings.

import { ONLINE } from './online-config.js';
import * as online from './online.js';

const KEY = 'knight-sky-device';   // { id, day }: the random number, and the last day it was sent
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

const utcDay = () => new Date().toISOString().slice(0, 10);

function kind() {
  const os = globalThis.desktop?.platform;
  if (os === 'darwin') return 'mac';
  if (os === 'win32') return 'windows';
  return navigator.standalone || matchMedia('(display-mode: standalone)').matches ? 'home' : 'browser';
}

/** Tells the server this device opened the app today, once a day. Never gets in the way of the app. */
export function countVisit() {
  try {
    // Not while the app is being worked on or tested.
    if (!ONLINE.url || !navigator.onLine || !/^https:$/.test(location.protocol) || navigator.webdriver) return;
    const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
    const day = utcDay();
    if (saved.day === day) return;
    const id = saved.id || crypto.randomUUID();
    localStorage.setItem(KEY, JSON.stringify({ id, day: saved.day }));
    fetch(`${ONLINE.url}/rest/v1/rpc/seen`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: ONLINE.key, Authorization: `Bearer ${ONLINE.key}` },
      body: JSON.stringify({ device: id, kind: kind(), account: online.remembered() }),
      keepalive: true,
    }).then((res) => {
      if (res.ok) localStorage.setItem(KEY, JSON.stringify({ id, day }));
    }).catch(() => {});
  } catch {
    // No storage, or no connection: this device just isn't counted.
  }
}

/** Counts now, and again when the app comes back on a later day (Home Screen apps stay open for days). */
export function startCounting() {
  countVisit();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) countVisit(); });
}

// ---------- The owner's numbers ----------

const KIND_NAMES = { browser: 'In a browser', home: 'From the Home Screen', mac: 'Mac app', windows: 'Windows app' };

function statsHtml(s) {
  const top = Math.max(1, ...s.days.map((d) => d.n));
  const dayLabel = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const kinds = Object.keys(KIND_NAMES).filter((k) => s.kinds?.[k]);
  return `<h3>People using the app</h3>
    <div class="usage-nums">
      <div><b>${esc(s.today)}</b><small>Today</small></div>
      <div><b>${esc(s.week)}</b><small>Last 7 days</small></div>
      <div><b>${esc(s.month)}</b><small>Last 30 days</small></div>
    </div>
    <div class="usage-bars" role="img" aria-label="Devices each day for the last 30 days. The most in one day was ${esc(top)}.">
      ${s.days.map((d) => `<i style="height:${Math.round((d.n / top) * 100)}%" title="${esc(dayLabel(d.day))}: ${esc(d.n)}"${d.n ? '' : ' class="none"'}></i>`).join('')}
    </div>
    <div class="usage-axis"><small>${esc(dayLabel(s.days[0].day))}</small><small>Most in a day: ${esc(top)}</small><small>Today</small></div>
    <div class="row"><span>New in the last 7 days</span><b>${esc(s.new_week)}</b></div>
    <div class="row"><span>Accounts made, all time</span><b>${esc(s.accounts)}</b></div>
    ${kinds.map((k) => `<div class="row"><span>${KIND_NAMES[k]}</span><b>${esc(s.kinds[k])}</b></div>`).join('')}
    <p class="note">Only you see this. The numbers count devices that opened the app, so one person on an iPad and a phone counts twice. Days change at midnight UTC${s.since ? `, and counting began on ${esc(dayLabel(s.since))}` : ''}.</p>`;
}

/** Fills `el` with the numbers if the logged-in account owns the app; leaves it hidden for everyone else. */
export async function showStats(el) {
  if (!online.available || !online.remembered()) { el.hidden = true; return; }
  try {
    const stats = await online.rpc('usage_stats');
    el.hidden = !stats;
    if (stats) el.innerHTML = statsHtml(stats);
  } catch {
    // Offline, or the server doesn't have the function yet: keep whatever was shown before.
  }
}

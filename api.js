// The client's link to the laptop: install keys, the encrypted pointer, calls, the offline queue and caches.
const P = "ghar.";
export const store = {
  get(k, d = null) {
    try { const v = localStorage.getItem(P + k); return v === null ? d : JSON.parse(v); } catch { return d; }
  },
  set(k, v) { try { localStorage.setItem(P + k, JSON.stringify(v)); } catch { /* private mode: still works this session */ } },
  del(k) { try { localStorage.removeItem(P + k); } catch { /* fine */ } },
};

export class Offline extends Error {}

export function takeLink() {
  const h = new URLSearchParams(location.hash.slice(1));
  if (h.get("k") && h.get("p")) {
    if (store.get("k") !== h.get("k")) {
      // another person's link: nothing of the last one (its view, its days, its unsent taps) may carry over
      for (const name of ["me", "days", "hdays", "ref", "asks", "q", "htab"]) store.del(name);
    }
    store.set("k", h.get("k"));
    store.set("p", h.get("p"));
    store.set("base", null);
    history.replaceState(null, "", location.pathname + location.search);
  }
  try { navigator.storage?.persist?.(); } catch { /* fine */ }
  return !!(store.get("k") && store.get("p"));
}

const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4)), (c) => c.charCodeAt(0));

const TIMEOUT = 8000; // a stalled 2G line must fail fast, so the cached day stays usable

function timed(url, opts = {}) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), TIMEOUT);
  return fetch(url, { ...opts, signal: ac.signal }).finally(() => clearTimeout(t));
}

async function readPointer() {
  const r = await timed("ptr.json?t=" + Date.now(), { cache: "no-store" });
  const o = await r.json();
  const key = await crypto.subtle.importKey("raw", unb64(store.get("p")), "AES-GCM", false, ["decrypt"]);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(o.iv) }, key, unb64(o.ct));
  const url = new TextDecoder().decode(plain);
  store.set("base", url);
  return url;
}

async function raw(method, path, body) {
  let base = store.get("base");
  if (!base) base = await readPointer();
  return timed(base + path, {
    method,
    headers: { "X-Key": store.get("k"), "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
}

export async function call(method, path, body) {
  let res;
  try {
    res = await raw(method, path, body);
    if (res.status >= 500) throw new Error("down");
  } catch {
    try {
      store.set("base", null); // the laptop may have a new address: read the pointer again, once
      res = await raw(method, path, body);
    } catch {
      throw new Offline();
    }
  }
  if (res.status >= 500) throw new Offline();
  const ct = res.headers.get("Content-Type") || "";
  const data = ct.includes("json") ? await res.json().catch(() => null) : await res.blob();
  if (!res.ok) {
    const e = new Error((data && data.error) || String(res.status));
    e.status = res.status;
    e.body = data;
    throw e;
  }
  return data;
}

// ---- writes: sent now, or queued in order and sent later
const queue = () => store.get("q", []);

let flushing = null;

// One flush at a time: the boot, the online event, the timer and a new write all call this, and two loops
// over the same queue sent items twice and dropped others (final review, 7 Dec). Items leave by id.
export function flush() {
  if (!flushing) flushing = drain().finally(() => { flushing = null; });
  return flushing;
}

async function drain() {
  for (;;) {
    const item = queue()[0];
    if (!item) return true;
    try {
      await call(item.method, item.path, item.body);
    } catch (e) {
      if (e instanceof Offline) return false;
      // refused by the server (4xx): drop it so the queue can't jam
    }
    const q = queue();
    store.set("q", item.id ? q.filter((x) => x.id !== item.id) : q.slice(1));
  }
}

const qid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

let preview = false;
export const setPreview = (on) => { preview = !!on; };

export async function write(method, path, body) {
  if (preview) return { preview: true }; // a flatmate looking at her screen: nothing is sent or queued
  if (queue().length) {
    store.set("q", [...queue(), { id: qid(), method, path, body, ts: Date.now() }]);
    flush();
    return { queued: true };
  }
  try {
    return await call(method, path, body);
  } catch (e) {
    if (e instanceof Offline) {
      store.set("q", [...queue(), { id: qid(), method, path, body, ts: Date.now() }]);
      return { queued: true };
    }
    throw e;
  }
}

export const pending = () => queue().length;

// ---- reads, cached for offline
export function phoneToday() {
  return new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
}

export function phoneNow() {
  return new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(11, 16);
}

export async function cached(name, path) {
  try {
    const data = await call("GET", path);
    store.set(name, data);
    return { data, online: true };
  } catch (e) {
    if (e instanceof Offline) return { data: store.get(name), online: false };
    throw e;
  }
}

export function applyQueued(days) {
  // show queued ticks as done (or undone) straight away, and keep them through a reload
  // a day cached yesterday says "future"; once it is today on the phone, it is waiting for her "I'm here"
  for (const d of days || []) if (d.date === phoneToday() && d.state === "future") d.state = "pending";
  const ticks = {};
  for (const w of queue()) if (w.path === "/api/tick") ticks[w.body.key] = w.body.done;
  for (const d of days || []) for (const j of d.jobs) if (j.key in ticks) j.done = ticks[j.key];
  for (const w of queue()) {
    if (w.path === "/api/checkin") {
      const d = (days || []).find((x) => x.date === w.body.date);
      if (d) { d.state = "worked"; d.checkin = d.checkin || w.body.at; }
    }
  }
  return days;
}

setInterval(() => { if (queue().length) flush(); }, 60000);
addEventListener("online", () => flush());

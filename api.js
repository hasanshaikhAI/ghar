// The client's link to the laptop: install keys, the encrypted pointer, calls, the offline queue and caches.
const P = "ghar.";
export const store = {
  get(k, d = null) {
    try { const v = localStorage.getItem(P + k); return v === null ? d : JSON.parse(v); } catch { return d; }
  },
  set(k, v) { try { localStorage.setItem(P + k, JSON.stringify(v)); } catch { /* private mode: still works this session */ } },
};

export class Offline extends Error {}

export function takeLink() {
  const h = new URLSearchParams(location.hash.slice(1));
  if (h.get("k") && h.get("p")) {
    store.set("k", h.get("k"));
    store.set("p", h.get("p"));
    store.set("base", null);
    history.replaceState(null, "", location.pathname + location.search);
  }
  try { navigator.storage?.persist?.(); } catch { /* fine */ }
  return !!(store.get("k") && store.get("p"));
}

const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4)), (c) => c.charCodeAt(0));

async function readPointer() {
  const r = await fetch("ptr.json?t=" + Date.now(), { cache: "no-store" });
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
  return fetch(base + path, {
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

export async function flush() {
  let q = queue();
  while (q.length) {
    try {
      await call(q[0].method, q[0].path, q[0].body);
    } catch (e) {
      if (e instanceof Offline) return false;
      // refused by the server (4xx): drop it so the queue can't jam
    }
    q = queue();
    q.shift();
    store.set("q", q);
  }
  return true;
}

export async function write(method, path, body) {
  if (queue().length) {
    store.set("q", [...queue(), { method, path, body, ts: Date.now() }]);
    flush();
    return { queued: true };
  }
  try {
    return await call(method, path, body);
  } catch (e) {
    if (e instanceof Offline) {
      store.set("q", [...queue(), { method, path, body, ts: Date.now() }]);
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

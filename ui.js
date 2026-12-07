// Small DOM helpers, the read-aloud player, toasts, sheets and long-press.
export function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "class") n.className = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else if (k === "style") n.setAttribute("style", v);
    else n.setAttribute(k, v === true ? "" : v);
  }
  for (const c of kids.flat(Infinity)) if (c !== null && c !== undefined && c !== false) n.append(c.nodeType ? c : String(c));
  return n;
}

export function toast(text, ms = 2600) {
  const t = el("div", { class: "toast", role: "status" }, text);
  document.body.append(t);
  setTimeout(() => t.remove(), ms);
}

// Speech. She reads neither Hindi nor Bengali (7 Dec), so the app speaks: a made clip when there is one,
// else the phone's own Hindi or Bengali voice, else silence. A new say() cuts off the one before.
let audioIndex = null;
let playing = null;
let seq = 0;

async function index() {
  if (!audioIndex) {
    try { audioIndex = await (await fetch("audio/index.json")).json(); } catch { audioIndex = {}; }
  }
  return audioIndex;
}

async function playOne(text, lang, my) {
  const f = (await index())[`${lang}|${text}`];
  if (my !== seq) return;
  if (f) {
    playing = new Audio("audio/" + f);
    await new Promise((ok) => { playing.onended = ok; playing.onerror = ok; playing.play().catch(ok); setTimeout(ok, 60000); });
    return;
  }
  try {
    const voice = speechSynthesis.getVoices().find((v) => v.lang.toLowerCase().startsWith(lang));
    if (!voice) return;
    const u = new SpeechSynthesisUtterance(text);
    u.voice = voice;
    u.lang = voice.lang;
    u.rate = 0.9;
    await new Promise((ok) => { u.onend = ok; u.onerror = ok; speechSynthesis.speak(u); setTimeout(ok, 30000); });
  } catch { /* no voice on this phone */ }
}

export function say(parts, lang) {
  const list = parts.filter(Boolean);
  const my = ++seq;
  (window.__said = window.__said || []).push(...list);
  if (playing) playing.pause();
  try { speechSynthesis.cancel(); } catch { /* none */ }
  (async () => { for (const text of list) { if (my !== seq) return; await playOne(text, lang, my); } })();
}

export const speak = (text, lang) => say([text], lang);

export function sheet(...content) {
  const back = el("div", { class: "sheet-back", onclick: (e) => { if (e.target === back) back.remove(); } });
  const box = el("div", { class: "sheet", role: "dialog" }, ...content);
  back.append(box);
  document.body.append(back);
  return { close: () => back.remove(), box };
}

export function confirmSheet(question, yes, no) {
  return new Promise((resolve) => {
    const s = sheet(
      el("p", { class: "sheet-q" }, question),
      el("div", { class: "row-btns" },
        el("button", { class: "btn", onclick: () => { s.close(); resolve(true); } }, yes),
        el("button", { class: "btn o", onclick: () => { s.close(); resolve(false); } }, no)),
    );
  });
}

export function onLongPress(node, fn, ms = 650) {
  let timer = null;
  const start = () => { timer = setTimeout(() => { timer = null; fn(); }, ms); };
  const stop = () => { if (timer) clearTimeout(timer); timer = null; };
  node.addEventListener("pointerdown", start);
  for (const ev of ["pointerup", "pointerleave", "pointercancel", "pointermove"]) node.addEventListener(ev, stop);
  node.addEventListener("contextmenu", (e) => e.preventDefault());
}

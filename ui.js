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

let audioIndex = null;
let playing = null;
export async function speak(text, lang) {
  try {
    if (!audioIndex) audioIndex = await (await fetch("audio/index.json")).json();
    const f = audioIndex[`${lang}|${text}`];
    if (!f) return false;
    if (playing) playing.pause();
    playing = new Audio("audio/" + f);
    await playing.play();
    return true;
  } catch {
    return false;
  }
}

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

// Her side. Release 1: one screen, today's jobs. A meal job opens its dishes.
import { applyQueued, cached, phoneNow, phoneToday, store, write } from "./api.js";
import { confirmSheet, el, onLongPress, say, sheet, toast } from "./ui.js";
import { LANGS, dateLine, digits, t, weekday } from "./i18n.js";

const st = { me: null, lang: "hi", days: [], online: true, ref: null, audio: {}, speech: {} };
let root;

export async function start(r, me) {
  root = r;
  st.me = me;
  st.lang = store.get("lang", "hi");
  document.documentElement.lang = st.lang;
  st.days = applyQueued(store.get("days") || []);
  st.ref = store.get("ref");
  render();
  try { st.audio = await (await fetch("audio/index.json")).json(); render(); } catch { st.audio = {}; }
  try { st.speech = await (await fetch("speech.json")).json(); } catch { st.speech = {}; }
  await refresh();
  setInterval(refresh, 5 * 60 * 1000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
  addEventListener("online", refresh);
}

async function refresh() {
  const [d, rf] = await Promise.all([
    cached("days", `/api/days?from=${phoneToday()}&n=7`).catch(() => ({ data: store.get("days"), online: false })),
    cached("ref", "/api/ref").catch(() => ({ data: store.get("ref"), online: false })),
  ]);
  st.days = applyQueued(d.data || []);
  st.online = d.online;
  st.ref = rf.data || store.get("ref") || { ingredients: {}, units: {}, people: {} };
  render();
}

const L = () => st.lang;
const S = (k) => st.speech?.[k]?.[st.lang] || "";
const tx = (o) => (o ? o[L()] || o.en || "" : "");
const today = () => st.days.find((x) => x.date === phoneToday()) || null;
const person = (who) => tx(st.ref?.people?.[who]) || who;

function fmtQty(q, unit) {
  const frac = { 0.25: "¼", 0.5: "½", 0.75: "¾" };
  const whole = Math.floor(q);
  const rest = Math.round((q - whole) * 100) / 100;
  let s = (whole ? String(whole) : "") + (frac[rest] || (rest ? String(rest).slice(1) : ""));
  if (!s) s = "0";
  const u = tx(st.ref?.units?.[unit]);
  return digits(s, L()) + (u ? " " + u : "");
}

function setLang(l) {
  st.lang = l;
  store.set("lang", l);
  document.documentElement.lang = l;
  render();
  say([S("lang")], l);
}

function header(day) {
  const jobs = (day?.jobs || []).filter((j) => j.kind !== "info");
  const done = jobs.filter((j) => j.done).length;
  const subs = [dateLine(phoneToday(), L())];
  if (day?.checkin) subs.push(t("here_since", L(), { t: day.checkin }));
  return el("header", { class: "top" },
    el("div", { class: "top-row" },
      el("h1", {}, t("hello", L(), { name: tx(st.me.name) })),
      el("div", { class: "langs" }, LANGS.map(([k, label]) =>
        el("button", { class: k === L() ? "on" : "", onclick: () => setLang(k), "aria-label": label }, label)))),
    el("div", { class: "status" }, el("p", { class: "sub" }, subs.join(" · ")),
      el("button", { class: "help", "aria-label": "?", onclick: () => say([S("how")], L()) }, "🔊")),
    jobs.length ? el("div", { class: "prog" }, el("i", { style: `width:${Math.round((100 * done) / jobs.length)}%` })) : null,
    jobs.length ? el("p", { class: "sub" }, t("progress", L(), { done, total: jobs.length })) : null,
  );
}

function nowKey(jobs) {
  const now = phoneNow();
  let key = null;
  for (const j of jobs) if (j.kind !== "added" && j.kind !== "info" && !j.done && j.time && j.time <= now) key = j.key;
  return key;
}

function mealLine(day, meal) {
  const m = day?.meals?.[meal];
  if (!m || !m.dishes.length) return null;
  return m.dishes.map((x) => tx(x.name)).join(" · ");
}

function spoken(j) {
  return j.text.pending && L() !== "en" ? S("new_job") : tx(j.text);
}

function nextUndone(after) {
  const jobs = (today()?.jobs || []).filter((x) => x.kind !== "info");
  const i = jobs.indexOf(after);
  return jobs.slice(i + 1).find((x) => !x.done) || jobs.find((x) => !x.done) || null;
}

function hear(j, day, meal) {
  const parts = [spoken(j), j.text.pending ? null : tx(j.sub), j.details || null];
  const m = meal ? day?.meals?.[meal] : null;
  if (m?.dishes?.length) parts.push(S("food"), ...m.dishes.map((x) => tx(x.name)));
  say(parts, L());
}

function card(j, day, isNow) {
  const text = j.text.pending && L() !== "en" ? j.text.en : tx(j.text);
  const meal = (j.action || "").startsWith("meal:") ? j.action.slice(5) : null;
  const opens = meal || j.action === "ask";
  const flags = [];
  if (j.kind === "added") flags.push(el("p", { class: "flag" }, t("added_flag", L(), { name: person(j.by) })));
  if (j.rolled_from) flags.push(el("p", { class: "roll" }, t("left_from", L(), { day: weekday(j.rolled_from, L()) })));
  const sub = meal ? mealLine(day, meal) : tx(j.sub);
  const body = el("div", { class: "tx" },
    ...flags,
    j.time ? el("p", { class: "t" }, digits(j.time.replace(/^0/, ""), L()) + (isNow ? " · " + t("now", L()) : "")) : null,
    el("p", { class: "n", "data-k": j.id }, text),
    j.text.pending && L() !== "en" ? el("p", { class: "s" }, t("pending_text", L())) : null,
    j.details ? el("p", { class: "s" }, j.details) : null,
    sub ? el("p", { class: "s" }, sub) : null,
    opens ? el("p", { class: "more" }, meal ? "▶ " + t("watch", L()) + " · " + t("ingredients", L()) : "🎤 " + t("hold_speak", L())) : null,
  );
  const n = body.querySelector(".n");
  if (n) onLongPress(n, () => flagLine(j, text));
  const hasAudio = !!st.audio[`${L()}|${text}`];
  const cls = ["job", j.done && "done", isNow && "now", j.kind === "added" && "added", j.kind === "info" && "info", opens && "tap"].filter(Boolean).join(" ");
  // The whole card speaks (she can't read it); a meal or the ask also opens. Only the green tick marks it done.
  const open = () => {
    if (j.kind === "info") return say([text], L());
    hear(j, day, meal);
    if (meal) dishSheet(day, meal, text);
    else if (j.action === "ask") voiceSheet(j);
  };
  return el("div", { class: cls, onclick: open },
    el("div", { class: "ic", "aria-hidden": "true" }, j.icon || "•"),
    body,
    j.kind !== "info" && hasAudio ? el("span", { class: "spk", "aria-hidden": "true" }, "🔊") : null,
    j.kind !== "info" ? el("button", { class: "dn", "aria-label": t("done_btn", L()), onclick: (e) => { e.stopPropagation(); toggle(j); } },
      el("b", {}, "✓"), j.done ? null : el("small", {}, t("done_btn", L()))) : null,
  );
}

async function toggle(j) {
  if (j.done) {
    say([S("undo_q")], L());
    if (!(await confirmSheet(t("undo_q", L()), "✓ " + t("yes", L()), "✕ " + t("no", L())))) return;
  }
  j.done = !j.done;
  store.set("days", st.days);
  render();
  if (j.done) {
    const n = nextUndone(j);
    say([S("done"), ...(n ? [S("next"), spoken(n)] : [S("all_done")])], L());
  }
  try {
    await write("POST", "/api/tick", { key: j.key, done: j.done });
  } catch {
    j.done = !j.done;
    render();
  }
}

async function checkIn() {
  const d = today();
  const at = phoneNow();
  if (d) { d.state = "worked"; d.checkin = at; store.set("days", st.days); }
  render();
  const first = (d?.jobs || []).find((x) => x.kind !== "info" && !x.done);
  say([S("greet"), ...(first ? [S("first"), spoken(first)] : [])], L());
  await write("POST", "/api/checkin", { date: phoneToday(), at });
}

async function flagLine(j, text) {
  if (!(await confirmSheet(`“${text}” — ${t("reads_wrong", L())}`, t("tell_them", L()), t("no", L())))) return;
  await write("POST", "/api/ask", { kind: "flag", to: "all", note: `${j.id}:${L()}` });
  toast(t("thanks_fix", L()));
}

function dishSheet(day, meal, title) {
  const m = day?.meals?.[meal];
  const kids = [el("p", { class: "sheet-q" }, title)];
  if (meal !== "breakfast" && day?.meals?.veg_day) kids.push(el("p", {}, el("span", { class: "tag v" }, t("veg_day", L(), { name: person(day.meals.veg_who) }))));
  if (!m || !m.dishes.length) kids.push(el("p", { class: "empty" }, t("menu_not_set", L())));
  const dinnerFromLunch = new Set((day?.meals?.dinner?.dishes || []).filter((x) => x.from_lunch).map((x) => x.dish));
  for (const x of m?.dishes || []) {
    const role = x.role === "main" && x.kind === "veg" && day.meals.veg_day ? t("main_for", L(), { name: person(day.meals.veg_who) }) : x.kind === "veg" || x.kind === "dal" ? t(x.role, L()) : null;
    const forWho = x.for === 1 ? t("for_1", L()) : t("for_n", L(), { n: x.for });
    const names = x.for_names && x.for_names.length < (m.eaters || []).length ? x.for_names.map(person).join(", ") : null;
    const vid = L() === "bn" && x.video_bn ? x.video_bn : x.video; // a Bengali video when there is one, for her own language
    kids.push(el("div", { class: "card" },
      el("div", { class: "dishh" },
        el("h3", {}, tx(x.name), el("span", { class: x.kind === "veg" ? "tag v" : "tag" }, [forWho, role].filter(Boolean).join(" · "))),
        el("button", { class: "say", "aria-label": "🔊", onclick: () => say([x.say?.[L()], x.say_ing?.[L()]], L()) }, "🔊")),
      names ? el("p", { class: "sub" }, names) : null,
      x.teach ? el("p", { class: "tip" }, el("span", { class: "tag w" }, t("teach_tag", L())), " ", t("teach_line", L())) : null,
      x.from_lunch ? el("p", { class: "tip" }, t("from_lunch", L())) : null,
      meal === "lunch" && dinnerFromLunch.has(x.dish) ? el("p", { class: "tip" }, t("cook_double", L())) : null,
      vid ? el("a", { class: "vid", href: `https://www.youtube.com/watch?v=${vid.id}`, target: "_blank", rel: "noopener" },
        el("b", {}, "▶"), el("span", {}, t("watch", L()), vid.mins ? el("small", {}, t("mins", L(), { m: vid.mins })) : null)) : null,
      x.ing && x.ing.length ? el("ul", { class: "ing" }, x.ing.map((i) =>
        el("li", {}, el("span", {}, tx(st.ref?.ingredients?.[i.i]) || i.i), el("span", {}, fmtQty(i.qty, i.unit))))) : null,
      x.tip ? el("p", { class: "tip" }, tx(x.tip)) : null,
    ));
  }
  const s = sheet(...kids, el("button", { class: "btn o", onclick: () => s.close() }, "✕ " + t("close", L())));
}

function voiceSheet(j) {
  let rec = null;
  let chunks = [];
  const label = el("span", {}, t("hold_speak", L()));
  const mic = el("button", { class: "mic" }, el("b", {}, "🎤"), label);
  const s = sheet(el("p", { class: "sheet-q" }, tx(j.text)), mic, el("p", { class: "hint" }, t("assistant", L())),
    el("button", { class: "btn o", onclick: () => s.close() }, t("close", L())));
  mic.addEventListener("pointerdown", async (e) => {
    e.preventDefault();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      chunks = [];
      rec = new MediaRecorder(stream, MediaRecorder.isTypeSupported("audio/webm;codecs=opus") ? { mimeType: "audio/webm;codecs=opus" } : {});
      rec.ondataavailable = (ev) => chunks.push(ev.data);
      rec.onstop = async () => {
        stream.getTracks().forEach((tr) => tr.stop());
        const blob = new Blob(chunks, { type: "audio/webm" });
        if (blob.size < 2000) return;
        const b64 = await new Promise((ok) => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result).split(",")[1]); fr.readAsDataURL(blob); });
        await write("POST", "/api/ask", { kind: "voice", to: "all", note: j.id, voice_b64: b64 });
        j.done = true;
        await write("POST", "/api/tick", { key: j.key, done: true });
        s.close();
        toast(t("sent", L()));
        render();
      };
      rec.start();
      mic.classList.add("rec");
      label.textContent = t("speak_now", L());
      setTimeout(() => rec && rec.state === "recording" && rec.stop(), 60000);
    } catch {
      toast(t("mic_denied", L()), 4000);
    }
  });
  const stop = () => { if (rec && rec.state === "recording") rec.stop(); mic.classList.remove("rec"); label.textContent = t("hold_speak", L()); };
  mic.addEventListener("pointerup", stop);
  mic.addEventListener("pointercancel", stop);
}

function render() {
  const day = today();
  const kids = [];
  if (st.me.preview) kids.push(el("p", { class: "banner" }, `Preview of ${st.me.name?.en || "her"}'s screen, with today's real jobs. Nothing you tap is saved.`));
  if (!st.online) kids.push(el("p", { class: "banner" }, t("offline", L())));
  if (day && ["off", "house_off"].includes(day.state)) {
    kids.push(el("p", { class: "card", onclick: () => say([S("day_off")], L()) }, "🌴 " + t("day_off", L())));
  } else if (day) {
    if (day.state === "pending" && !day.checkin) {
      kids.push(el("button", { class: "here", onclick: checkIn }, "👋 " + t("here_btn", L())), el("p", { class: "hint" }, t("here_hint", L())));
    }
    const nk = nowKey(day.jobs);
    for (const j of day.jobs) kids.push(card(j, day, j.key === nk));
  } else if (!st.days.length) {
    kids.push(el("p", { class: "empty" }, "…"));
  }
  root.replaceChildren(header(day), el("main", {}, ...kids));
}

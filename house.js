// The house view: English, everything on from day one.
import { applyQueued, cached, call, phoneToday, store, write } from "./api.js";
import { el, sheet, toast } from "./ui.js";

const st = { me: null, tab: "today", days: [], online: true, ref: null, asks: [], ym: phoneToday().slice(0, 7) };
let root;

export async function start(r, me) {
  root = r;
  st.me = me;
  document.documentElement.lang = "en";
  document.title = "Ghar";
  st.tab = store.get("htab", "today");
  st.days = applyQueued(store.get("hdays") || []);
  st.ref = store.get("ref") || { addable: [], people: {}, dishes: {}, ingredients: {} };
  st.asks = store.get("asks") || [];
  render();
  await refresh();
  setInterval(refresh, 2 * 60 * 1000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
}

async function refresh() {
  const [d, rf, a] = await Promise.all([
    cached("hdays", `/api/days?from=${phoneToday()}&n=7`).catch(() => ({ data: store.get("hdays"), online: false })),
    cached("ref", "/api/ref").catch(() => ({ data: store.get("ref") })),
    cached("asks", "/api/asks").catch(() => ({ data: store.get("asks") })),
  ]);
  st.days = applyQueued(d.data || []);
  st.online = d.online;
  st.ref = rf.data || { addable: [], people: {}, dishes: {}, ingredients: {} };
  st.asks = a.data || [];
  render();
}

const en = (o) => (o ? o.en || "" : "");
const her = () => en(st.ref?.her) || "Didi";
const person = (who) => (who === st.me.who ? "you" : en(st.ref?.people?.[who]) || who);
const today = () => st.days.find((x) => x.date === phoneToday()) || null;
const fmtDate = (iso, opts = { weekday: "short", day: "numeric", month: "short" }) =>
  new Intl.DateTimeFormat("en-IN", { ...opts, timeZone: "Asia/Kolkata" }).format(new Date(iso + "T12:00:00+05:30"));
const addDays = (iso, n) => new Date(new Date(iso + "T12:00:00+05:30").getTime() + n * 86400000 + 5.5 * 3600000).toISOString().slice(0, 10);
const rs = (n) => "Rs " + Number(n).toLocaleString("en-IN");
const lower = (s) => s.charAt(0).toLowerCase() + s.slice(1);
const MEAL = { breakfast: "Breakfast", lunch: "Lunch", dinner: "Dinner" };
const SERVED = { breakfast: "at 9", lunch: "1–2 pm", dinner: "ready by 6 pm" };
const CUTOFF = { breakfast: "8 am", lunch: "10 am", dinner: "3 pm" };

function nav() {
  const tabs = [["today", "☀️", "Today"], ["menu", "🍲", "Menu"], ["didi", "👤", her()]];
  return el("nav", { class: "tabs" }, tabs.map(([k, ic, label]) =>
    el("button", { class: st.tab === k ? "on" : "", onclick: () => { st.tab = k; store.set("htab", k); render(); } }, el("b", {}, ic), label)));
}

function stateLine(day) {
  if (!day) return [el("i", { class: "dot" }), "No data yet"];
  if (day.checkin) return [el("i", { class: "dot on" }), `${her()} · here since ${day.checkin}`];
  const s = { pending: ["", `${her()} · not here yet`], off: ["off", "Day off today"], half: ["off", "Half day today"],
    house_off: ["off", "Told not to come today (paid)"], worked: ["on", `${her()} · here`] }[day.state] || ["", day.state];
  return [el("i", { class: "dot " + s[0] }), s[1]];
}

// ---------------- Today
const KIND = { need: "Needs something", dayoff: "Day off", early: "Wants to leave early", broke: "Something broke", voice: "Voice note", flag: "A line reads wrong" };

function askCard(a) {
  const title = a.en || `${KIND[a.kind] || a.kind}${a.date ? " · " + fmtDate(a.date) : ""}${a.kind === "flag" ? ": " + a.note : ""}`;
  const meta = [`${fmtDate(a.ts.slice(0, 10))} ${a.ts.slice(11, 16)}`, a.to === "all" ? "to all three" : `only to ${person(a.to)}`];
  if (!a.en && a.voice) meta.push("Valora is writing it in English");
  const btns = [];
  if (a.voice) btns.push(el("button", { class: "btn o sm", onclick: () => play(a.voice) }, "▶ Play"));
  if (a.kind === "dayoff" && !a.answer && (!a.date || a.date >= phoneToday())) {
    btns.push(el("button", { class: "btn sm", onclick: () => answer(a, "yes") }, "Yes"), el("button", { class: "btn o sm", onclick: () => answer(a, "no") }, "No"));
  }
  return el("div", { class: "card ask" },
    el("p", { style: "font-weight:500" }, "🎤 " + title),
    el("p", { class: "sub" }, meta.join(" · ") + (a.answer ? ` · ${person(a.by)} said ${a.answer}` : "")),
    btns.length ? el("div", { class: "row-btns", style: "margin-top:8px" }, btns) : null);
}

async function play(file) {
  try {
    const blob = await call("GET", "/api/voice/" + file.split(".")[0]);
    new Audio(URL.createObjectURL(blob)).play();
  } catch (e) { toast(e.status === 403 ? "That one is private" : "Couldn't load it"); }
}

async function answer(a, yes) {
  try { await call("POST", "/api/answer", { ask_id: a.id, answer: yes }); await refresh(); } catch (e) { toast(e.body?.error || "Couldn't send"); }
}

function todayTab() {
  const day = today();
  const jobs = (day?.jobs || []).filter((j) => j.kind !== "info");
  const done = jobs.filter((j) => j.done).length;
  const recent = st.asks.filter((a) => !a.answer || a.ts.slice(0, 10) >= addDays(phoneToday(), -2)).slice(0, 5);
  const rows = jobs.map((j) => el("div", { class: "hrow" + (j.done ? " is-done" : "") },
    el("span", { class: j.done ? "tk" : j.kind === "added" ? "tk r" : "tk p" }, j.done ? "✓" : ""),
    el("span", { class: "w" }, j.kind === "added" ? el("b", { style: "font-weight:500" }, en(j.text)) : en(j.text),
      j.kind === "added" ? el("span", { class: "m" }, ` · from ${person(j.by)}`) : "",
      j.rolled_from ? el("span", { class: "m" }, ` · left from ${fmtDate(j.rolled_from, { weekday: "long" })}`) : ""),
    j.done ? el("span", { class: "ok" }, "done") : null));
  return [
    el("header", { class: "top" }, el("h1", {}, "Today at home"),
      el("div", { class: "status" }, el("p", { class: "sub" }, stateLine(day)),
        day && day.state === "pending" ? el("button", { class: "lnk", onclick: () => markDay(phoneToday()) }, "Mark today") : null),
      jobs.length ? el("div", { class: "prog" }, el("i", { style: `width:${Math.round((100 * done) / jobs.length)}%` })) : null,
      jobs.length ? el("p", { class: "sub" }, `${done} of ${jobs.length} jobs done`) : null),
    el("main", { class: "hmain" },
      st.online ? null : el("p", { class: "banner" }, "The laptop isn't reachable. Showing the last copy."),
      ...recent.map(askCard),
      jobs.length ? el("div", { class: "card", style: "padding:4px 16px" }, rows) : el("p", { class: "empty" }, day ? "No jobs today." : "…"),
      el("p", { class: "note" }, "Done or not done only; no times are kept on her ticks.")),
    el("button", { class: "fab", onclick: addJob }, "＋ Add a job"),
  ];
}

function addJob() {
  let pick = null;
  let when = phoneToday();
  const DETAILS = "Details (optional): the blue shirt on my chair";
  const OWN = "Or type a job that isn't here";
  const text = el("input", { class: "inp", placeholder: OWN });
  const datePick = el("input", { class: "inp", type: "date", min: phoneToday(), style: "display:none" });
  const chips = el("div", { class: "chips" }, (st.ref.addable || []).map((a) => {
    const c = el("button", { class: "chip", onclick: () => {
      const again = pick === a.id;
      chips.querySelectorAll(".chip").forEach((x) => x.classList.remove("on"));
      pick = again ? null : a.id;
      if (!again) c.classList.add("on");
      text.placeholder = pick ? DETAILS : OWN;
    } }, `${a.icon || ""} ${en(a.text)}`);
    return c;
  }));
  const seg = el("div", { class: "seg" }, [["Today", 0], ["Tomorrow", 1], ["Pick a day", null]].map(([label, n]) => {
    const b = el("button", { class: n === 0 ? "on" : "", onclick: () => {
      seg.querySelectorAll("button").forEach((x) => x.classList.remove("on")); b.classList.add("on");
      datePick.style.display = n === null ? "" : "none";
      when = n === null ? datePick.value || addDays(phoneToday(), 2) : addDays(phoneToday(), n);
    } }, label);
    return b;
  }));
  datePick.addEventListener("change", () => { when = datePick.value; });
  const send = async (date) => {
    const typed = text.value.trim();
    if (!pick && !typed) return toast("Tap a job or type one");
    const body = { date, ...(pick ? { catalog_id: pick, ...(typed ? { details: typed } : {}) } : { text_en: typed }) };
    try {
      await call("POST", "/api/job", body);
      s.close();
      toast("Sent. It's at the top of her day" + (pick ? "." : "; Hindi and Bengali within minutes."), 3500);
      refresh();
    } catch (e) {
      if (e.status === 409 && e.body?.error === "cap") {
        if (confirm(`${fmtDate(date)} already has 2 added jobs. Put this one on ${fmtDate(e.body.next_free)}?`)) send(e.body.next_free);
      } else toast(e.body?.error || "The laptop isn't reachable; try again in a bit");
    }
  };
  const s = sheet(el("p", { class: "sheet-q" }, `Add a job for ${her()}`),
    el("p", { class: "sub" }, "Tap one (it's ready in Hindi and Bengali), or type your own. At most 2 a day."),
    chips, text, el("p", { class: "sec" }, "When"), seg, datePick,
    el("button", { class: "btn", onclick: () => send(when) }, `Send to ${her()}`),
    el("button", { class: "btn g", onclick: () => s.close() }, "Cancel"));
}

// ---------------- Menu
const SWAPPABLE = new Set(["meat", "veg", "dal", "breakfast"]);

function dishText(meal, x) {
  const n = meal === "breakfast" ? (x.for_names.length < Object.keys(st.ref.people || {}).length ? ` (${x.for_names.map(person).join(", ")})` : "") : ` (${x.for})`;
  return (x.teach ? "🎓 " : "") + en(x.name) + n + (x.from_lunch ? ", from lunch" : "");
}

function changeMeal(day, meal) {
  const m = day.meals[meal];
  const chip = (p) => el("button", { class: m.eaters.includes(p) ? "chip on" : "chip", onclick: async (e) => {
    const b = e.currentTarget;
    const ok = await setEaters(day, meal, p);
    if (ok) b.replaceWith(chip(p));
  } }, (m.eaters.includes(p) ? "✓ " : "") + en(st.ref.people[p]));
  const s = sheet(
    el("p", { class: "sheet-q" }, `${MEAL[meal]}, ${fmtDate(day.date)}`),
    el("p", { class: "sec" }, "Who's eating (tap to change)"),
    el("div", { class: "chips" }, Object.keys(st.ref.people || {}).map(chip)),
    el("p", { class: "sec" }, "Swap a dish"),
    ...m.dishes.map((x, i) => SWAPPABLE.has(x.kind) && !x.from_lunch
      ? el("button", { class: "btn o", onclick: () => { s.close(); swap(day, meal, i, x); } }, `Swap ${lower(en(x.name))}`) : null),
    el("p", { class: "sub" }, `Changes close at ${CUTOFF[meal]} on the day.`),
    el("button", { class: "btn g", onclick: () => { s.close(); render(); } }, "Done"));
}

function swap(day, meal, index, cur) {
  const options = Object.entries(st.ref.dishes || {}).filter(([id, d]) => id !== cur.dish && d.kind === cur.kind);
  const s = sheet(el("p", { class: "sheet-q" }, `Swap ${lower(en(cur.name))} for…`),
    el("p", { class: "sub" }, `${MEAL[meal]}, ${fmtDate(day.date)}`),
    el("div", { class: "chips" }, options.map(([id, d]) => el("button", { class: "chip", onclick: async () => {
      try { await call("POST", "/api/swap", { date: day.date, meal, index, dish: id }); s.close(); toast("Swapped"); refresh(); }
      catch (e) {
        const b = e.body || {};
        toast(b.error === "cutoff" ? `Too late: ${lower(MEAL[meal])} changes close at ${b.at}` : b.error === "rules" ? b.detail.join("; ") : "Couldn't swap", 4000);
      }
    } }, en(d.name)))),
    el("button", { class: "btn g", onclick: () => s.close() }, "Cancel"));
}

async function setEaters(day, meal, who) {
  const cur = day.meals[meal].eaters;
  const people = cur.includes(who) ? cur.filter((p) => p !== who) : [...cur, who];
  try {
    await call("POST", "/api/eaters", { date: day.date, meal, people });
    day.meals[meal].eaters = people;
    return true;
  } catch (e) {
    const b = e.body || {};
    toast(b.error === "cutoff" ? `Too late: ${lower(MEAL[meal])} changes close at ${b.at}` : "Couldn't save", 4000);
    return false;
  }
}

function menuTab() {
  const cards = st.days.map((day) => {
    const m = day.meals;
    if (!m?.set) return el("div", { class: "card day" }, el("h3", {}, fmtDate(day.date)), el("p", { class: "empty" }, "Menu not set yet"));
    return el("div", { class: "card day" },
      el("h3", {}, fmtDate(day.date, { weekday: "long", day: "numeric", month: "short" }), m.veg_day ? el("span", { class: "tag v" }, `${person(m.veg_who)} veg`) : null),
      ["breakfast", "lunch", "dinner"].map((meal) => {
        const out = Object.keys(st.ref.people || {}).filter((p) => !m[meal].eaters.includes(p));
        return el("div", { class: "ml" },
          el("div", { class: "mlh" }, el("span", {}, el("b", {}, MEAL[meal]), el("span", { class: "m" }, ` · ${SERVED[meal]}`)),
            day.date >= phoneToday() ? el("button", { class: "sw", onclick: () => changeMeal(day, meal) }, "Change") : null),
          el("p", { class: "ds" }, m[meal].dishes.map((x) => dishText(meal, x)).join(" · ")),
          out.length ? el("p", { class: "m" }, `Not eating: ${out.map(person).join(", ")}`) : null);
      }));
  });
  const left = el("div", { class: "card" }, el("p", { class: "empty" }, "…"));
  call("GET", "/api/leftovers/week").then((rows) => {
    left.replaceChildren(el("h3", {}, "Food left over, last 7 days"),
      rows.length ? rows.map((r) => el("div", { class: "hrow" }, el("span", { class: "w" }, en(r.name),
        el("br"), el("span", { class: "m" }, r.dish === "roti" ? `${r.avg_left} left on average, ${r.meals} meals`
          : `${r.meals} meals · ${Object.entries(r.left).filter(([, n]) => n).map(([k, n]) => `${k} ${n}`).join(", ")}${r.home ? ` · taken home ${r.home}` : ""}`))))
        : el("p", { class: "empty" }, "Nothing recorded yet. Her leftovers taps switch on in a week or two."));
  }).catch(() => left.replaceChildren(el("p", { class: "empty" }, "Leftovers need the laptop.")));
  return [
    el("header", { class: "top" }, el("h1", {}, "Menu, this week"), el("p", { class: "sub" }, "The number is how many it's cooked for. 🎓 is new to her: someone cooks it with her the first time.")),
    el("main", {}, ...cards, left),
  ];
}

// ---------------- her month and profile
function markDay(iso) {
  const isToday = iso === phoneToday();
  const opts = isToday
    ? [["worked", "She's here"], ["off", "Day off"], ["half", "Half day"], ["house_off", "We told her not to come (paid)"]]
    : [["worked", "She worked this day"]];
  const s = sheet(el("p", { class: "sheet-q" }, fmtDate(iso, { weekday: "long", day: "numeric", month: "long" })),
    isToday ? null : el("p", { class: "sub" }, "A past day can only be corrected to worked. Days off are recorded on the day."),
    ...opts.map(([state, label]) => el("button", { class: "btn o", onclick: async () => {
      try { await call("POST", "/api/day", { date: iso, state }); s.close(); refresh(); } catch (e) { toast(e.body?.error || "Couldn't save"); }
    } }, label)),
    el("button", { class: "btn g", onclick: () => s.close() }, "Cancel"));
}

function payCard(mo, y, m, monthName) {
  const p = mo.pay;
  const nextMonth = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "long" }).format(new Date(y, m, 1));
  const before = Object.values(mo.days).filter((s) => s === "before_start").length;
  const offLabel = before && before === p.off_days ? `Days off: ${p.off_days}, all before she started`
    : before ? `Days off: ${p.off_days} (${before} before she started)` : `Days off: ${p.off_days}`;
  const paid = Math.min(p.off_days, p.paid_off);
  const row = (k, v, sub) => el("div", { class: "row2" }, el("span", {}, k, sub ? el("small", { class: "m" }, sub) : null), el("span", { class: "num" }, v));
  return el("div", { class: "card paycard" },
    el("p", { class: "sub" }, `Due on ${nextMonth}`), el("p", { class: "big" }, rs(p.due)),
    el("div", { class: "breakdown" },
      row("Salary", rs(p.salary || 20000)),
      row(offLabel, p.deduction ? "− " + rs(p.deduction) : "Rs 0", p.off_days ? `${paid} paid${p.extra ? `, ${p.extra} × Rs 667` : ""}` : null),
      row("Advances", p.advances ? "− " + rs(p.advances) : "from January")),
    mo.paid ? el("p", { class: "sub" }, `Paid by ${person(mo.paid.by)} · ${mo.received ? "she tapped received ✓" : "waiting for her to tap received"}`)
      : el("button", { class: "btn", style: "margin-top:12px", onclick: async () => {
        if (!confirm(`Mark ${rs(p.due)} for ${monthName} as paid by you?`)) return;
        try { await call("POST", "/api/paid", { ym: st.ym, amount: p.due }); render(); } catch { toast("Couldn't save"); }
      } }, "Mark as paid"));
}

function didiTab() {
  const box = el("main", {}, el("p", { class: "empty" }, "…"));
  const [y, m] = st.ym.split("-").map(Number);
  const monthName = new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric" }).format(new Date(y, m - 1, 15));
  Promise.all([call("GET", `/api/month?ym=${st.ym}`), call("GET", "/api/profile")]).then(([mo, pr]) => {
    const profile = el("div", { class: "card", style: "padding:4px 16px" }, [
      ["Name", en(pr.name)], ["Phone", pr.phone || "to add"], ["Started", fmtDate(pr.start, { day: "numeric", month: "long", year: "numeric" })],
      ["Hours", pr.hours || "8 am – 6 pm"], ["Salary", rs(pr.salary || 20000) + ", on the 1st"], ["Language", "Hindi (Bengali too)"],
      ["Emergency contact", pr.emergency || "to add"], ["Aadhaar", pr.aadhaar_last4 ? "•••• " + pr.aadhaar_last4 : "to add"],
    ].map(([k, v]) => el("div", { class: "row2 line" }, el("span", { class: "m" }, k), el("span", {}, v))));
    if (st.ym < pr.start.slice(0, 7)) {
      box.replaceChildren(el("div", { class: "card" }, el("p", {}, `She started on ${fmtDate(pr.start, { day: "numeric", month: "long", year: "numeric" })}.`)), profile);
      return;
    }
    const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(); // 0 = Sunday
    const lead = (first + 6) % 7;
    const cells = ["M", "T", "W", "T", "F", "S", "S"].map((h) => el("span", { class: "h" }, h));
    for (let i = 0; i < lead; i++) cells.push(el("span", { class: "x" }));
    for (const [iso, state] of Object.entries(mo.days)) {
      const cls = [state, iso === phoneToday() && "today"].filter(Boolean).join(" ");
      cells.push(el("button", { class: cls, onclick: () => (iso <= phoneToday() && iso >= pr.start ? markDay(iso) : null) }, String(Number(iso.slice(8)))));
    }
    box.replaceChildren(
      payCard(mo, y, m, monthName),
      el("div", { class: "card" }, el("div", { class: "cal" }, cells),
        el("p", { class: "note", style: "text-align:left" }, "Green: worked. Orange: off, or before she started. Tap today to mark it, or a past day to correct it to worked.")),
      profile,
      el("p", { class: "note" }, "She sees the same sum. Valora edits the profile on your word."),
    );
  }).catch(() => box.replaceChildren(el("p", { class: "banner" }, "Her month needs the laptop. Try again in a bit.")));
  const shift = (n) => { const d = new Date(y, m - 1 + n, 15); st.ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; render(); };
  return [
    el("header", { class: "top" }, el("div", { class: "top-row" }, el("h1", {}, monthName),
      el("div", { class: "mnav" }, el("button", { onclick: () => shift(-1), "aria-label": "previous month" }, "‹"), el("button", { onclick: () => shift(1), "aria-label": "next month" }, "›"))),
      el("p", { class: "sub" }, "Rs 20,000 a month · 3 paid days off · Rs 667 a day beyond")),
    box,
  ];
}

function render() {
  const view = st.tab === "menu" ? menuTab() : st.tab === "didi" ? didiTab() : todayTab();
  root.replaceChildren(...view, nav());
}

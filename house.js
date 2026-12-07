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

function nav() {
  const tabs = [["today", "☀️", "Today"], ["menu", "🍲", "Menu"], ["didi", "👤", her()]];
  return el("nav", { class: "tabs" }, tabs.map(([k, ic, label]) =>
    el("button", { class: st.tab === k ? "on" : "", onclick: () => { st.tab = k; store.set("htab", k); render(); } }, el("b", {}, ic), label)));
}

function stateLine(day) {
  if (!day) return "No data yet";
  if (day.checkin) return `🟢 ${her()} · here since ${day.checkin}`;
  return { pending: `⚪ ${her()} · not here yet`, off: "🌴 Day off", half: "🌗 Half day", house_off: "🏠 Told not to come", worked: `🟢 ${her()} · here` }[day.state] || day.state;
}

// ---------------- Today
const KIND = { need: "Needs something", dayoff: "Day off", early: "Wants to leave early", broke: "Something broke", voice: "Voice note", flag: "A line reads wrong" };

function askCard(a) {
  const title = a.en || `${KIND[a.kind] || a.kind}${a.date ? " · " + fmtDate(a.date) : ""}${a.kind === "flag" ? ": " + a.note : ""}`;
  const meta = [`${fmtDate(a.ts.slice(0, 10))} ${a.ts.slice(11, 16)}`, a.to === "all" ? "to all three" : `only to ${person(a.to)}`];
  if (!a.en && a.voice) meta.push("Valora is writing it in English");
  const btns = [];
  if (a.voice) btns.push(el("button", { class: "btn o sm", onclick: () => play(a.voice) }, "▶ Play"));
  if (a.kind === "dayoff" && !a.answer) {
    btns.push(el("button", { class: "btn sm", onclick: () => answer(a, "yes") }, "Yes"), el("button", { class: "btn o sm", onclick: () => answer(a, "no") }, "No"));
  }
  return el("div", { class: "card", style: "background:var(--low-soft);border-color:#f2d3a6" },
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
  try { await call("POST", "/api/answer", { ask_id: a.id, answer: yes }); await refresh(); } catch { toast("Couldn't send"); }
}

function todayTab() {
  const day = today();
  const jobs = (day?.jobs || []).filter((j) => j.kind !== "info");
  const done = jobs.filter((j) => j.done).length;
  const recent = st.asks.filter((a) => !a.answer || a.ts.slice(0, 10) >= addDays(phoneToday(), -2)).slice(0, 5);
  const rows = jobs.map((j) => el("div", { class: "hrow" },
    el("span", { class: j.done ? "tk" : j.kind === "added" ? "tk r" : "tk p" }, j.done ? "✓" : ""),
    el("span", { class: "w" }, j.kind === "added" ? el("b", { style: "font-weight:500" }, en(j.text)) : en(j.text),
      j.kind === "added" ? ` · ${person(j.by)}` : "",
      j.rolled_from ? el("span", { class: "m" }, ` · left from ${fmtDate(j.rolled_from, { weekday: "long" })}`) : ""),
    el("span", { class: "m" }, j.done ? "done" : "not yet")));
  return [
    el("header", { class: "top" }, el("h1", {}, "Today at home"), el("p", { class: "sub" }, stateLine(day)),
      jobs.length ? el("div", { class: "prog" }, el("i", { style: `width:${Math.round((100 * done) / jobs.length)}%` })) : null,
      jobs.length ? el("p", { class: "sub" }, `${done} of ${jobs.length} jobs done`) : null),
    el("main", {},
      st.online ? null : el("p", { class: "banner" }, "The laptop isn't reachable. Showing the last copy."),
      ...recent.map(askCard),
      day && day.state === "pending" ? el("button", { class: "btn o", onclick: () => markDay(phoneToday()) }, "Mark today: here, off or half day") : null,
      jobs.length ? el("div", { class: "card", style: "padding:4px 12px" }, rows) : el("p", { class: "empty" }, day ? "No jobs today." : "…"),
      el("p", { class: "sub", style: "text-align:center" }, "Done or not done only. No times are kept on her ticks.")),
    el("button", { class: "fab", onclick: addJob }, "＋ Add a job"),
  ];
}

function addJob() {
  let pick = null;
  let when = phoneToday();
  const details = el("input", { class: "inp", placeholder: "Details (optional): the blue shirt on my chair" });
  const free = el("input", { class: "inp", placeholder: "Or type anything… Valora puts it into Hindi and Bengali" });
  const datePick = el("input", { class: "inp", type: "date", min: phoneToday(), style: "display:none" });
  const chips = el("div", { class: "chips" }, (st.ref.addable || []).map((a) => {
    const c = el("button", { class: "chip", onclick: () => { pick = a.id; chips.querySelectorAll(".chip").forEach((x) => x.classList.remove("on")); c.classList.add("on"); free.value = ""; } }, `${a.icon || ""} ${en(a.text)}`);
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
  free.addEventListener("input", () => { if (free.value) { pick = null; chips.querySelectorAll(".chip").forEach((x) => x.classList.remove("on")); } });
  const send = async (date) => {
    const body = { date, ...(pick ? { catalog_id: pick } : { text_en: free.value.trim() }), ...(details.value.trim() ? { details: details.value.trim() } : {}) };
    if (!pick && !free.value.trim()) return toast("Pick a job or type one");
    try {
      await call("POST", "/api/job", body);
      s.close();
      toast("Sent. It's at the top of her day" + (free.value.trim() ? "; Hindi and Bengali within minutes." : "."), 3500);
      refresh();
    } catch (e) {
      if (e.status === 409 && e.body?.error === "cap") {
        if (confirm(`${fmtDate(date)} already has 2 added jobs. Put this one on ${fmtDate(e.body.next_free)}?`)) send(e.body.next_free);
      } else toast(e.body?.error || "The laptop isn't reachable; try again in a bit");
    }
  };
  const s = sheet(el("p", { class: "sheet-q" }, `Add a job for ${her()}`),
    el("p", { class: "sub" }, "Pick one; it's already in Hindi and Bengali. At most 2 a day: if her day is full, the big job moves to tomorrow."),
    chips, details, el("p", { class: "sec" }, "When"), seg, datePick, free,
    el("button", { class: "btn", onclick: () => send(when) }, `Send to ${her()}`),
    el("button", { class: "btn o", onclick: () => s.close() }, "Cancel"));
}

// ---------------- Menu
const SWAPPABLE = new Set(["meat", "veg", "dal", "breakfast"]);

function dishText(meal, x) {
  const n = meal === "breakfast" ? (x.for_names.length < Object.keys(st.ref.people || {}).length ? ` (${x.for_names.map(person).join(", ")})` : "") : ` (${x.for})`;
  const role = x.kind === "veg" || x.kind === "dal" ? `, ${x.role}` : "";
  return en(x.name) + n + role + (x.from_lunch ? ", from lunch" : "");
}

function changeMeal(day, meal) {
  const m = day.meals[meal];
  const s = sheet(
    el("p", { class: "sheet-q" }, `${fmtDate(day.date)} · ${meal}`),
    el("p", { class: "sec" }, "Who's eating"),
    el("div", { class: "chips" }, Object.keys(st.ref.people || {}).map((p) =>
      el("button", { class: m.eaters.includes(p) ? "chip on" : "chip", onclick: async () => { s.close(); await setEaters(day, meal, p); } }, en(st.ref.people[p])))),
    el("p", { class: "sec" }, "Swap a dish"),
    ...m.dishes.map((x, i) => SWAPPABLE.has(x.kind) && !x.from_lunch
      ? el("button", { class: "btn o", onclick: () => { s.close(); swap(day, meal, i, x); } }, `${en(x.name)} → …`) : null),
    el("p", { class: "sub" }, `Swaps close at ${{ breakfast: "8:00", lunch: "10:00", dinner: "15:00" }[meal]} on the day.`),
    el("button", { class: "btn o", onclick: () => s.close() }, "Close"));
}

function swap(day, meal, index, cur) {
  const options = Object.entries(st.ref.dishes || {}).filter(([id, d]) => id !== cur.dish && d.kind === cur.kind);
  const s = sheet(el("p", { class: "sheet-q" }, `${fmtDate(day.date)} ${meal}: swap ${en(cur.name)} for`),
    el("div", { class: "chips" }, options.map(([id, d]) => el("button", { class: "chip", onclick: async () => {
      try { await call("POST", "/api/swap", { date: day.date, meal, index, dish: id }); s.close(); toast("Swapped"); refresh(); }
      catch (e) {
        const b = e.body || {};
        toast(b.error === "cutoff" ? `Too late: ${meal} swaps close at ${b.at}` : b.error === "rules" ? b.detail.join("; ") : "Couldn't swap", 4000);
      }
    } }, en(d.name)))),
    el("button", { class: "btn o", onclick: () => s.close() }, "Cancel"));
}

async function setEaters(day, meal, who) {
  const cur = day.meals[meal].eaters;
  const people = cur.includes(who) ? cur.filter((p) => p !== who) : [...cur, who];
  try { await call("POST", "/api/eaters", { date: day.date, meal, people }); toast(`${meal}: ${people.map(person).join(", ") || "nobody"}`); refresh(); }
  catch { toast("Couldn't save"); }
}

function menuTab() {
  const cards = st.days.map((day) => {
    const m = day.meals;
    if (!m?.set) return el("div", { class: "card day" }, el("h3", {}, fmtDate(day.date)), el("p", { class: "empty" }, "Menu not set yet"));
    return el("div", { class: "card day" },
      el("h3", {}, fmtDate(day.date), m.veg_day ? el("span", { class: "tag v" }, `${person(m.veg_who)} veg`) : null),
      ["breakfast", "lunch", "dinner"].map((meal) => {
        const out = Object.keys(st.ref.people || {}).filter((p) => !m[meal].eaters.includes(p));
        return el("div", { class: "ml" }, el("b", {}, meal[0].toUpperCase()),
          el("span", { class: "ds" }, m[meal].dishes.map((x) => dishText(meal, x)).join(" · "),
            out.length ? el("span", { class: "m" }, ` · not eating: ${out.map(person).join(", ")}`) : null),
          day.date >= phoneToday() ? el("button", { class: "sw", onclick: () => changeMeal(day, meal) }, "Change") : null);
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
    el("header", { class: "top" }, el("h1", {}, "Menu, this week"), el("p", { class: "sub" }, "(2) or (3): cooked for how many. Change: swap a dish or say who's eating.")),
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
    el("button", { class: "btn o", onclick: () => s.close() }, "Cancel"));
}

function didiTab() {
  const box = el("main", {}, el("p", { class: "empty" }, "…"));
  const [y, m] = st.ym.split("-").map(Number);
  const monthName = new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric" }).format(new Date(y, m - 1, 15));
  Promise.all([call("GET", `/api/month?ym=${st.ym}`), call("GET", "/api/profile")]).then(([mo, pr]) => {
    const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(); // 0 = Sunday
    const lead = (first + 6) % 7;
    const cells = ["M", "T", "W", "T", "F", "S", "S"].map((h) => el("span", { class: "h" }, h));
    for (let i = 0; i < lead; i++) cells.push(el("span", { class: "x" }));
    for (const [iso, state] of Object.entries(mo.days)) {
      const cls = [state, iso === phoneToday() && "today"].filter(Boolean).join(" ");
      cells.push(el("button", { class: cls, onclick: () => (iso <= phoneToday() && iso >= pr.start ? markDay(iso) : null) }, String(Number(iso.slice(8)))));
    }
    const p = mo.pay;
    const nextMonth = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "long" }).format(new Date(y, m, 1));
    const fromLine = p.worked_from && p.worked_from.slice(8) !== "01"
      ? `${Number(p.worked_from.slice(8))}–${new Date(y, m, 0).getDate()} ${monthName.split(" ")[0].slice(0, 3)}: ${rs(p.due)}` : null;
    box.replaceChildren(
      el("div", { class: "card" }, el("div", { class: "cal" }, cells),
        el("p", { class: "sub", style: "margin-top:8px" }, "Green worked · orange day off or before she started · tap today to mark it, or a past day to correct it to worked")),
      el("div", { class: "card" },
        el("p", { class: "sub" }, `Due on ${nextMonth}`), el("p", { class: "big" }, rs(p.due)),
        fromLine ? el("div", { class: "row2" }, el("span", { class: "m" }, "Paid for"), el("span", {}, fromLine)) : null,
        el("div", { class: "row2" }, el("span", { class: "m" }, `Days off: ${p.off_days} (${p.paid_off} paid${p.extra ? `, ${p.extra} × Rs 667` : ""})`), el("span", {}, p.deduction ? "− " + rs(p.deduction) : "Rs 0")),
        el("div", { class: "row2" }, el("span", { class: "m" }, "Advances"), el("span", {}, "from January")),
        mo.paid ? el("p", { class: "sub" }, `Paid by ${person(mo.paid.by)} · ${mo.received ? "she tapped received ✓" : "waiting for her to tap received"}`)
          : el("button", { class: "btn", style: "margin-top:8px", onclick: async () => {
            if (!confirm(`Mark ${rs(p.due)} for ${monthName} as paid by you?`)) return;
            try { await call("POST", "/api/paid", { ym: st.ym, amount: p.due }); render(); } catch { toast("Couldn't save"); }
          } }, "Mark as paid")),
      el("div", { class: "card", style: "padding:4px 12px" }, [
        ["Name", en(pr.name)], ["Phone", pr.phone || "to add"], ["Started", fmtDate(pr.start, { day: "numeric", month: "long", year: "numeric" })],
        ["Hours", pr.hours || "8 am – 7 pm"], ["Salary", rs(pr.salary || 20000) + ", on the 1st"], ["Language", "Hindi (Bengali too)"],
        ["Emergency contact", pr.emergency || "to add"], ["Aadhaar", pr.aadhaar_last4 ? "•••• " + pr.aadhaar_last4 : "to add"],
      ].map(([k, v]) => el("div", { class: "row2", style: "padding:8px 0;border-bottom:1px solid var(--line)" }, el("span", { class: "m" }, k), el("span", {}, v)))),
      el("p", { class: "sub", style: "text-align:center" }, "She sees the same sum. The profile is edited by Valora on your word."),
    );
  }).catch(() => box.replaceChildren(el("p", { class: "banner" }, "Her month needs the laptop. Try again in a bit.")));
  const shift = (n) => { const d = new Date(y, m - 1 + n, 15); st.ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; render(); };
  return [
    el("header", { class: "top" }, el("div", { class: "top-row" }, el("h1", {}, `${her()} · ${monthName}`),
      el("div", { class: "langs" }, el("button", { onclick: () => shift(-1), "aria-label": "previous month" }, "‹"), el("button", { onclick: () => shift(1), "aria-label": "next month" }, "›"))),
      el("p", { class: "sub" }, "Rs 20,000 · 3 paid days off · Rs 667 a day beyond")),
    box,
  ];
}

function render() {
  const view = st.tab === "menu" ? menuTab() : st.tab === "didi" ? didiTab() : todayTab();
  root.replaceChildren(...view, nav());
}

import { cached, flush, setPreview, store, takeLink } from "./api.js";
import { el } from "./ui.js";
import { t } from "./i18n.js";

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});

const root = document.getElementById("app");

async function boot() {
  if (!takeLink()) {
    root.replaceChildren(el("main", {}, el("p", { class: "empty" }, t("no_link", "hi")), el("p", { class: "empty" }, t("no_link", "bn"))));
    return;
  }
  flush();
  // Draw from what the phone already knows; the network only updates it (a stalled line must not blank her day).
  const known = store.get("me");
  const fresh = cached("me", "/api/me").catch(() => ({ data: null }));
  const me = known ? { data: known } : await fresh;
  if (!me.data) {
    root.replaceChildren(el("main", {}, el("p", { class: "banner" }, t("offline", "hi"))));
    return;
  }
  setPreview(me.data.preview);
  const mod = me.data.role === "helper" ? await import("./her.js") : await import("./house.js");
  mod.start(root, me.data);
}

// a new link opened in a tab that is already showing the app: start again as that person
addEventListener("hashchange", () => { if (location.hash.includes("k=")) location.reload(); });

boot();

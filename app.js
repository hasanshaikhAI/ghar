import { cached, flush, takeLink } from "./api.js";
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
  const me = await cached("me", "/api/me").catch(() => ({ data: null }));
  if (!me.data) {
    root.replaceChildren(el("main", {}, el("p", { class: "banner" }, t("offline", "hi"))));
    return;
  }
  const mod = me.data.role === "helper" ? await import("./her.js") : await import("./house.js");
  mod.start(root, me.data, me.online);
}

boot();

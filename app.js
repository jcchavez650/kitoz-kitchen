/* ============================================================================
   KITOZ BURGER — Kitchen dashboard
   Shows live orders and lets staff move them New → Preparing → Ready → Done.
   ========================================================================== */
import { sb, signIn, signOut, signedIn, myRole, orders, latest, changedSince, setStatus, shopTime, shopToday, esc, money } from "./db.js?v=5";

const $ = (s) => document.querySelector(s);

const NEXT = { new: "preparing", preparing: "ready", ready: "done" };
const NEXT_LABEL = { new: "Start", preparing: "Ready", ready: "Complete" };

/* ---- Sound ------------------------------------------------------------- */
let soundOn = true, actx = null;
function initAudio() { try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {} }
function ding() {
  if (!soundOn || !actx) return;
  [880, 1320].forEach((f, i) => {
    const o = actx.createOscillator(), g = actx.createGain();
    o.frequency.value = f; o.type = "sine"; o.connect(g); g.connect(actx.destination);
    const t = actx.currentTime + i * 0.14;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
    o.start(t); o.stop(t + 0.14);
  });
}

/* ---- Auth -------------------------------------------------------------- */
function showApp(on) { $("#app").hidden = !on; $("#login").hidden = on; }

$("#loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  initAudio();
  const btn = $("#loginBtn"), err = $("#loginErr"); btn.disabled = true; err.hidden = true;
  const problem = await signIn($("#email").value.trim(), $("#password").value);
  btn.disabled = false;
  if (problem) { err.textContent = problem; err.hidden = false; } else start();
});

$("#logout").addEventListener("click", signOut);
// Also fires when a login expires or is removed, so the screen never sits there looking fine but empty
sb.auth.onAuthStateChange((event) => { if (event === "SIGNED_OUT") stop(); });

$("#soundToggle").addEventListener("click", () => {
  soundOn = !soundOn; $("#soundToggle").textContent = soundOn ? "🔔 On" : "🔕 Off"; initAudio();
});

/* ---- Order history ----------------------------------------------------- */
async function openHistory() {
  $("#histOverlay").hidden = false;
  $("#histPanel").classList.add("open");
  $("#histBody").innerHTML = `<p class="hist-empty">Loading…</p>`;
  try {
    const items = await latest(100);
    $("#histBody").innerHTML = items.length
      ? items.map((o) => {
          const line = o.items.map((i) => `${i.qty}× ${esc(i.name)}`).join(", ");
          const t = new Date(o.created).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
          return `<div class="hist-item s-${o.status}">
            <div class="hist-top"><span class="ticket">#${o.num}</span>
              <span class="pill s-${o.status}">${o.status}</span><span class="hist-time">${t}</span></div>
            <div class="hist-cust">${esc(o.customer_name || "Guest")}${o.customer_phone ? " · " + esc(o.customer_phone) : ""}</div>
            <div class="hist-items">${line}</div>
            <div class="hist-total">${money(o.total)}</div>
          </div>`;
        }).join("")
      : `<p class="hist-empty">No orders yet.</p>`;
  } catch (e) {
    $("#histBody").innerHTML = `<p class="hist-empty">Couldn't load history.</p>`;
  }
}
function closeHistory() { $("#histPanel").classList.remove("open"); setTimeout(() => ($("#histOverlay").hidden = true), 250); }
$("#historyBtn").addEventListener("click", openHistory);
$("#histClose").addEventListener("click", closeHistory);
$("#histOverlay").addEventListener("click", closeHistory);
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeHistory(); });

/* ---- Rendering --------------------------------------------------------- */
function timeAgo(iso) {
  const mins = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins >= 1440) return Math.floor(mins / 1440) + "d ago";
  return mins < 1 ? "just now" : mins < 60 ? mins + "m ago" : Math.floor(mins / 60) + "h ago";
}
function itemLine(it) {
  const name = esc(it.name || "");
  const m = name.match(/^(.*?)( — .*| \(.*\))$/);
  const base = m ? m[1] : name;
  const mod = m ? m[2].replace(/^ /, "") : "";
  return `<li><span class="q">${it.qty}×</span> ${base}${mod ? `<span class="mod">${mod}</span>` : ""}</li>`;
}
// A pickup time is the shop's own clock ("2026-12-25T16:30:00"), so it reads the same on any device
const clock = (t) => new Date(t).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
function cardHTML(o, isNew, later) {
  const phone = o.customer_phone ? `· <a href="tel:${esc(o.customer_phone)}">${esc(o.customer_phone)}</a>` : "";
  return `
    <div class="card s-${o.status}${isNew ? " flash" : ""}" data-id="${o.id}">
      <div class="card-head">
        <span class="ticket">#${o.num}</span>
        <span class="ago" data-created="${o.created}">${timeAgo(o.created)}</span>
      </div>
      <div class="when">${o.pickup ? "Pickup " + clock(o.pickup) : "As soon as possible"}</div>
      <div class="cust">${esc(o.customer_name || "Guest")} ${phone}</div>
      <ul class="items">${o.items.map(itemLine).join("")}</ul>
      ${o.notes ? `<p class="note">📝 ${esc(o.notes)}</p>` : ""}
      <div class="card-foot">
        <span class="total">${money(o.total)}</span>
        <div class="acts">
          ${o.status !== "new" ? `<button class="btn undo" data-back="${o.id}">↩</button>` : ""}
          <button class="btn ${later ? "ghost" : o.status === "ready" ? "done" : ""}" data-next="${o.id}" data-status="${o.status}">${later ? "Start early" : NEXT_LABEL[o.status]}</button>
        </div>
      </div>
    </div>`;
}
const wanted = (o) => (o.pickup || shopTime(o.created)).slice(0, 16);   // no pickup time: they've been waiting since they ordered
const dayLabel = (day) => new Date(day + "T00:00").toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });

/** Today's orders go on the board; orders for another day wait under "Coming up". */
function render(active, fresh) {
  const today = shopToday();
  const sorted = [...active].sort((a, b) => wanted(a).localeCompare(wanted(b)) || a.num - b.num);
  // Once started, an order is on the board whatever day it is for
  const later = sorted.filter((o) => o.status === "new" && o.due > today);
  const board = sorted.filter((o) => !later.includes(o));
  ["new", "preparing", "ready"].forEach((s) => {
    const list = board.filter((o) => o.status === s);
    $("#col-" + s).innerHTML = list.map((o) => cardHTML(o, fresh.has(o.id))).join("");
    $("#count-" + s).textContent = list.length;
  });
  const days = {}; later.forEach((o) => (days[o.due] = days[o.due] || []).push(o));
  $("#later").hidden = !later.length;
  $("#count-later").textContent = later.length;
  $("#laterDays").innerHTML = Object.keys(days).sort().map((k) => `
    <h3>${dayLabel(k)}</h3>
    <div class="later-cards">${days[k].map((o) => cardHTML(o, fresh.has(o.id), true)).join("")}</div>`).join("");
  $("#empty").hidden = active.length > 0;
}

/* ---- Data --------------------------------------------------------------
   The board needs tonight's orders and any for later nights. That list is
   loaded once and then every few minutes; in between we only ask for what
   changed, which keeps the 8-second check light on the free plan's allowance. */
const FULL_EVERY = 5 * 60000;
let cache = new Map(), lastFull = 0, knownIds = null, shown = "";

async function pull() {
  if (cache.size && Date.now() - lastFull < FULL_EVERY) {
    (await changedSince([...cache.values()])).forEach((o) => cache.set(o.id, o)); return;
  }
  const all = await orders((q) => q.gte("due", shopToday()).order("created"));
  cache = new Map(all.map((o) => [o.id, o])); lastFull = Date.now();
}
async function refresh() {
  if (!running) return;
  try { await pull(); setConn(true); } catch (e) { setConn(false); return; }
  if (!running) return;
  const today = shopToday(), all = [...cache.values()];
  $("#statCount").textContent = all.filter((o) => o.due === today).length;
  const active = all.filter((o) => o.status !== "done" && o.due >= today);
  // Ding when a genuinely new order appears (works via the live link OR the 8-second check)
  const fresh = new Set(knownIds ? active.filter((o) => o.status === "new" && !knownIds.has(o.id)).map((o) => o.id) : []);
  if (fresh.size) ding();
  knownIds = new Set(all.map((o) => o.id));
  // Redraw only when something changed, so a button never moves under a finger
  const now = today + JSON.stringify(active); if (now !== shown) { shown = now; render(active, fresh); }
}
function setConn(ok) {
  $("#conn").classList.toggle("down", !ok);
  $("#connText").textContent = ok ? "Live" : "Offline";
}

/* ---- Actions ----------------------------------------------------------- */
document.addEventListener("click", async (e) => {
  const next = e.target.closest("[data-next]");
  const back = e.target.closest("[data-back]");
  if (next) {
    const id = next.getAttribute("data-next");
    const status = NEXT[next.getAttribute("data-status")];
    next.disabled = true;
    try { await setStatus(id, status); scheduleRefresh(); } catch (err) { next.disabled = false; setConn(false); }
    return;
  }
  if (back) {
    const id = back.getAttribute("data-back");
    const card = back.closest(".card");
    const cur = card.className.match(/s-(\w+)/)[1];
    const prev = { preparing: "new", ready: "preparing" }[cur] || "new";
    back.disabled = true;
    try { await setStatus(id, prev); scheduleRefresh(); } catch (err) { back.disabled = false; setConn(false); }
  }
});

/* ---- Live -------------------------------------------------------------- */
let refreshT = null, running = false, timers = [], link = null;
function scheduleRefresh() { clearTimeout(refreshT); refreshT = setTimeout(refresh, 120); }

async function start() {
  if (running) return;
  running = true;
  let role = "";                                   // stays "" when offline: the board opens and keeps trying
  try { role = await myRole(); } catch (e) { setConn(false); }
  if (role === null) {
    await signOut();
    $("#loginErr").textContent = "This login isn't approved for the kitchen yet. Ask the owner to add it."; $("#loginErr").hidden = false;
    return;
  }
  showApp(true);
  $("#reportsLink").hidden = role !== "admin";     // the reports are for admins only
  await refresh();
  // Live link: orders show up at once. If it drops, the 8-second check carries on without it.
  link = sb.channel("kitchen").on("postgres_changes", { event: "*", schema: "public", table: "kz_orders" }, (e) => { if (e.eventType === "DELETE") lastFull = 0; scheduleRefresh(); }).subscribe();
  timers = [
    setInterval(refresh, 8000),
    setInterval(() => document.querySelectorAll(".ago").forEach((el) => (el.textContent = timeAgo(el.getAttribute("data-created")))), 30000)   // keep "Xm ago" fresh
  ];
}
function stop() {
  running = false; timers.forEach(clearInterval); timers = []; if (link) sb.removeChannel(link); link = null;
  cache = new Map(); lastFull = 0; knownIds = null; shown = ""; closeHistory(); showApp(false);
}

/* ---- Boot -------------------------------------------------------------- */
if (await signedIn()) start(); else showApp(false);

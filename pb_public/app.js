/* ============================================================================
   KITOZ BURGER — Kitchen dashboard
   Connects to the PocketBase backend that serves this page, shows live orders,
   and lets staff move them New → Preparing → Ready → Done.
   ========================================================================== */

import { dayStart, isAsap, pickupOf, dueDay, seqNumbers } from "./orders.js?v=1";

// PocketBase SDK (real from CDN, or a mock injected for local testing)
let PocketBase = window.__PB_MOCK__;
if (!PocketBase) {
  PocketBase = (await import("https://cdn.jsdelivr.net/npm/pocketbase@0.21.5/dist/pocketbase.es.mjs")).default;
}
const pb = new PocketBase(window.location.origin);
pb.autoCancellation(false);

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const money = (n) => "$" + Number(n || 0).toFixed(2);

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
  const btn = $("#loginBtn"); btn.disabled = true; $("#loginErr").hidden = true;
  try {
    await pb.collection("users").authWithPassword($("#email").value.trim(), $("#password").value);
    start();
  } catch (err) {
    $("#loginErr").textContent = "Wrong email or password."; $("#loginErr").hidden = false;
  } finally { btn.disabled = false; }
});

$("#logout").addEventListener("click", () => { pb.authStore.clear(); showApp(false); });

$("#soundToggle").addEventListener("click", () => {
  soundOn = !soundOn; $("#soundToggle").textContent = soundOn ? "🔔 On" : "🔕 Off"; initAudio();
});

/* ---- Order history ----------------------------------------------------- */
async function openHistory() {
  $("#histOverlay").hidden = false;
  $("#histPanel").classList.add("open");
  $("#histBody").innerHTML = `<p class="hist-empty">Loading…</p>`;
  try {
    const res = await pb.collection("orders").getList(1, 200, { sort: "-created" });
    const hmap = seqNumbers(res.items || []);          // number from further back than we list
    const items = (res.items || []).slice(0, 100);
    $("#histBody").innerHTML = items.length
      ? items.map((o) => {
          const its = Array.isArray(o.items) ? o.items : [];
          const line = its.map((i) => `${i.qty || 1}× ${esc(i.name)}`).join(", ");
          const t = new Date(o.created).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
          return `<div class="hist-item s-${o.status}">
            <div class="hist-top"><span class="ticket">#${hmap[o.id] != null ? hmap[o.id] : esc(o.id).slice(-4).toUpperCase()}</span>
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
  return `<li><span class="q">${it.qty || 1}×</span> ${base}${mod ? `<span class="mod">${mod}</span>` : ""}</li>`;
}
const clock = (d) => d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
// The pickup time has its own line on the card, so don't repeat it in the note
const noteOf = (o) => (pickupOf(o) ? String(o.notes || "").replace(/^(?:Pickup|Recoger): .*?(?:[AP]M|[ap]\.\s?m\.)\.?\s*/, "") : o.notes);
function cardHTML(o, isNew, later) {
  const pick = pickupOf(o), note = noteOf(o);
  const items = Array.isArray(o.items) ? o.items : [];
  const phone = o.customer_phone ? `· <a href="tel:${esc(o.customer_phone)}">${esc(o.customer_phone)}</a>` : "";
  return `
    <div class="card s-${o.status}${isNew ? " flash" : ""}" data-id="${o.id}">
      <div class="card-head">
        <span class="ticket">${ticketOf(o)}</span>
        <span class="ago" data-created="${o.created}">${timeAgo(o.created)}</span>
      </div>
      ${pick ? `<div class="when">Pickup ${clock(pick)}</div>` : isAsap(o) ? `<div class="when">As soon as possible</div>` : ""}
      <div class="cust">${esc(o.customer_name || "Guest")} ${phone}</div>
      <ul class="items">${items.map(itemLine).join("")}</ul>
      ${note ? `<p class="note">📝 ${esc(note)}</p>` : ""}
      <div class="card-foot">
        <span class="total">${money(o.total)}</span>
        <div class="acts">
          ${o.status !== "new" ? `<button class="btn undo" data-back="${o.id}">↩</button>` : ""}
          <button class="btn ${later ? "ghost" : o.status === "ready" ? "done" : ""}" data-next="${o.id}" data-status="${o.status}">${later ? "Start early" : NEXT_LABEL[o.status]}</button>
        </div>
      </div>
    </div>`;
}
const wanted = (o) => pickupOf(o) || new Date(o.created);   // no pickup time: they've been waiting since they ordered
const dayLabel = (d) => d.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });

/** Today's orders go on the board; orders for another day wait under "Coming up". */
function render(active, fresh) {
  const today = dayStart(Date.now()).getTime();
  const sorted = [...active].sort((a, b) => wanted(a) - wanted(b));
  // Once started, an order is on the board whatever day it is for
  const later = sorted.filter((o) => o.status === "new" && dueDay(o).getTime() > today);
  const board = sorted.filter((o) => !later.includes(o));
  ["new", "preparing", "ready"].forEach((s) => {
    const list = board.filter((o) => o.status === s);
    $("#col-" + s).innerHTML = list.map((o) => cardHTML(o, fresh.has(o.id))).join("");
    $("#count-" + s).textContent = list.length;
  });
  const days = {}; later.forEach((o) => { const k = dueDay(o).getTime(); (days[k] = days[k] || []).push(o); });
  $("#later").hidden = !later.length;
  $("#count-later").textContent = later.length;
  $("#laterDays").innerHTML = Object.keys(days).sort((a, b) => a - b).map((k) => `
    <h3>${dayLabel(new Date(+k))}</h3>
    <div class="later-cards">${days[k].map((o) => cardHTML(o, fresh.has(o.id), true)).join("")}</div>`).join("");
  $("#empty").hidden = active.length > 0;
}

let seqMap = {};
function ticketOf(o) { return "#" + (seqMap[o.id] != null ? seqMap[o.id] : esc(o.id).slice(-4).toUpperCase()); }

/* ---- Data --------------------------------------------------------------
   Orders can come in days ahead, so we look back further than today. The full
   list is loaded once and then every few minutes; in between we only ask for
   what changed, which keeps the 8-second check light.                        */
const LOOK_BACK_DAYS = 45, FULL_EVERY = 5 * 60000;
const stamp = (ms) => new Date(ms).toISOString().replace("T", " ");
let cache = new Map(), lastFull = 0, knownIds = null, shown = "";

async function pull(full) {
  const list = (filter) => pb.collection("orders").getFullList({ filter, sort: "created" });
  const newest = Math.max(0, ...[...cache.values()].map((o) => new Date(o.updated || 0).getTime() || 0));
  if (!full && newest && Date.now() - lastFull < FULL_EVERY) {
    try { (await list(`updated >= "${stamp(newest - 10000)}"`)).forEach((o) => cache.set(o.id, o)); return; } catch (e) { /* load everything instead */ }
  }
  const all = await list(`created >= "${stamp(dayStart(Date.now()).getTime() - LOOK_BACK_DAYS * 864e5)}"`);
  cache = new Map(all.map((o) => [o.id, o])); lastFull = Date.now();
}
async function refresh(full) {
  try { await pull(full === true); setConn(true); } catch (e) { setConn(false); return; }
  const today = dayStart(Date.now()).getTime(), all = [...cache.values()];
  seqMap = seqNumbers(all);
  $("#statCount").textContent = all.filter((o) => dueDay(o).getTime() === today).length;
  const active = all.filter((o) => o.status !== "done" && dueDay(o).getTime() >= today);
  // Ding when a genuinely new order appears (works via realtime OR polling)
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
    try { await pb.collection("orders").update(id, { status }); scheduleRefresh(); } catch (err) { next.disabled = false; }
    return;
  }
  if (back) {
    const id = back.getAttribute("data-back");
    const card = back.closest(".card");
    const cur = card.className.match(/s-(\w+)/)[1];
    const prev = { preparing: "new", ready: "preparing" }[cur] || "new";
    try { await pb.collection("orders").update(id, { status: prev }); scheduleRefresh(); } catch (err) {}
  }
});

/* ---- Live -------------------------------------------------------------- */
let refreshT = null;
function scheduleRefresh() { clearTimeout(refreshT); refreshT = setTimeout(refresh, 120); }

async function start() {
  showApp(true);
  // Show the Reports link only to admins/owners
  const role = pb.authStore.model && pb.authStore.model.role;
  if (role === "admin" || role === "owner") $("#reportsLink").hidden = false;
  await refresh();
  // Realtime push (instant) — best effort; some hosts drop SSE over HTTP/2
  try {
    await pb.collection("orders").subscribe("*", (e) => { if (e && e.action === "delete") lastFull = 0; scheduleRefresh(); });
  } catch (e) { setConn(false); }
  // Polling fallback so the board stays live even if realtime SSE fails
  setInterval(() => refresh(), 8000);
  // keep "Xm ago" labels fresh
  setInterval(() => document.querySelectorAll(".ago").forEach((el) => (el.textContent = timeAgo(el.getAttribute("data-created")))), 30000);
}

/* ---- Boot -------------------------------------------------------------- */
if (pb.authStore.isValid) start(); else showApp(false);

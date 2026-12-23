/* ============================================================================
   KITOZ BURGER — Admin / reporting
   Revenue and order reporting for owners/managers. Requires an admin role.
   ========================================================================== */
import { sb, signIn, signOut, signedIn, myRole, orders, changedSince, dayStart, esc, money } from "./db.js?v=5";

const $ = (s) => document.querySelector(s);
const money0 = (n) => "$" + Math.round(Number(n || 0)).toLocaleString();

function showApp(on) { $("#app").hidden = !on; $("#login").hidden = on; }

/* ---- Auth -------------------------------------------------------------- */
$("#loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = $("#loginBtn"), err = $("#loginErr"); btn.disabled = true; err.hidden = true;
  const problem = await signIn($("#email").value.trim(), $("#password").value);
  btn.disabled = false;
  if (problem) { err.textContent = problem; err.hidden = false; } else enter();
});
$("#logout").addEventListener("click", signOut);
sb.auth.onAuthStateChange((event) => { if (event === "SIGNED_OUT") { clearInterval(timer); held.clear(); showApp(false); } });
$("#refresh").addEventListener("click", loadReport);

/* ---- Helpers ----------------------------------------------------------- */
const baseName = (n) => String(n || "").split(/ — | \(/)[0].trim();

let allOrders = [], timer = 0;
const held = new Map();

/* ---- Report ------------------------------------------------------------ */
async function loadReport() {
  // Everything once, then only what changed since
  try { (held.size ? await changedSince([...held.values()]) : await orders((q) => q.order("created"))).forEach((o) => held.set(o.id, o)); }
  catch (e) { $("#refresh").textContent = "⚠ Offline, retry"; return; }
  $("#refresh").textContent = "↻ Refresh";
  report([...held.values()].sort((a, b) => Date.parse(b.created) - Date.parse(a.created)));
}
function report(orders) {
  allOrders = orders;

  const now = Date.now();
  const t0 = dayStart(now).getTime();
  const d7 = now - 7 * 864e5, d30 = now - 30 * 864e5;
  const sum = (arr) => arr.reduce((s, o) => s + (o.total || 0), 0);
  const inRange = (from) => orders.filter((o) => new Date(o.created).getTime() >= from);

  const today = inRange(t0), last7 = inRange(d7), last30 = inRange(d30);
  const avg = orders.length ? sum(orders) / orders.length : 0;
  set("revToday", money0(sum(today))); set("ordToday", `${today.length} orders`);
  set("rev7", money0(sum(last7)));     set("ord7", `${last7.length} orders`);
  set("rev30", money0(sum(last30)));   set("ord30", `${last30.length} orders`);
  set("revAll", money0(sum(orders)));  set("ordAll", `${orders.length} orders · avg ${money(avg)}`);

  renderChart(orders);
  renderHours(orders);
  renderWeekday(orders);
  renderTopItems(last30);
  renderRecent(orders.slice(0, 12));
}

function renderHours(orders) {
  const hours = new Array(24).fill(0);
  orders.forEach((o) => (hours[new Date(o.created).getHours()] += 1));
  let lo = 10, hi = 22;
  hours.forEach((c, h) => { if (c) { lo = Math.min(lo, h); hi = Math.max(hi, h); } });
  const max = Math.max(1, ...hours);
  const slots = [];
  for (let h = lo; h <= hi; h++) slots.push({ h, c: hours[h] });
  $("#hoursChart").innerHTML = slots.map((s) => {
    const ht = Math.round((s.c / max) * 100);
    const lbl = (s.h % 12 || 12) + (s.h < 12 ? "a" : "p");
    return `<div class="bar" style="height:${Math.max(ht, 1)}%" title="${lbl}: ${s.c} orders"><b>${s.c || ""}</b><span>${lbl}</span></div>`;
  }).join("");
}

function renderWeekday(orders) {
  const names = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
  const rev = new Array(7).fill(0);
  orders.forEach((o) => (rev[new Date(o.created).getDay()] += o.total || 0));
  const max = Math.max(1, ...rev);
  $("#weekdayChart").innerHTML = rev.map((r, i) => {
    const ht = Math.round((r / max) * 100);
    return `<div class="bar" style="height:${Math.max(ht, 1)}%" title="${names[i]}: ${money(r)}"><b>${r ? "$" + Math.round(r) : ""}</b><span>${names[i]}</span></div>`;
  }).join("");
}

/* ---- CSV export -------------------------------------------------------- */
// A leading ' stops a spreadsheet from running text a customer typed as a formula
function csvCell(v) { v = String(v == null ? "" : v).replace(/^(?=[=@\t]|[+-](?![\d\s(]))/, "'"); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
function exportCSV() {
  const rows = [["Order#", "Date", "Customer", "Phone", "Items", "Total", "Status", "Pickup"]];
  allOrders.forEach((o) => {
    const items = o.items.map((i) => `${i.qty}x ${i.name}`).join("; ");
    rows.push([o.num, new Date(o.created).toLocaleString(), o.customer_name || "", o.customer_phone || "", items, (o.total || 0).toFixed(2), o.status, o.pickup ? new Date(o.pickup).toLocaleString() : ""]);
  });
  const csv = rows.map((r) => r.map(csvCell).join(",")).join("\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  a.download = `kitoz-orders-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click(); URL.revokeObjectURL(a.href);
}
$("#exportBtn").addEventListener("click", exportCSV);
function set(id, v) { $("#" + id).textContent = v; }

function renderChart(orders) {
  const days = [];
  for (let i = 13; i >= 0; i--) { const d = dayStart(Date.now() - i * 864e5); days.push({ d, rev: 0 }); }
  orders.forEach((o) => {
    const ds = dayStart(o.created).getTime();
    const slot = days.find((x) => x.d.getTime() === ds);
    if (slot) slot.rev += o.total || 0;
  });
  const max = Math.max(1, ...days.map((x) => x.rev));
  $("#chart").innerHTML = days.map((x) => {
    const h = Math.round((x.rev / max) * 100);
    const lbl = x.d.toLocaleDateString(undefined, { weekday: "short" }).slice(0, 2);
    return `<div class="bar" style="height:${Math.max(h, 1)}%" title="${x.d.toLocaleDateString()} — ${money(x.rev)}">
      <b>${x.rev ? "$" + Math.round(x.rev) : ""}</b><span>${lbl}</span></div>`;
  }).join("");
}

function renderTopItems(orders) {
  const map = Object.create(null);
  orders.forEach((o) => o.items.forEach((it) => {
    const k = baseName(it.name); if (!k) return;
    map[k] = map[k] || { qty: 0, rev: 0 };
    map[k].qty += it.qty; map[k].rev += it.qty * it.price;
  }));
  const rows = Object.entries(map).sort((a, b) => b[1].rev - a[1].rev).slice(0, 10);
  $("#topItems").innerHTML = rows.length
    ? rows.map(([n, v]) => `<tr><td>${esc(n)}</td><td class="num">${v.qty}</td><td class="num">${money(v.rev)}</td></tr>`).join("")
    : `<tr><td colspan="3" style="color:var(--muted)">No orders yet.</td></tr>`;
}

function renderRecent(orders) {
  $("#recent").innerHTML = orders.length
    ? orders.map((o) => {
        const n = o.items.reduce((s, i) => s + i.qty, 0);
        const t = new Date(o.created).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
        return `<tr><td class="num">#${o.num}</td><td>${t}</td><td>${esc(o.customer_name || "Guest")}</td><td class="num">${n}</td><td class="num">${money(o.total)}</td><td><span class="pill s-${o.status}">${o.status}</span></td></tr>`;
      }).join("")
    : `<tr><td colspan="6" style="color:var(--muted)">No orders yet.</td></tr>`;
}

/* ---- Enter ------------------------------------------------------------- */
async function enter() {
  let role = "";
  try { role = await myRole(); } catch (e) { $("#loginErr").textContent = "Can't connect. Check the internet and try again."; $("#loginErr").hidden = false; showApp(false); return; }
  showApp(true);
  $("#denied").hidden = role === "admin"; $("#report").hidden = role !== "admin"; $("#exportBtn").hidden = $("#refresh").hidden = role !== "admin";
  if (role !== "admin") return;
  loadReport();
  clearInterval(timer); timer = setInterval(loadReport, 60000);
}

/* ---- Boot -------------------------------------------------------------- */
if (await signedIn()) enter(); else showApp(false);

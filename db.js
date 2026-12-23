/* ============================================================================
   KITOZ BURGER — Orders database (Supabase), shared by the kitchen and admin pages
   The key below is the public one, made to be seen. What each person may read
   or change is decided in the database: see supabase/orders.sql.
   ========================================================================== */
import { createClient } from "./vendor/supabase.js?v=2.121.0";

const URL = "https://jwjckgwfhpslrhxfrubw.supabase.co";
const KEY = "sb_publishable_q5r0XVTDTDj46IZsWKUAeQ_wljutxBf";
const SHOP_ZONE = "America/Los_Angeles";

// Its own storageKey, because other apps on the same address and project also
// keep a login in this browser, and one must not replace the other.
export const sb = createClient(URL, KEY, {
  auth: { storageKey: "kitoz-kitchen", detectSessionInUrl: false },
  db: { retry: false, timeout: 7000 }   // the pages check again by themselves, and "Offline" must show quickly
});

/** Signs in. Returns "" or what to tell the person. */
export async function signIn(email, password) {
  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (!error) return "";
  return error.code === "invalid_credentials" ? "Wrong email or password." : error.status ? error.message : "Can't connect. Check the internet and try again.";
}
// "local": sign out of this screen only, not of every device or app using this login
export const signOut = () => sb.auth.signOut({ scope: "local" });
export const signedIn = async () => !!(await sb.auth.getSession()).data.session;

/** "admin", "staff", or null if this login isn't approved for the kitchen. Throws when offline. */
export async function myRole() {
  const { data, error } = await sb.from("kz_staff").select("role").maybeSingle();
  if (error) throw error;
  return data ? data.role : null;
}

/* Anyone can send an order, so nothing in it is trusted to be the right type */
const num = (v, d) => (Number.isFinite(+v) ? +v : d);
const clean = (o) => ({ ...o, total: num(o.total, 0), items: (Array.isArray(o.items) ? o.items : []).map((i) => ({ name: String(i?.name ?? ""), qty: num(i?.qty, 1) || 1, price: num(i?.price, 0) })) });

/** Runs a query on the orders table, however many pages it takes. */
export async function orders(query) {
  const out = [], PAGE = 1000;
  for (;;) {
    const { data, error } = await query(sb.from("kz_orders").select("*")).range(out.length, out.length + PAGE - 1);
    if (error) throw error;
    out.push(...data.map(clean));
    if (data.length < PAGE) return out;
  }
}
export async function latest(n) {
  const { data, error } = await sb.from("kz_orders").select("*").order("created", { ascending: false }).limit(n);
  if (error) throw error;
  return data.map(clean);
}
/** Orders changed since the newest one we hold, with some overlap to be safe. */
export async function changedSince(held) {
  const newest = Math.max(0, ...held.map((o) => Date.parse(o.updated)));
  return orders((q) => q.gte("updated", new Date(newest - 10000).toISOString()).order("created"));
}
export async function setStatus(id, status) {
  const { data, error } = await sb.from("kz_orders").update({ status }).eq("id", id).select("id");
  if (error || !data.length) throw error || new Error("Not saved");
}

/* ---- Days and times, on the shop's clock ------------------------------- */
const parts = new Intl.DateTimeFormat("en-CA", { timeZone: SHOP_ZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
/** "2026-12-25T16:30", the same shape as an order's pickup time */
export function shopTime(d = new Date()) {
  const p = {}; parts.formatToParts(new Date(d)).forEach((x) => (p[x.type] = x.value));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
export const shopToday = () => shopTime().slice(0, 10);
export const dayStart = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
export const money = (n) => "$" + Number(n || 0).toFixed(2);

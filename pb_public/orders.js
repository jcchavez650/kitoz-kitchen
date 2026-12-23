/* ============================================================================
   KITOZ BURGER — Which day an order is for
   Shared by the kitchen board and the admin page, so both show the same #.

   The customer site puts the pickup time on the first item of each order:
     items[0].pickup = "2026-12-25T16:30"   shop time
     items[0].pickup = "asap"               ordered while open, wants it now
   Orders without it (older copies of the site) count for the day they were
   placed, or the next open day if that wasn't one.
   ========================================================================== */
const OPEN_DAYS = [5, 6];   // 0 Sunday … 5 Friday, 6 Saturday. Only used for orders without a pickup time.

export const dayStart = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const raw = (o) => String((Array.isArray(o.items) && o.items[0] && o.items[0].pickup) || "");

/** The chosen pickup time, or null for "as soon as it's ready". */
export function pickupOf(o) {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(raw(o))) return null;
  const d = new Date(raw(o)); return isNaN(d) ? null : d;
}
export const isAsap = (o) => raw(o) === "asap";
/** Midnight of the day the order is for. */
export function dueDay(o) {
  const p = pickupOf(o); if (p) return dayStart(p);
  const d = dayStart(o.created);
  if (!isAsap(o)) while (!OPEN_DAYS.includes(d.getDay())) d.setDate(d.getDate() + 1);
  return d;
}
/** Numbers start at #1 for each pickup day and never change once given. */
export function seqNumbers(orders) {
  const perDay = {}, map = {};
  [...orders].sort((a, b) => new Date(a.created) - new Date(b.created))
    .forEach((o) => { const k = dueDay(o).toDateString(); map[o.id] = perDay[k] = (perDay[k] || 0) + 1; });
  return map;
}

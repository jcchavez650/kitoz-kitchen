# Kitoz Burger: kitchen screen and reports

Shows online orders as they come in. Staff move them New → Preparing → Ready → Done.

```
Customer site (GitHub Pages) ── order ──► Supabase ◄── live ──► Kitchen screen (GitHub Pages)
```

- **Kitchen:** https://jcchavez650.github.io/kitoz-kitchen/
- **Reports (admin only):** https://jcchavez650.github.io/kitoz-kitchen/admin.html

Tonight's orders are on the board, sorted by pickup time. Orders for a later night wait under
**Coming up**. Ticket numbers start at #1 each night.

## Turning on the page (once)

Repo **Settings → Pages → Build and deployment → Deploy from a branch → `main`, `/ (root)` → Save.**
Every push to `main` then updates it within a few minutes.

## Adding someone to the kitchen

1. Supabase → the project → **Authentication → Users → Add user → Create new user**.
   Enter an email and password and leave **Auto Confirm User** on.
2. Approve that login: **SQL Editor**, with their email. Use `'admin'` instead of `'staff'` if they
   should also see the reports.

   ```sql
   insert into public.kz_staff (user_id, role)
   select id, 'staff' from auth.users where email = 'person@example.com';
   ```

A login that isn't approved can't see any orders. To remove someone:

```sql
delete from public.kz_staff where user_id = (select id from auth.users where email = 'person@example.com');
```

Use a separate login for the kitchen tablet. The project is shared with other apps, so a personal
login on a shared tablet would also open those.

## Files

| File | What it is |
|---|---|
| `index.html`, `app.js` | the kitchen screen |
| `admin.html`, `admin.js` | the reports |
| `db.js` | sign-in, reading and updating orders |
| `app.css` | the look of both pages |
| `supabase/orders.sql` | the tables and who may do what, already applied |
| `vendor/supabase.js` | supabase-js 2.121.0, bundled so the screen doesn't depend on another site |
| `Dockerfile` | only for getting old orders off Railway |

After changing a `.js` or `.css` file, raise its `?v=` number in the pages (and for `db.js`, in
`app.js` and `admin.js`), so tablets don't keep the old copy.

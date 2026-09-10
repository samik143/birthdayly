# Birthdayly (Web + Supabase)

A multi-user version of Birthdayly: real accounts, a shared Postgres
database (via Supabase), and one admin account that can see every user's
data. Everyone else only ever sees their own.

## What changed from the local-only version

- **Accounts** -- sign up / sign in with email + password (`src/context/AuthContext.jsx`, `src/components/AuthScreen.jsx`).
- **Real database** -- birthdays, message template, and settings now live in
  Postgres, not `localStorage`. Every read/write in `App.jsx` goes through
  `supabase.from(...)` calls instead.
- **Row Level Security** -- enforced by the *database itself* (not just the
  app's code) via `supabase/schema.sql`: a normal user's queries can only
  ever touch their own rows; an admin's queries can read everyone's.
- **Admin panel** -- a new "Admin" tab (visible only to admin accounts)
  listing every signed-up user and what they've saved. Read-only by design.

## One-time setup

### 1. Create a Supabase project
Go to [supabase.com](https://supabase.com), sign up, and create a new
project (the free tier is plenty for this). Wait for it to finish
provisioning (~2 minutes).

### 2. Run the schema
In your project's dashboard: **SQL Editor -> New query**. Paste in the
entire contents of `supabase/schema.sql` from this folder, and click Run.
This creates the `profiles`, `people`, and `settings` tables plus every
security policy.

### 3. Connect the app to your project
In the dashboard: **Project Settings -> API**. Copy the **Project URL** and
the **anon public** key.

```bash
cp .env.example .env
```
Open `.env` and paste those two values in.

### 4. Install and run
```bash
npm install
npm run dev
```
Open the URL Vite prints, and sign up for an account right inside the app.

### 5. Make yourself the admin
Signing up creates your row in `profiles` automatically, but everyone
starts as a normal (non-admin) user -- including you. Back in the SQL
Editor, run:
```sql
update public.profiles set is_admin = true where email = 'you@example.com';
```
using the exact email you signed up with. Sign out and back in (or just
refresh) and you'll see a new "Admin" tab in the nav bar.

## How the multi-user model works

- Every row in `people` and `settings` has a `user_id` column.
- Postgres itself (via the RLS policies in `schema.sql`) blocks a normal
  user's queries from ever returning another user's rows -- this isn't
  something the React code enforces, so there's no client-side bug that
  could accidentally leak someone else's data.
- Admins get an *additional* read-only policy that lets their queries see
  every row, which is what powers the Admin tab. Admins currently **cannot**
  edit or delete another user's entries -- only read that they exist. If you
  want moderation powers (e.g. deleting an abusive entry), that's a
  deliberate follow-up: add an `update`/`delete` policy for admins in
  `people`, mirroring the existing `select` one.

## Known limitations / next steps

- **Photos are stored as base64 text** directly in the `people` table, same
  as the local-only version -- functional, but not how you'd do this at real
  scale (Supabase Storage, with the `people` table holding just a URL, would
  be the production-grade version. Happy to build that next if you want it).
- **No password reset flow yet** -- Supabase Auth supports it, but the UI
  for it isn't built into `AuthScreen.jsx` yet.
- **Deploying**: `npm run build` still produces a static `dist/` folder you
  can host anywhere (Netlify, Vercel, etc.) -- just make sure your `.env`
  values are set as environment variables in whatever host you use, since
  `.env` itself is gitignored and won't be deployed with your code.
# birthdayly

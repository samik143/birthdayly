# Birthdayly (Web + Supabase)

A multi-user version of Birthdayly: real accounts, a shared Postgres
database (via Supabase), and one admin account that can see every user's
data. Everyone else only ever sees their own.

## What changed from the local-only version

- **Accounts** -- sign up / sign in with email + password (`src/context/AuthContext.jsx`, `src/components/AuthScreen.jsx`).
- **Real database** -- birthdays, message template, and settings now live in
  Postgres, not `localStorage`. Every read/write in `App.jsx` goes through
  `supabase.from(...)` calls instead.Birthdayly 🎁

Birthdayly is a web app that helps you remember birthdays, anniversaries and other important dates. Save the people you care about, see what's coming up, and get a prompt the day before so you can send them a text.

Each person has their own account, so your list follows you to any computer where the app is set up with the same database.

Features
Dashboard: the next upcoming date, counts for this week and this month, and quick search.
Calendar: a monthly view of everyone's dates.
Three kinds of entries: birthdays, anniversaries and other events (yearly or one-time).
Reminders: the day before a date, the app offers a text message with the wording already filled in. You review it and send it from your own messaging app. Nothing is sent automatically.
Custom messages: edit the template for each kind of entry. {name} and {age} are filled in for you.
Photos: add a picture to any entry.
Bulk add: enter several birthdays at once.
Backups: export your list to a .json file and import it again.
Accounts: sign up and sign in with email and password.
Admin view: admins can see every account and its saved entries, without editing them.

Reminders need a saved phone number. Browser notifications appear only while the app is open in a tab.

How to use it
Create an account or sign in.
Click Add Birthday, or Bulk Add for several people.
Include a phone number for anyone you want to text.
Check the Dashboard for upcoming dates and reminders.
Built with
Part	Technology
Interface	React 18, Tailwind CSS, Lucide icons
Build tool	Vite
Accounts and database	Supabase (PostgreSQL)
Run it yourself

You need Node.js (current LTS) and a free Supabase account.

Download the code and open a terminal in the project folder.
Create a Supabase project. In its SQL Editor, run all of supabase/schema.sql once.
Create your settings file:
bash
cp .env.example .env      # Windows: copy .env.example .env

In .env, add your Project URL, and put your publishable key after VITE_SUPABASE_ANON_KEY=. Never use the secret key, and don't commit .env.

Set the sign-up link address. In Supabase, under Authentication → URL Configuration, set Site URL to http://localhost:5173.
Install and start:
bash
npm install
npm run dev
Open the address shown in the terminal.
Make yourself an admin

After signing up, run this in the Supabase SQL Editor, then refresh the app:

sql
update public.profiles set is_admin = true where email = 'you@example.com';
Privacy

Database rules (Row Level Security) limit regular users to their own entries. Admins can read every user's entries, including names, dates, phone numbers and photos.

Project layout
src/
  App.jsx                  Main screens and features
  main.jsx                 Entry point and sign-in gate
  components/              Sign-in screen and admin view
  context/AuthContext.jsx  Tracks who is signed in
  lib/supabaseClient.js    Database connection
supabase/schema.sql        Tables and security rules
Current limitations
No "Forgot password" screen.
Photos are stored directly in the database, which won't suit a large number of users.
Reminders don't arrive while the app is closed.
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


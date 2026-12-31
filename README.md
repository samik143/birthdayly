# Birthdayly 🎁

Birthdayly is a web app that helps you remember birthdays, anniversaries and other important dates. Save the people you care about, see what's coming up, and get a prompt the day before so you can send them a text.

Each person has their own account, so your list follows you to any computer where the app is set up with the same database.

## Features

- **Dashboard:** the next upcoming date, counts for this week and this month, and quick search.
- **Calendar:** a monthly view of everyone's dates.
- **Three kinds of entries:** birthdays, anniversaries and other events (yearly or one-time).
- **Reminders:** the day before a date, the app offers a text message with the wording already filled in. You review it and send it from your own messaging app. Nothing is sent automatically.
- **Custom messages:** edit the template for each kind of entry. `{name}` and `{age}` are filled in for you.
- **Photos:** add a picture to any entry.
- **Bulk add:** enter several birthdays at once.
- **Backups:** export your list to a `.json` file and import it again.
- **Accounts:** sign up and sign in with email and password.
- **Admin view:** admins can see every account and its saved entries, without editing them.

Reminders need a saved phone number. Browser notifications appear only while the app is open in a tab.

## How to use it

1. Create an account or sign in.
2. Click **Add Birthday**, or **Bulk Add** for several people.
3. Include a phone number for anyone you want to text.
4. Check the Dashboard for upcoming dates and reminders.

## Built with

| Part | Technology |
|---|---|
| Interface | React 18, Tailwind CSS, Lucide icons |
| Build tool | Vite |
| Accounts and database | Supabase (PostgreSQL) |

## Run it yourself

You need [Node.js](https://nodejs.org) (current LTS) and a free [Supabase](https://supabase.com) account.

1. **Download the code** and open a terminal in the project folder.
2. **Create a Supabase project.** In its SQL Editor, run all of `supabase/schema.sql` once.
3. **Create your settings file:**
   ```bash
   cp .env.example .env      # Windows: copy .env.example .env
   ```
   In `.env`, add your Project URL, and put your **publishable** key after `VITE_SUPABASE_ANON_KEY=`. Never use the secret key, and don't commit `.env`.
4. **Set the sign-up link address.** In Supabase, under Authentication → URL Configuration, set Site URL to `http://localhost:5173`.
5. **Install and start:**
   ```bash
   npm install
   npm run dev
   ```
6. **Open** the address shown in the terminal.

### Make yourself an admin

After signing up, run this in the Supabase SQL Editor, then refresh the app:

```sql
update public.profiles set is_admin = true where email = 'you@example.com';
```

## Privacy

Database rules (Row Level Security) limit regular users to their own entries. **Admins can read every user's entries**, including names, dates, phone numbers and photos.

## Project layout

```
src/
  App.jsx                  Main screens and features
  main.jsx                 Entry point and sign-in gate
  components/              Sign-in screen and admin view
  context/AuthContext.jsx  Tracks who is signed in
  lib/supabaseClient.js    Database connection
supabase/schema.sql        Tables and security rules
```

## Current limitations

- No "Forgot password" screen.
- Photos are stored directly in the database, which won't suit a large number of users.
- Reminders don't arrive while the app is closed.

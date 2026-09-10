-- ============================================================================
-- BIRTHDAYLY -- SUPABASE SCHEMA
-- Paste this whole file into your Supabase project's SQL Editor and click
-- "Run" once. It creates every table, every security rule, and the trigger
-- that sets new users up automatically. Safe to re-run from scratch on a
-- brand new project (it will error if you run it twice on the SAME project,
-- since the tables already exist -- that's expected, not a bug).
-- ============================================================================


-- ----------------------------------------------------------------------------
-- 1. PROFILES
-- Supabase Auth already has its own internal `auth.users` table (email,
-- password hash, etc.) that we're not allowed to modify directly. `profiles`
-- is OUR table, one row per user, linked to auth.users by a shared id. This
-- is where the `is_admin` flag lives -- auth.users has no concept of roles.
-- ----------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  is_admin boolean not null default false, -- YOU will flip this to true for your own account (see step 4 below)
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
-- RLS ("row level security") means: even though everyone shares this ONE
-- table, Postgres itself enforces who can see or touch which ROWS. Without
-- policies below, RLS being on means "nobody can access anything" by
-- default -- a safe starting point that we then open up deliberately.

-- Any signed-in user can read their OWN profile row (to check their own is_admin flag, etc).
create policy "profiles: read own"
  on public.profiles for select
  using (auth.uid() = id);


-- ----------------------------------------------------------------------------
-- 1b. is_admin() HELPER FUNCTION
-- The admin policies below need to check "is the CURRENT user an admin?" by
-- looking themselves up in `profiles`. Writing that as a direct subquery
-- inside a policy ON `profiles` causes "infinite recursion detected in
-- policy for relation profiles" -- checking the policy re-triggers the
-- policy, forever. A `security definer` function sidesteps this: it runs
-- with the permissions of the function's owner (not the signed-in user),
-- which bypasses RLS for this one lookup and breaks the loop.
-- ----------------------------------------------------------------------------
create function public.is_admin()
returns boolean
language sql
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles where id = auth.uid() and is_admin = true
  );
$$;

-- Admins can read EVERY profile row -- this is what powers the admin panel's user list.
create policy "profiles: admins read all"
  on public.profiles for select
  using (public.is_admin());


-- ----------------------------------------------------------------------------
-- 2. AUTO-CREATE A PROFILE ROW WHENEVER SOMEONE SIGNS UP
-- Without this, a person could sign up via Supabase Auth but never get a
-- matching `profiles` row, and the app would have nowhere to check is_admin.
-- This trigger runs automatically, inside the database, the instant a new
-- row appears in auth.users -- the app's JavaScript never has to remember
-- to do this itself.
-- ----------------------------------------------------------------------------
create function public.handle_new_user()
returns trigger
language plpgsql
security definer -- runs with elevated privileges so it can insert into `profiles` regardless of who's asking
set search_path = public
as $$
begin
  insert into public.profiles (id, email)
  values (new.id, new.email);
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();


-- ----------------------------------------------------------------------------
-- 3. PEOPLE  (the actual birthdays / anniversaries / events)
-- Every row belongs to exactly one user via user_id. This is the direct
-- database equivalent of the old `people` array that used to live in
-- localStorage -- same fields, just as table columns instead of JS object keys.
-- ----------------------------------------------------------------------------
create table public.people (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  dob date not null,
  phone text not null default '',
  photo text,                                    -- base64 image data, or null. See README for the Supabase Storage upgrade path.
  remind boolean not null default true,
  type text not null default 'birthday'
    check (type in ('birthday', 'anniversary', 'event')), -- mirrors the app's PERSON_TYPES
  repeating boolean not null default true,       -- only meaningful for type='event'; birthdays/anniversaries are always yearly
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index people_user_id_idx on public.people(user_id); -- speeds up "give me MY birthdays" lookups

alter table public.people enable row level security;

-- Ordinary users can do anything (read/add/edit/delete) to rows THEY own.
create policy "people: owner full access"
  on public.people for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Admins can READ every row, across every user -- this is what the admin
-- panel uses to show "everyone's birthdays," not just the admin's own.
create policy "people: admins read all"
  on public.people for select
  using (public.is_admin());


-- ----------------------------------------------------------------------------
-- 4. SETTINGS  (per-user message template + reminder toggle)
-- One row per user -- the database equivalent of the old `template` and
-- `autoTextsOn` localStorage keys.
-- ----------------------------------------------------------------------------
create table public.settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  template text not null default 'Happy Birthday, {name}! 🎉 You''re turning {age} today! Wishing you a wonderful day filled with joy and celebration. 🎂',
  template_anniversary text not null default 'Happy Anniversary, {name}! 💕 Celebrating {age} wonderful years today!',
  template_event text not null default 'Reminder: {name} is today!',
  auto_texts_on boolean not null default true
);

alter table public.settings enable row level security;

create policy "settings: owner full access"
  on public.settings for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);


-- ============================================================================
-- DONE. Two things left to do OUTSIDE this file:
--
-- 1. Make yourself an admin -- sign up in the app first (so your row in
--    `profiles` exists), then come back here and run:
--
--      update public.profiles set is_admin = true where email = 'you@example.com';
--
-- 2. Get your project's URL and anon key from
--    Project Settings -> API in the Supabase dashboard, and put them in
--    the app's .env file (see .env.example and the README).
-- ============================================================================

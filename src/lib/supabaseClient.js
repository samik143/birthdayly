// Creates ONE shared connection to your Supabase project, imported by
// everything else that needs to talk to the database or auth.
import { createClient } from "@supabase/supabase-js";

// Vite exposes any environment variable prefixed with VITE_ on
// import.meta.env -- these come from the .env file at the project root
// (copy .env.example to .env and fill in your own project's values).
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  // Fails loudly and early rather than letting every later Supabase call
  // fail with a confusing network error -- this is the #1 setup mistake.
  throw new Error(
    "Missing Supabase config. Copy .env.example to .env and fill in VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY from your Supabase project's Settings -> API page."
  );
}

// The "anon" key is safe to ship in client-side code (unlike a real secret
// key) -- it only grants whatever Row Level Security policies allow, which
// is exactly what supabase/schema.sql defines.
export const supabase = createClient(supabaseUrl, supabaseAnonKey);

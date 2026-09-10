import React, { createContext, useContext, useEffect, useState } from "react";
import { supabase } from "../lib/supabaseClient.js";

// Holds three things every other component might need: the current auth
// session (null if signed out), that user's `profiles` row (which carries
// is_admin), and whether we're still figuring either of those out on first
// load. Also exposes the three actions a person can take: sign up, sign in,
// sign out.
const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);   // null = signed out; otherwise Supabase's session object (has .user)
  const [profile, setProfile] = useState(null);   // the matching row from public.profiles (has is_admin)
  const [loading, setLoading] = useState(true);   // true until we've checked for an existing session once

  // Loads (or re-loads) the profiles row for whoever is currently signed in.
  async function loadProfile(userId) {
    const { data, error } = await supabase.from("profiles").select("*").eq("id", userId).single();
    if (error) {
      console.warn("Birthdayly: couldn't load profile", error);
      return;
    }
    setProfile(data);
  }

  useEffect(() => {
    // On first load, ask Supabase "is there already a valid session saved
    // in this browser?" (it persists sign-in across page refreshes on its own).
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      setSession(session);
      if (session) await loadProfile(session.user.id);
      setLoading(false);
    });

    // Also subscribe to FUTURE auth changes (sign in, sign out, token
    // refresh) so the whole app reacts live without needing a page reload.
    const { data: listener } = supabase.auth.onAuthStateChange(async (_event, newSession) => {
      setSession(newSession);
      if (newSession) await loadProfile(newSession.user.id);
      else setProfile(null);
    });

    return () => listener.subscription.unsubscribe(); // cleanup: stop listening if this component ever unmounts
  }, []);

  async function signUp(email, password) {
    const { error } = await supabase.auth.signUp({ email, password });
    // Note: the `on_auth_user_created` trigger in schema.sql creates the
    // matching `profiles` row automatically -- nothing else to do here.
    return { error };
  }

  async function signIn(email, password) {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    return { error };
  }

  async function signOut() {
    await supabase.auth.signOut();
  }

  return (
    <AuthContext.Provider value={{ session, profile, loading, signUp, signIn, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}

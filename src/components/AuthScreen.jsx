import React, { useState } from "react";
import { Gift } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";

export default function AuthScreen() {
  const { signIn, signUp } = useAuth();
  const [mode, setMode] = useState("signin"); // "signin" | "signup"
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");        // e.g. "check your email to confirm"
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setInfo("");
    setSubmitting(true);

    const { error } = mode === "signin" ? await signIn(email, password) : await signUp(email, password);

    if (error) {
      setError(error.message); // Supabase's own error text is already user-readable ("Invalid login credentials", etc.)
    } else if (mode === "signup") {
      // Depending on your Supabase project's Auth settings, new accounts
      // may need to confirm their email before their first sign-in works.
      setInfo("Account created. If email confirmation is on for this project, check your inbox before signing in.");
    }
    setSubmitting(false);
  }

  return (
    <div className="min-h-screen w-full bg-[#F7F8FB] flex items-center justify-center p-5">
      <div className="w-full max-w-sm">
        <div className="flex items-center justify-center gap-2 mb-8">
          <div className="w-9 h-9 rounded-lg bg-[#6D5AE6] flex items-center justify-center text-white">
            <Gift size={18} />
          </div>
          <span className="font-bold text-xl text-[#241E42]">Birthdayly</span>
        </div>

        <div className="bg-white border border-[#EBEDF3] rounded-2xl p-6">
          {/* Tab switcher between the two modes -- same form, different Supabase call underneath */}
          <div className="flex bg-[#F3F1FE] rounded-lg p-0.5 text-sm font-medium mb-5">
            <button
              type="button"
              onClick={() => { setMode("signin"); setError(""); setInfo(""); }}
              className={`flex-1 py-1.5 rounded-md transition-colors ${mode === "signin" ? "bg-white text-[#6D5AE6] shadow-sm" : "text-[#6B7280]"}`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => { setMode("signup"); setError(""); setInfo(""); }}
              className={`flex-1 py-1.5 rounded-md transition-colors ${mode === "signup" ? "bg-white text-[#6D5AE6] shadow-sm" : "text-[#6B7280]"}`}
            >
              Create Account
            </button>
          </div>

          <form onSubmit={handleSubmit}>
            <label className="block text-sm font-medium mb-1.5 text-[#374151]">Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full mb-4 px-3 py-2.5 rounded-xl border border-[#E2E4EC] bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#6D5AE6]/30"
            />

            <label className="block text-sm font-medium mb-1.5 text-[#374151]">Password</label>
            <input
              type="password"
              required
              minLength={6} // Supabase's own minimum
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === "signup" ? "At least 6 characters" : "••••••••"}
              className="w-full mb-4 px-3 py-2.5 rounded-xl border border-[#E2E4EC] bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#6D5AE6]/30"
            />

            {error && <p className="text-sm text-[#E8536B] mb-3">{error}</p>}
            {info && <p className="text-sm text-[#6D5AE6] mb-3">{info}</p>}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 rounded-xl bg-[#6D5AE6] text-white text-sm font-semibold hover:bg-[#5B48D1] disabled:opacity-60"
            >
              {submitting ? "Please wait..." : mode === "signin" ? "Sign In" : "Create Account"}
            </button>
          </form>
        </div>

        <p className="text-center text-xs text-[#9CA3AF] mt-4">
          Your birthdays are private to your account. An admin can see that your account exists, but not edit it
          for you.
        </p>
      </div>
    </div>
  );
}

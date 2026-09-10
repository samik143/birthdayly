import React from "react";                        // React itself -- needed to write JSX
import ReactDOM from "react-dom/client";           // the piece of React that talks to the browser DOM
import App from "./App.jsx";                       // the actual Birthdayly app (only reachable once signed in)
import { AuthProvider, useAuth } from "./context/AuthContext.jsx"; // tracks who's signed in
import AuthScreen from "./components/AuthScreen.jsx"; // the sign in / create account screen
import "./index.css";                              // load Tailwind's CSS so class names actually style things

// Sits between "is anyone signed in yet?" and the real app. Shows a blank
// loading state while that first check happens, the sign-in screen if
// nobody's signed in, and the real <App/> once there's a valid session.
function AuthGate() {
  const { session, loading } = useAuth();

  if (loading) {
    // Only shown for a moment while Supabase checks for an existing
    // session saved in this browser -- avoids a flash of the sign-in
    // screen for someone who's actually already logged in.
    return <div className="min-h-screen w-full bg-[#F7F8FB]" />;
  }

  return session ? <App /> : <AuthScreen />;
}

// Find the <div id="root"> from index.html, turn it into a React root, and
// render the whole tree inside it. AuthProvider wraps EVERYTHING so both
// AuthGate and (eventually) App can call useAuth() to reach the current
// session/profile. React.StrictMode is a dev-only wrapper that helps catch
// common mistakes -- it doesn't affect production behavior.
ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <AuthProvider>
      <AuthGate />
    </AuthProvider>
  </React.StrictMode>
);

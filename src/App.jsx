// ============================================================================
// IMPORTS
// ============================================================================
import React, { useState, useEffect, useMemo, useContext, createContext, useRef } from "react";
// useState    -> lets a component remember values between renders (e.g. the list of people)
// useEffect   -> lets a component run side effects (localStorage, notifications) after render
// useMemo     -> lets a component cache an expensive calculation until its inputs change
// useContext/createContext -> let any component reach "open this person's editor" without
//                              passing that function down through every level in between
// useRef      -> lets a component hold a mutable value (e.g. a hidden file input) that
//                doesn't trigger a re-render when it changes

import {
  Gift, Bell, Search, Plus, Layers, Pencil, Trash2, X,
  ChevronLeft, ChevronRight, MessageSquareText, Cake, Sparkles, Clock, Info,
  Download, Upload, AlertTriangle, Heart, PartyPopper, LogOut, Mail, Instagram, Copy,
} from "lucide-react";
// Each of these is a small SVG icon component, e.g. <Gift size={16} /> renders a gift-box icon.

import { supabase } from "./lib/supabaseClient.js";
import { useAuth } from "./context/AuthContext.jsx";
import AdminPanel from "./components/AdminPanel.jsx";
// supabase: the shared database/auth connection. useAuth: who's signed in, and whether they're an admin.
// AdminPanel: the admin-only "see everyone's data" screen, rendered when tab === "admin".

// ============================================================================
// DATE HELPERS
// These are plain JavaScript functions -- no React involved. Keeping them
// outside the component means they don't get recreated on every render,
// and they're easy to test in isolation.
// ============================================================================

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
]; // used to turn a month index (0-11) into a readable name

const WEEKDAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]; // calendar header row

// Returns a NEW Date object set to midnight (00:00:00) on the same day as `d`.
// We do this so date comparisons only care about the day, not the time.
function startOfDay(d) {
  const copy = new Date(d);       // clone the date so we don't mutate the original
  copy.setHours(0, 0, 0, 0);      // zero out hours/minutes/seconds/milliseconds
  return copy;                    // hand back the cleaned-up date
}

// Converts a "YYYY-MM-DD" string (what an <input type="date"> gives us)
// into a real Date object, in the browser's local timezone.
function parseDob(dobString) {
  const [y, m, d] = dobString.split("-").map(Number); // "1994-06-12" -> [1994, 6, 12]
  return new Date(y, m - 1, d);                        // JS months are 0-indexed, so subtract 1
}

// Figures out the NEXT time this entry's date matters, starting from today.
// For a repeating entry (the default -- every birthday, anniversary, and
// most events), that means rolling forward to next year if it already
// happened this year, same as before. For a ONE-TIME event
// (person.repeating === false), there's no rolling forward -- the "next
// occurrence" is just that literal date, whether it's in the past or future.
function getNextOccurrence(person) {
  const today = startOfDay(new Date());                       // today, at midnight
  const dob = parseDob(person.dob);                            // the entry's saved date
  if (person.repeating === false) return dob;                  // one-time event: use the exact date, no rollover
  let next = new Date(today.getFullYear(), dob.getMonth(), dob.getDate()); // this year's occurrence
  if (next < today) {                                          // already happened this year?
    next = new Date(today.getFullYear() + 1, dob.getMonth(), dob.getDate()); // use next year instead
  }
  return next; // the soonest upcoming occurrence
}

// How many days from today until this entry's next occurrence. Can go
// negative for a one-time event whose date has already passed (repeating
// entries never go negative, since getNextOccurrence always rolls them
// forward into the future).
function daysUntil(person) {
  const today = startOfDay(new Date());        // today at midnight
  const next = getNextOccurrence(person);       // this entry's next occurrence, at midnight
  const msPerDay = 1000 * 60 * 60 * 24;         // milliseconds in one day (for converting the difference)
  return Math.round((next - today) / msPerDay); // subtracting dates gives milliseconds; convert to whole days
}

// The age/anniversary-number reached ON that next occurrence.
function ageTurning(person) {
  const dob = parseDob(person.dob);       // the entry's original date
  const next = getNextOccurrence(person); // its next occurrence
  return next.getFullYear() - dob.getFullYear(); // difference in years = age/anniversary number
}

// Short display format, e.g. "Jun 12" -- used in list rows.
export function formatShort(dobString) {
  const d = parseDob(dobString);                                  // parse the string into a Date
  return `${MONTH_NAMES[d.getMonth()].slice(0, 3)} ${d.getDate()}`; // first 3 letters of month + day number
}

// Builds the "headline" part of a reminder message -- the sentence that
// actually mentions the person's name and their age/milestone. This is
// generated entirely in code now, specifically so nobody has to learn or
// remember a {name}/{age} placeholder syntax to get it right; it's just
// always correct, automatically, for every message that goes out.
function buildGreeting(person) {
  const years = ageTurning(person);
  if (person.type === "anniversary") return `Happy Anniversary, ${person.name}! 💕 Celebrating ${ordinal(years)} years today!`;
  if (person.type === "event") return `Reminder: ${person.name} is today!`;
  return `Happy Birthday, ${person.name}! 🎉 You're turning ${years} today!`; // default: "birthday"
}

// The full message that actually gets sent: the auto-generated greeting
// above, plus an optional plain-text extra note tacked on the end -- either
// this specific person's own custom note (set when editing them) or the
// account-wide default note for their type (set in Settings). Either way,
// it's just plain text with nothing to fill in.
function buildMessage(person, templates) {
  const greeting = buildGreeting(person);
  const extra = (person.custom_message && person.custom_message.trim()) || templateFor(templates, person.type);
  return extra ? `${greeting} ${extra}` : greeting;
}

// Whether this person has enough contact info saved for whichever channel
// they're set up to be reached on -- used to decide whether to show the
// little "reminders possible" bell icon, and whether they're eligible for
// an actual reminder popup.
function hasContactInfo(person) {
  const method = person.contact_method || "sms"; // "sms" is the default for entries saved before this feature existed
  if (method === "email") return Boolean(person.email);
  if (method === "instagram") return Boolean(person.instagram);
  return Boolean(person.phone);
}

// Checks a person against a search query. `mode` is either "name" or
// "birthday" -- the user picks which one via a small toggle in the UI,
// so we only match the field they actually asked for.
function personMatchesSearch(person, query, mode) {
  const q = query.trim().toLowerCase();
  if (!q) return true; // empty search matches everyone

  if (mode === "name") {
    return person.name.toLowerCase().includes(q);
  }

  // mode === "birthday": match several common ways someone might type a
  // date -- "Jun", "June", "June 12", "6/12", "06/12", or just "12".
  const d = parseDob(person.dob);
  const monthFull = MONTH_NAMES[d.getMonth()].toLowerCase();        // "june"
  const monthShort = monthFull.slice(0, 3);                         // "jun"
  const day = String(d.getDate());                                  // "12"
  const numericSlash = `${d.getMonth() + 1}/${d.getDate()}`;         // "6/12"
  const numericPadded = `${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getDate()).padStart(2, "0")}`; // "06/12"
  const monthAndDay = `${monthFull} ${day}`;                         // "june 12"

  return [monthFull, monthShort, day, numericSlash, numericPadded, monthAndDay].some((candidate) =>
    candidate.includes(q)
  );
}

// ============================================================================
// AVATAR COLORS
// Gives each person a consistent pastel color based on their id, so the
// same person always gets the same avatar color across renders.
// ============================================================================

const AVATAR_PALETTE = [
  { bg: "#EDE9FE", fg: "#7C3AED" }, // purple
  { bg: "#DBEAFE", fg: "#2563EB" }, // blue
  { bg: "#E0E7FF", fg: "#4F46E5" }, // indigo
  { bg: "#FFEDD5", fg: "#EA580C" }, // peach
  { bg: "#FCE7F3", fg: "#DB2777" }, // pink
];

function avatarColor(id) {
  let hash = 0;                                              // running total used to pick a palette index
  for (let i = 0; i < id.length; i++) {                       // walk through every character of the id string
    hash = (hash * 31 + id.charCodeAt(i)) % AVATAR_PALETTE.length; // classic string-hash formula, kept small with %
  }
  return AVATAR_PALETTE[Math.abs(hash) % AVATAR_PALETTE.length]; // Math.abs guards against a negative hash
}

// ============================================================================
// SEED DATA
// Only used the very first time someone opens the app (before anything is
// saved to localStorage), so the UI isn't empty on first load.
// ============================================================================
function seedPeople() {
  const y = new Date().getFullYear(); // current year, used to calculate believable birth years
  return [
    { id: crypto.randomUUID(), name: "Emma Johnson", dob: `${y - 31}-09-05`, phone: "555-0101", photo: null, remind: true, type: "birthday" },
    { id: crypto.randomUUID(), name: "Liam Carter", dob: `${y - 36}-12-18`, phone: "", photo: null, remind: true, type: "birthday" },
    { id: crypto.randomUUID(), name: "Olivia Brown", dob: `${y - 27}-01-30`, phone: "555-0134", photo: null, remind: true, type: "birthday" },
    { id: crypto.randomUUID(), name: "Sophia Lee", dob: `${y - 29}-03-22`, phone: "", photo: null, remind: true, type: "birthday" },
    { id: crypto.randomUUID(), name: "Noah Williams", dob: `${y - 35}-08-15`, phone: "555-0177", photo: null, remind: true, type: "birthday" },
  ]; // crypto.randomUUID() is a built-in browser function that generates a unique id string
  // photo: base64 image data or null. remind: whether this entry should ever trigger a reminder.
  // type: "birthday" | "anniversary" | "event" -- lets the same list hold more than just birthdays.
}

// One default EXTRA NOTE per entry type -- plain text, no placeholders.
// It gets appended after the auto-generated greeting (see buildMessage
// above), so it never needs to mention the person's name or age itself.
// Editable later in Settings; a person can also override it individually.
const DEFAULT_TEMPLATES = {
  birthday: "Wishing you a wonderful day filled with joy and celebration! 🎂",
  anniversary: "Here's to many more happy years together!",
  event: "Don't forget!",
};

// Picks the right default extra note for a given entry's type, falling
// back to the birthday one if somehow a type has no note of its own
// (shouldn't happen, but keeps buildMessage from ever getting `undefined`).
function templateFor(templates, type) {
  return templates[type] || templates.birthday;
}

// The three kinds of date entries the app understands. Every entry uses the
// exact same date math (see ageTurning above) -- a "5th anniversary" and
// "turning 31" are literally the same calculation, just worded differently.
const PERSON_TYPES = [
  { id: "birthday", label: "Birthday", icon: Cake },
  { id: "anniversary", label: "Anniversary", icon: Heart },
  { id: "event", label: "Other event", icon: PartyPopper },
];
function typeMeta(type) {
  return PERSON_TYPES.find((t) => t.id === type) || PERSON_TYPES[0]; // defaults to "Birthday" for old/unset data
}

// The three ways Birthdayly can help you reach someone. Each entry picks
// ONE of these as their preferred channel (see the selector in PersonModal).
const CONTACT_METHODS = [
  { id: "sms", label: "Text", icon: MessageSquareText, field: "phone", placeholder: "Phone number" },
  { id: "email", label: "Email", icon: Mail, field: "email", placeholder: "Email address" },
  { id: "instagram", label: "Instagram", icon: Instagram, field: "instagram", placeholder: "Username (no @)" },
];
function contactMethodMeta(id) {
  return CONTACT_METHODS.find((m) => m.id === id) || CONTACT_METHODS[0]; // defaults to "Text"
}

// "1st", "2nd", "3rd", "4th", "11th", "21st"... -- used for anniversary counts.
function ordinal(n) {
  const suffixes = ["th", "st", "nd", "rd"];
  const remainder = n % 100;
  return n + (suffixes[(remainder - 20) % 10] || suffixes[remainder] || suffixes[0]);
}

// The short line describing WHAT the upcoming date means, worded
// differently depending on the entry's type. Used everywhere a person/event
// shows up in a list, so all of those places stay consistent automatically.
export function milestoneLabel(person) {
  const years = ageTurning(person); // same math regardless of type: years since the original date
  if (person.type === "anniversary") return `${ordinal(years)} anniversary`;
  if (person.type === "event") return person.repeating === false ? "One-time event" : "Recurring event";
  return `Turning ${years}`; // default: "birthday"
}

// A verb-phrase version of the same idea, for sentences like "Emma {phrase} tomorrow"
// or "🎉 Emma {phrase}!" -- kept separate from milestoneLabel since the grammar
// (a label vs. part of a sentence) differs even though the underlying math is the same.
function milestoneVerbPhrase(person) {
  const years = ageTurning(person);
  if (person.type === "anniversary") return `reaches its ${ordinal(years)} anniversary`;
  if (person.type === "event") return person.repeating === false ? "happens" : "comes around again";
  return `turns ${years}`; // default: "birthday"
}

// ----------------------------------------------------------------------------
// EDIT-PERSON CONTEXT
// Lets ANY component -- a row in a list, a calendar cell, a dropdown item --
// open the add/edit form for a specific person WITHOUT that function being
// threaded down as a prop through every intermediate component in between.
// The App component provides the real function (which just sets
// `modalPerson` state); everything else calls useEditPerson() to reach it.
// ----------------------------------------------------------------------------
const EditPersonContext = createContext(() => {}); // default: a harmless no-op, used only outside <App>
function useEditPerson() {
  return useContext(EditPersonContext);
  // Calling code does: const openPerson = useEditPerson(); openPerson(person) to edit,
  // or openPerson({}) to open the form in "add new" mode (same convention as before).
}

// ============================================================================
// MAIN APP COMPONENT
// This is the "brain" of the app: it owns all the state and passes data
// and callback functions down to the page components below it.
// ============================================================================
export default function App() {
  const { session, profile, signOut } = useAuth(); // who's signed in, and whether they're an admin
  const userId = session.user.id;

  // ---- STATE ----
  // Unlike the old localStorage version, there's no synchronous way to
  // "read" a database -- these all start EMPTY and get filled in by the
  // fetch effect just below, once Supabase actually responds.
  const [people, setPeople] = useState([]);
  const [templates, setTemplates] = useState(DEFAULT_TEMPLATES); // { birthday, anniversary, event }
  const [autoTextsOn, setAutoTextsOn] = useState(true);
  const [dataLoading, setDataLoading] = useState(true); // true until the first fetch finishes

  const [tab, setTab] = useState("dashboard");      // which page is currently showing
  const [search, setSearch] = useState("");         // current text in the search box
  const [searchMode, setSearchMode] = useState("name"); // "name" or "birthday" -- which field `search` matches against
  const [modalPerson, setModalPerson] = useState(null); // null = closed, {} = "adding", a person object = "editing"
  const [bulkOpen, setBulkOpen] = useState(false);   // whether the bulk-add modal is open
  const [dismissedReminders, setDismissedReminders] = useState(new Set()); // ids the user already skipped today

  // ---- INITIAL FETCH ----
  // Runs once per signed-in user (re-runs only if userId itself changes,
  // e.g. someone signs out and a different person signs in on the same
  // device). Loads this user's rows from `people` and `settings`.
  useEffect(() => {
    let cancelled = false; // guards against setting state after the component's gone (e.g. a fast sign-out)

    async function loadData() {
      setDataLoading(true);

      const [{ data: peopleRows, error: peopleError }, { data: settingsRow, error: settingsError }] = await Promise.all([
        supabase.from("people").select("*").eq("user_id", userId).order("dob", { ascending: true }),
        supabase.from("settings").select("*").eq("user_id", userId).maybeSingle(), // maybeSingle: OK if no row exists yet
      ]);
      if (cancelled) return;

      if (peopleError) console.warn("Birthdayly: failed to load people", peopleError);
      setPeople(peopleRows || []);

      if (settingsError) {
        console.warn("Birthdayly: failed to load settings", settingsError);
      } else if (settingsRow) {
        setTemplates({
          // `?? DEFAULT` covers a settings row saved BEFORE the anniversary/event
          // columns existed (or before the migration below has been run at all) --
          // the app still works, it just falls back to the built-in wording.
          birthday: settingsRow.template ?? DEFAULT_TEMPLATES.birthday,
          anniversary: settingsRow.template_anniversary ?? DEFAULT_TEMPLATES.anniversary,
          event: settingsRow.template_event ?? DEFAULT_TEMPLATES.event,
        });
        setAutoTextsOn(settingsRow.auto_texts_on);
      } else {
        // First time this user has ever loaded the app -- create their settings row now.
        await supabase.from("settings").insert({ user_id: userId, template: DEFAULT_TEMPLATES.birthday, auto_texts_on: true });
      }

      setDataLoading(false);
    }

    loadData();
    return () => { cancelled = true; };
  }, [userId]);

  // ---- BROWSER NOTIFICATION PERMISSION ----
  // Ask the browser for permission to show notifications once, when the
  // app first loads. The empty dependency array [] means "run once."
  useEffect(() => {
    if ("Notification" in window && Notification.permission === "default") {
      Notification.requestPermission(); // shows the browser's native "Allow notifications?" prompt
    }
  }, []);

  // ---- IN-APP REMINDER CHECK ----
  // Browsers can't reliably wake up a closed tab to fire a notification
  // (that needs a server + Push API), so this checks once per hour WHILE
  // the tab is open, and fires a real OS-level notification for anyone
  // whose birthday is tomorrow. Closing the tab stops the checks -- the
  // in-app "Reminders to Confirm" card (further down) is the reliable
  // fallback that works regardless of whether notifications are granted.
  useEffect(() => {
    function checkReminders() {
      if (!autoTextsOn || Notification.permission !== "granted") return; // nothing to do
      people.forEach((p) => {
        if (hasContactInfo(p) && p.remind !== false && daysUntil(p) === 1) { // due tomorrow, reachable, not opted out
          new Notification(`${p.name} ${milestoneVerbPhrase(p)} tomorrow! 🎂`, {
            body: "Open Birthdayly to send a message.",
            tag: `reminder-${p.id}`, // same tag = browser replaces the old notification instead of stacking dupes
          });
        }
      });
    }
    checkReminders();                                    // run once immediately on load
    const interval = setInterval(checkReminders, 60 * 60 * 1000); // ...then again every hour
    return () => clearInterval(interval);                 // cleanup: stop the timer if the component unmounts
  }, [people, autoTextsOn]); // re-run this setup whenever the people list or the toggle changes

  // ---- DERIVED DATA ----
  // useMemo recomputes these only when their dependencies change, instead
  // of on every single render (e.g. every keystroke in an unrelated input).
  const sorted = useMemo(
    () => [...people].sort((a, b) => daysUntil(a) - daysUntil(b)), // soonest first (repeating entries never go negative)
    [people] // recompute only when `people` changes
  );
  // A one-time (non-repeating) event that already happened has a NEGATIVE
  // daysUntil (see daysUntil's comment above) -- it should still show up in
  // the plain Birthdays list and on the calendar for record-keeping, but it
  // shouldn't be treated as "upcoming" anywhere (the dashboard hero, the
  // upcoming list, or the month/week stat counts). Repeating entries always
  // have daysUntil >= 0, so this filter never affects them.
  const upcomingOnly = useMemo(() => sorted.filter((p) => daysUntil(p) >= 0), [sorted]);
  // Keep the full matching PEOPLE (not just a count) for each stat, so the
  // "click a stat card" popup has a real list to display.
  const thisMonthPeople = useMemo(
    () => upcomingOnly.filter((p) => getNextOccurrence(p).getMonth() === new Date().getMonth()),
    [upcomingOnly]
  );
  const thisWeekPeople = useMemo(() => upcomingOnly.filter((p) => daysUntil(p) <= 7), [upcomingOnly]);
  const next = upcomingOnly[0]; // the single soonest-upcoming person (or undefined if nothing's upcoming)
  const filtered = useMemo(
    () => sorted.filter((p) => personMatchesSearch(p, search, searchMode)), // matches name OR birthday depending on searchMode
    [sorted, search, searchMode]
  );
  const reminders = useMemo(
    () =>
      people.filter(
        (p) =>
          autoTextsOn &&                    // the global Settings toggle is on
          hasContactInfo(p) &&               // they're reachable via whichever channel they've chosen
          p.remind !== false &&             // AND this specific person hasn't been opted out (default true if unset)
          daysUntil(p) === 1 &&
          !dismissedReminders.has(p.id)
      ),
    [people, autoTextsOn, dismissedReminders]
  );

  // ---- MUTATION FUNCTIONS ----
  // Same idea as before -- these are the ONLY functions that change
  // `people`/`template`/`autoTextsOn` -- but now each one talks to Supabase
  // FIRST, and only updates local state with whatever the database actually
  // confirms it stored. This keeps the UI's copy of the data honest: if a
  // write fails (bad network, RLS rejecting it, etc.), local state simply
  // doesn't change and the person sees the earlier error instead of a lie.

  async function savePerson(person) {
    const existsLocally = people.some((p) => p.id === person.id); // is this an edit or a brand-new person?
    // Every row needs user_id so RLS's "auth.uid() = user_id" check passes --
    // without it, Postgres would simply refuse the write.
    const payload = { ...person, user_id: userId };

    if (existsLocally) {
      const { data, error } = await supabase.from("people").update(payload).eq("id", person.id).select().single();
      if (error) return alert(`Couldn't save changes: ${error.message}`);
      setPeople((prev) => prev.map((p) => (p.id === person.id ? data : p)));
    } else {
      const { data, error } = await supabase.from("people").insert(payload).select().single();
      if (error) return alert(`Couldn't add that: ${error.message}`);
      setPeople((prev) => [...prev, data]);
    }
    setModalPerson(null); // close the modal either way
  }

  async function deletePerson(id) {
    const { error } = await supabase.from("people").delete().eq("id", id);
    if (error) return alert(`Couldn't delete: ${error.message}`);
    setPeople((prev) => prev.filter((p) => p.id !== id)); // keep everyone except the deleted id
  }

  // Deleting goes through a confirmation step instead of removing someone
  // immediately. `pendingDelete` holds the PERSON (not just an id) so the
  // confirmation dialog can show their name.
  const [pendingDelete, setPendingDelete] = useState(null); // null | person object
  function requestDelete(person) {
    setPendingDelete(person); // just opens the confirmation dialog -- doesn't delete anything yet
  }
  async function confirmDelete() {
    if (pendingDelete) await deletePerson(pendingDelete.id);
    setPendingDelete(null);
  }
  function cancelDelete() {
    setPendingDelete(null);
  }

  async function bulkAddPeople(newPeople) {
    const payload = newPeople.map((p) => ({ ...p, user_id: userId }));
    const { data, error } = await supabase.from("people").insert(payload).select();
    if (error) return alert(`Couldn't add those: ${error.message}`);
    setPeople((prev) => [...prev, ...data]); // `data` is what Postgres actually stored, in the same order submitted
    setBulkOpen(false);
  }

  // Persists a template edit to `settings` AND updates local state, so
  // SettingsPage's "Save Settings" button has a single function to call
  // that does both (see the SettingsPage props further down).
  // Maps an entry type to the actual column name in `settings` -- the
  // birthday one kept its original column name ("template") from before
  // anniversaries/events existed, so it doesn't line up as neatly as the
  // other two, but it saves a migration that renames a column.
  const TEMPLATE_COLUMN = { birthday: "template", anniversary: "template_anniversary", event: "template_event" };

  async function updateTemplate(type, newTemplate) {
    setTemplates((prev) => ({ ...prev, [type]: newTemplate })); // update the UI immediately...
    const { error } = await supabase.from("settings").update({ [TEMPLATE_COLUMN[type]]: newTemplate }).eq("user_id", userId);
    if (error) alert(`Couldn't save your template: ${error.message}`); // ...but flag it if the save itself failed
  }
  async function updateAutoTextsOn(newValue) {
    setAutoTextsOn(newValue);
    const { error } = await supabase.from("settings").update({ auto_texts_on: newValue }).eq("user_id", userId);
    if (error) alert(`Couldn't save that setting: ${error.message}`);
  }

  // ---- ACCOUNT MENU ACTIONS ----
  // Export/Import still work as a plain JSON file -- useful as a personal
  // backup or for moving data between accounts -- but "the real copy" now
  // lives in Supabase, not in this file. Import re-inserts everything as
  // BRAND NEW rows (fresh ids) rather than overwriting what's already there.

  function exportData() {
    // Bundle everything that's saved into one plain object, then turn it into text.
    const payload = JSON.stringify({ people, templates, autoTextsOn }, null, 2); // the "2" pretty-prints it
    const blob = new Blob([payload], { type: "application/json" }); // wraps the text as a downloadable file
    const url = URL.createObjectURL(blob);                           // a temporary browser URL pointing at that blob

    // The classic trick for triggering a download with no server involved:
    // create an invisible link, click it programmatically, then remove it.
    const link = document.createElement("a");
    link.href = url;
    link.download = `birthdayly-backup-${new Date().toISOString().split("T")[0]}.json`; // e.g. "birthdayly-backup-2026-09-02.json"
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url); // free the memory the browser set aside for the blob
  }

  function importData(file) {
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const data = JSON.parse(reader.result); // reader.result is the file's raw text
        if (!Array.isArray(data.people)) throw new Error("Missing people list"); // very light shape-check

        // Strip the OLD ids (they'd collide with nothing here, but Supabase
        // will assign fresh ones anyway) and attach this account's user_id
        // before inserting -- reuses the same bulk-insert path as Bulk Add.
        const cleaned = data.people.map(({ id, user_id, created_at, updated_at, ...rest }) => rest);
        if (cleaned.length > 0) await bulkAddPeople(cleaned);

        // Supports both an OLD backup (a single `template` string, from
        // before anniversaries/events existed) and the current shape (a
        // `templates` object with all three) -- so an older export still
        // imports cleanly instead of silently losing that setting.
        if (data.templates && typeof data.templates === "object") {
          for (const [type, value] of Object.entries(data.templates)) {
            if (typeof value === "string") await updateTemplate(type, value);
          }
        } else if (typeof data.template === "string") {
          await updateTemplate("birthday", data.template);
        }
        if (typeof data.autoTextsOn === "boolean") await updateAutoTextsOn(data.autoTextsOn);
      } catch (err) {
        alert("Couldn't read that file -- make sure it's a Birthdayly backup (.json) exported from this app.");
      }
    };
    reader.readAsText(file);
  }

  async function clearAllData() {
    const confirmed = window.confirm(
      "This permanently deletes every saved birthday for YOUR account. This can't be undone. Continue?"
    );
    if (!confirmed) return;
    const { error } = await supabase.from("people").delete().eq("user_id", userId);
    if (error) return alert(`Couldn't clear your data: ${error.message}`);
    setPeople([]);
    setDismissedReminders(new Set());
  }

  // ---- RENDER ----
  // Everything below is JSX: it looks like HTML, but it's actually
  // JavaScript that React turns into real DOM elements.
  return (
    <EditPersonContext.Provider value={setModalPerson}>
      {/* setModalPerson IS the "open this person's editor" function: passing a person
          object edits them, {} opens a blank "add new" form, null closes it -- every
          component below can now trigger any of those via useEditPerson(), with no
          need to pass a callback down through each layer in between. */}
      <div className="min-h-screen w-full bg-[#F7F8FB] text-[#1A1A2E]">
      {/* min-h-screen: at least full viewport height. bg/text: base page colors. */}

      <TopNav
        tab={tab}
        setTab={setTab}
        reminders={reminders}
        templates={templates}
        onSendReminder={(id) => setDismissedReminders((prev) => new Set(prev).add(id))}
        onExport={exportData}
        onImport={importData}
        onClearData={clearAllData}
        profile={profile}
        onSignOut={signOut}
      />
      {/* Pass down which tab is active, a function to change it, the live reminders list
          for the bell dropdown, the account-menu actions (export/import/clear/sign out),
          and `profile` so TopNav can show an "Admin" link only for admin accounts. */}

      <main className="max-w-6xl mx-auto px-5 sm:px-6 py-8">
        {/* max-w-6xl + mx-auto centers the content and caps its width on large screens. */}

        {dataLoading ? (
          // Shown only during the very first fetch after signing in -- everything
          // below assumes `people`/`template`/`autoTextsOn` have real values by now.
          <p className="text-sm text-[#6B7280] text-center py-20">Loading your birthdays…</p>
        ) : (
        <>
        {tab === "dashboard" && (
          // Only render the Dashboard page when `tab` equals "dashboard".
          <DashboardPage
            people={people}
            total={people.length}
            thisMonthPeople={thisMonthPeople}
            thisWeekPeople={thisWeekPeople}
            next={next}
            upcoming={sorted.slice(0, 5)}   // first 5 entries of the sorted list
            reminders={reminders}
            templates={templates}
            search={search}
            setSearch={setSearch}
            searchMode={searchMode}
            setSearchMode={setSearchMode}
            onAdd={() => setModalPerson({})}     // open the modal in "add" mode
            onBulk={() => setBulkOpen(true)}
            onDelete={requestDelete}
            onDismissReminder={(id) => setDismissedReminders((prev) => new Set(prev).add(id))}
            onSelectTab={setTab}
          />
        )}

        {tab === "people" && (
          <PeoplePage
            people={filtered}
            search={search}
            setSearch={setSearch}
            searchMode={searchMode}
            setSearchMode={setSearchMode}
            onAdd={() => setModalPerson({})}
            onBulk={() => setBulkOpen(true)}
            onEdit={(p) => setModalPerson(p)}   // open the modal pre-filled with this person, for editing
            onDelete={requestDelete}
          />
        )}

        {tab === "calendar" && <CalendarPage people={people} />}

        {tab === "settings" && (
          <SettingsPage
            templates={templates}
            setTemplate={updateTemplate}
            autoTextsOn={autoTextsOn}
            setAutoTextsOn={updateAutoTextsOn}
            people={people}
          />
        )}

        {tab === "admin" && <AdminPanel />}
        </>
        )}
      </main>

      {modalPerson !== null && (
        // Render the add/edit modal only while it's open (not null).
        <PersonModal initial={modalPerson} onCancel={() => setModalPerson(null)} onSave={savePerson} />
      )}
      {bulkOpen && <BulkAddModal onCancel={() => setBulkOpen(false)} onSave={bulkAddPeople} />}
      {pendingDelete && (
        <ConfirmDeleteModal person={pendingDelete} onCancel={cancelDelete} onConfirm={confirmDelete} />
      )}
      </div>
    </EditPersonContext.Provider>
  );
}

// ============================================================================
// TOP NAV
// A purely presentational component: it receives data via props and
// doesn't own any state itself (besides what's passed in).
// ============================================================================
function TopNav({ tab, setTab, reminders, templates, onSendReminder, onExport, onImport, onClearData, profile, onSignOut }) {
  const openPerson = useEditPerson(); // shared "open editor" function via context (also used for "add new")
  const links = [
    { id: "dashboard", label: "Dashboard" },
    { id: "people", label: "Birthdays" },
    { id: "calendar", label: "Calendar" },
    { id: "settings", label: "Settings" },
    ...(profile?.is_admin ? [{ id: "admin", label: "Admin" }] : []), // only admins ever see this tab exist
  ]; // drives the nav buttons below via .map() instead of writing each one out by hand

  // Only one of these two dropdowns can be open at a time.
  const [openMenu, setOpenMenu] = useState(null); // null | "notifications" | "account"
  const importInputRef = React.useRef(null); // lets the "Import backup" menu item trigger a hidden file input

  function handleImportFile(e) {
    const file = e.target.files[0];
    if (file) onImport(file);
    e.target.value = ""; // reset so choosing the SAME file again still fires onChange next time
    setOpenMenu(null);
  }

  return (
    <div className="bg-white border-b border-[#EBEDF3]">
      <div className="max-w-6xl mx-auto px-5 sm:px-6 h-16 flex items-center justify-between">
        <div className="flex items-center gap-8">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-[#6D5AE6] flex items-center justify-center text-white">
              <Gift size={16} /> {/* the logo icon */}
            </div>
            <span className="font-bold text-[#241E42]">Birthdayly</span>
          </div>

          <nav className="hidden sm:flex items-center gap-6">
            {/* hidden on mobile (sm:flex means "flex, but only from the sm breakpoint up") */}
            {links.map((l) => (
              // .map() turns the `links` array into one <button> per entry
              <button
                key={l.id} // React needs a unique `key` on list items to track them efficiently
                onClick={() => setTab(l.id)} // clicking switches the active tab
                className={`text-sm font-medium transition-colors ${
                  tab === l.id ? "text-[#6D5AE6]" : "text-[#6B7280] hover:text-[#1A1A2E]"
                }`} // highlight the currently active link in purple
              >
                {l.label}
              </button>
            ))}
          </nav>
        </div>

        <div className="flex items-center gap-3">
          {/* --- Notification bell: toggles a dropdown listing tomorrow's reminders --- */}
          <div className="relative">
            <button
              onClick={() => setOpenMenu((m) => (m === "notifications" ? null : "notifications"))}
              className="relative w-9 h-9 rounded-full bg-[#F3F1FE] flex items-center justify-center text-[#6D5AE6]"
            >
              <Bell size={16} />
              {reminders.length > 0 && ( // only show the little red badge if there's at least one reminder
                <span className="absolute -top-0.5 -right-0.5 w-4 h-4 rounded-full bg-[#E8536B] text-white text-[10px] flex items-center justify-center">
                  {reminders.length}
                </span>
              )}
            </button>

            {openMenu === "notifications" && (
              <div className="absolute right-0 mt-2 w-72 bg-white border border-[#EBEDF3] rounded-2xl shadow-lg p-3 z-50">
                <p className="text-sm font-semibold text-[#1A1A2E] px-1 mb-2">Reminders</p>
                {reminders.length === 0 ? (
                  <p className="text-sm text-[#6B7280] px-1 py-2">No birthdays need a reminder text right now.</p>
                ) : (
                  <div className="space-y-2 max-h-72 overflow-y-auto">
                    {reminders.map((p) => (
                      <div key={p.id} className="bg-[#F7F8FB] rounded-xl p-2.5">
                        <div
                          onClick={() => { openPerson(p); setOpenMenu(null); }} // clicking the row opens their editor and closes the dropdown
                          className="flex items-center gap-2 mb-2 cursor-pointer"
                        >
                          <Avatar person={p} size={28} />
                          <p className="text-xs font-medium leading-tight">{p.name} {milestoneVerbPhrase(p)} tomorrow</p>
                        </div>
                        <SendMessageButton
                          person={p}
                          message={buildMessage(p, templates)}
                          onSent={() => { onSendReminder(p.id); setOpenMenu(null); }}
                          className="flex items-center justify-center gap-1.5 bg-[#6D5AE6] text-white text-xs font-medium px-3 py-1.5 rounded-lg hover:bg-[#5B48D1]"
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* --- Account avatar: shows who's signed in, plus backup/data actions --- */}
          <div className="relative">
            <button
              onClick={() => setOpenMenu((m) => (m === "account" ? null : "account"))}
              className="w-9 h-9 rounded-full bg-[#FCE7F3] text-[#DB2777] flex items-center justify-center text-sm font-semibold"
            >
              {(profile?.email || "?").charAt(0).toUpperCase()} {/* first letter of the signed-in email */}
            </button>

            {openMenu === "account" && (
              <div className="absolute right-0 mt-2 w-64 bg-white border border-[#EBEDF3] rounded-2xl shadow-lg p-2 z-50">
                <div className="px-2.5 pt-1.5 pb-2">
                  <p className="text-sm font-medium text-[#1A1A2E] truncate flex items-center gap-1.5">
                    {profile?.email}
                    {profile?.is_admin && (
                      <span className="text-[9px] font-semibold bg-[#EDE9FE] text-[#7C3AED] px-1.5 py-0.5 rounded-full">ADMIN</span>
                    )}
                  </p>
                  <p className="text-xs text-[#9CA3AF] mt-0.5">Signed in · synced to your account</p>
                </div>
                <div className="h-px bg-[#EBEDF3] my-1" />
                <button
                  onClick={() => { openPerson({}); setOpenMenu(null); }} // {} = "add new" (see EditPersonContext above)
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-sm text-[#374151] hover:bg-[#F7F8FB]"
                >
                  <PartyPopper size={15} /> Add birthday or event
                </button>
                <div className="h-px bg-[#EBEDF3] my-1" />
                <button
                  onClick={() => { onExport(); setOpenMenu(null); }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-sm text-[#374151] hover:bg-[#F7F8FB]"
                >
                  <Download size={15} /> Export backup (.json)
                </button>
                <button
                  onClick={() => importInputRef.current?.click()} // clicking this row opens the hidden file picker below
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-sm text-[#374151] hover:bg-[#F7F8FB]"
                >
                  <Upload size={15} /> Import backup
                </button>
                <input
                  ref={importInputRef}
                  type="file"
                  accept="application/json"
                  onChange={handleImportFile}
                  className="hidden" // never visible -- only reachable via the "Import backup" button above
                />
                <div className="h-px bg-[#EBEDF3] my-1" /> {/* thin divider before the destructive actions */}
                <button
                  onClick={() => { onClearData(); setOpenMenu(null); }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-sm text-[#E8536B] hover:bg-[#FEF2F3]"
                >
                  <AlertTriangle size={15} /> Clear all data
                </button>
                <button
                  onClick={() => { onSignOut(); setOpenMenu(null); }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-sm text-[#374151] hover:bg-[#F7F8FB]"
                >
                  <LogOut size={15} /> Sign out
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Invisible full-screen layer that closes whichever dropdown is open when you
          click anywhere outside it. Only rendered while a menu is actually open. */}
      {openMenu && <div className="fixed inset-0 z-40" onClick={() => setOpenMenu(null)} />}

      {/* Mobile-only nav row, shown below the header bar on small screens */}
      <nav className="sm:hidden flex items-center gap-4 px-5 pb-3 -mt-1">
        {links.map((l) => (
          <button
            key={l.id}
            onClick={() => setTab(l.id)}
            className={`text-sm font-medium ${tab === l.id ? "text-[#6D5AE6]" : "text-[#6B7280]"}`}
          >
            {l.label}
          </button>
        ))}
      </nav>
    </div>
  );
}

// ============================================================================
// SHARED PAGE HEADER  (title + subtitle + optional action buttons)
// ============================================================================
function PageHeader({ title, subtitle, onAdd, onBulk }) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 mb-6">
      <div>
        <h1 className="text-2xl font-bold text-[#1A1A2E]">{title}</h1>
        <p className="text-sm text-[#6B7280] mt-1">{subtitle}</p>
      </div>
      {(onAdd || onBulk) && ( // only render the button row if at least one handler was passed in
        <div className="flex gap-2">
          {onBulk && (
            <button
              onClick={onBulk}
              className="flex items-center gap-2 bg-white border border-[#E2E4EC] text-[#374151] px-3.5 py-2 rounded-xl text-sm font-medium hover:bg-[#F7F8FB]"
            >
              <Layers size={15} /> Bulk Add
            </button>
          )}
          {onAdd && (
            <button
              onClick={onAdd}
              className="flex items-center gap-2 bg-[#6D5AE6] text-white px-3.5 py-2 rounded-xl text-sm font-medium hover:bg-[#5B48D1]"
            >
              <Plus size={15} /> Add Birthday
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// ============================================================================
// DASHBOARD PAGE
// ============================================================================
function DashboardPage({
  people, total, thisMonthPeople, thisWeekPeople, next, upcoming, reminders, templates,
  search, setSearch, searchMode, setSearchMode, onAdd, onBulk, onDelete, onDismissReminder, onSelectTab,
}) {
  const openPerson = useEditPerson(); // shared "open editor" function via context
  // Which stat card's detail popup is open (if any). Local to the dashboard
  // since nothing outside this page needs to know about it.
  const [statModal, setStatModal] = useState(null); // null | { title, people }

  // Only used for the "Find Someone" box below -- filters independently of
  // the Birthdays page's own search, and results are shown right here
  // instead of jumping to another tab.
  const dashboardResults = useMemo(
    () => (search.trim() ? people.filter((p) => personMatchesSearch(p, search, searchMode)) : []),
    [people, search, searchMode]
  );

  return (
    <div>
      <PageHeader
        title="Birthday Dashboard 👋"
        subtitle="Here's what's coming up in your birthday calendar."
        onAdd={onAdd}
        onBulk={onBulk}
      />

      {/* Two-column layout on large screens (lg:grid-cols-3, main content spans 2 of the 3),
          stacks into a single column automatically on small screens. */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          {/* space-y-6 adds vertical gap between each direct child */}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <StatCard
              icon={Cake} iconBg="#EDE9FE" iconFg="#7C3AED" value={total} label="Total birthdays"
              onClick={() => setStatModal({ title: "Total birthdays", people })}
            />
            <StatCard
              icon={Sparkles} iconBg="#FCE7F3" iconFg="#DB2777" value={thisMonthPeople.length} label="This month"
              onClick={() => setStatModal({ title: "Birthdays this month", people: thisMonthPeople })}
            />
            <StatCard
              icon={Clock} iconBg="#FEF3C7" iconFg="#D97706" value={thisWeekPeople.length} label="Coming this week"
              onClick={() => setStatModal({ title: "Coming this week", people: thisWeekPeople })}
            />
            <StatCard
              icon={Bell} iconBg="#DBEAFE" iconFg="#2563EB" value={total} label="Saved birthdays"
              onClick={() => setStatModal({ title: "Saved birthdays", people })}
            />
          </div>

          {next && ( // "Next Birthday" now lives in the main column, above Reminders, per request
            <div className="bg-[#6D5AE6] text-white rounded-2xl p-5">
              <p className="text-xs uppercase tracking-wide text-[#D9D3FB] mb-2">
                {next.type === "birthday" ? "Next Birthday" : "Coming Up Next"} {/* generic heading once it's not necessarily a birthday */}
              </p>
              <p className="font-bold text-lg mb-2">🎉 {next.name} {milestoneVerbPhrase(next)}!</p>
              <p className="text-sm text-[#D9D3FB] mb-4">
                {typeMeta(next.type).label} coming up in {daysUntil(next)} day{daysUntil(next) === 1 ? "" : "s"}.
                {" "}Make sure you don't forget!
              </p>
              <button onClick={onAdd} className="bg-white text-[#6D5AE6] text-sm font-medium px-3.5 py-2 rounded-xl hover:bg-[#F1EEFE]">
                Add Birthday
              </button>
            </div>
          )}

          <RemindersCard reminders={reminders} templates={templates} onDismiss={onDismissReminder} />

          <div className="bg-white border border-[#EBEDF3] rounded-2xl p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-semibold text-[#1A1A2E]">Upcoming Birthdays</h2>
              <button onClick={() => onSelectTab("people")} className="text-sm text-[#6D5AE6] font-medium hover:underline">
                View all →
              </button>
            </div>
            <div className="space-y-1">
              {upcoming.length === 0 && <EmptyState onAdd={onAdd} />}
              {upcoming.map((p) => (
                // one row per upcoming person; key={p.id} keeps React's diffing efficient
                <BirthdayRow key={p.id} person={p} onDelete={() => onDelete(p)} />
              ))}
            </div>
          </div>
        </div>

        <div className="space-y-6">
          <MiniCalendarCard people={people} />

          <div className="bg-white border border-[#EBEDF3] rounded-2xl p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-semibold text-[#1A1A2E]">Find Someone</h2>
              <SearchModeToggle mode={searchMode} setMode={setSearchMode} />
            </div>
            <div className="relative">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#9CA3AF]" />
              <input
                value={search}                                            // controlled input: React owns the value
                onChange={(e) => setSearch(e.target.value)}
                // Only updates the search text now -- no tab switch, so results show right below instead.
                placeholder={searchMode === "name" ? "Search by name..." : "Search by birthday..."}
                className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-[#E2E4EC] bg-[#F7F8FB] text-sm focus:outline-none focus:ring-2 focus:ring-[#6D5AE6]/30"
              />
            </div>

            {/* Inline results, only while there's something typed. Keeps the user on
                the dashboard instead of forcing a jump to the Birthdays tab. */}
            {search.trim() !== "" && (
              <div className="mt-3 space-y-1 max-h-64 overflow-y-auto">
                {dashboardResults.length === 0 ? (
                  <p className="text-sm text-[#9CA3AF] py-2">No matches.</p>
                ) : (
                  dashboardResults.map((p) => (
                    <div
                      key={p.id}
                      onClick={() => openPerson(p)}
                      className="flex items-center gap-2.5 py-1.5 cursor-pointer hover:bg-[#F7F8FB] rounded-lg px-1 -mx-1"
                    >
                      <Avatar person={p} size={28} />
                      <div>
                        <p className="text-sm font-medium leading-tight">{p.name}</p>
                        <p className="text-xs text-[#6B7280] leading-tight">{formatShort(p.dob)} · {milestoneLabel(p)}</p>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {statModal && (
        <StatListModal title={statModal.title} people={statModal.people} onClose={() => setStatModal(null)} />
      )}
    </div>
  );
}

// A small pill toggle for choosing whether search matches names or birthdays.
function SearchModeToggle({ mode, setMode }) {
  return (
    <div className="flex bg-[#F3F1FE] rounded-lg p-0.5 text-xs font-medium">
      <button
        type="button"
        onClick={() => setMode("name")}
        className={`px-2.5 py-1 rounded-md transition-colors ${mode === "name" ? "bg-white text-[#6D5AE6] shadow-sm" : "text-[#6B7280]"}`}
      >
        Name
      </button>
      <button
        type="button"
        onClick={() => setMode("birthday")}
        className={`px-2.5 py-1 rounded-md transition-colors ${mode === "birthday" ? "bg-white text-[#6D5AE6] shadow-sm" : "text-[#6B7280]"}`}
      >
        Birthday
      </button>
    </div>
  );
}

// Popup listing every person behind a clicked stat card (e.g. everyone
// "Coming this week"). Reuses BirthdayRow so it looks consistent with the
// rest of the app.
function StatListModal({ title, people, onClose }) {
  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} className="bg-white rounded-2xl p-6 w-full max-w-sm border border-[#EBEDF3] max-h-[80vh] flex flex-col">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-semibold text-lg text-[#1A1A2E]">{title}</h3>
          <button onClick={onClose} className="p-1 rounded-lg hover:bg-[#F7F8FB]">
            <X size={18} />
          </button>
        </div>
        <div className="overflow-y-auto -mr-2 pr-2">
          {people.length === 0 ? (
            <p className="text-sm text-[#6B7280] py-4">No one falls into this category yet.</p>
          ) : (
            people.map((p) => <BirthdayRow key={p.id} person={p} />)
          )}
        </div>
      </div>
    </div>
  );
}

// A single small stat card, e.g. "5 / Total birthdays". Clicking it opens
// a popup listing every person behind that number (see StatListModal).
function StatCard({ icon: Icon, iconBg, iconFg, value, label, onClick }) {
  // Renaming the `icon` prop to `Icon` (capitalized) lets us use it as a JSX tag: <Icon />
  return (
    <button
      onClick={onClick}
      className="text-left bg-white border border-[#EBEDF3] rounded-2xl p-4 hover:border-[#6D5AE6] hover:shadow-sm transition-all"
      // text-left overrides the browser's default centered <button> text alignment
    >
      <div className="w-9 h-9 rounded-full flex items-center justify-center mb-3" style={{ background: iconBg, color: iconFg }}>
        {/* inline style used here because the colors are dynamic (passed as props), not fixed class names */}
        <Icon size={16} />
      </div>
      <p className="text-2xl font-bold text-[#1A1A2E] leading-none">{value}</p>
      <p className="text-xs text-[#6B7280] mt-1.5">{label}</p>
    </button>
  );
}

// The "Reminders to Confirm" panel on the dashboard.
function RemindersCard({ reminders, templates, onDismiss }) {
  const openPerson = useEditPerson(); // shared "open editor" function via context
  return (
    <div className="bg-white border border-[#EBEDF3] rounded-2xl p-5">
      <h2 className="font-semibold text-[#1A1A2E] mb-1.5">Reminders to Confirm</h2>
      {reminders.length === 0 ? (
        // Empty state: explain what this card is for, since there's nothing to show yet.
        <p className="text-sm text-[#6B7280]">
          Nothing needs a reminder right now. You'll be prompted here a day before each entry (with contact
          info saved) to confirm and send a message.
        </p>
      ) : (
        <div className="space-y-2 mt-2">
          {reminders.map((p) => {
            const message = buildMessage(p, templates); // the full message for THIS person, type-aware
            return (
            <div key={p.id} className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 bg-[#F7F8FB] rounded-xl p-3">
              <div
                onClick={() => openPerson(p)} // clicking the avatar/name (but not the buttons below) opens their editor
                className="flex items-center gap-3 cursor-pointer"
              >
                <Avatar person={p} />
                <div>
                  <p className="text-sm font-medium">{p.name} {milestoneVerbPhrase(p)} tomorrow</p>
                  <p className="text-xs text-[#6B7280] mt-0.5">{message}</p>
                </div>
              </div>
              <div className="flex gap-2 shrink-0">
                <SendMessageButton
                  person={p}
                  message={message}
                  onSent={() => onDismiss(p.id)} // clicking also removes it from today's reminder list
                  className="flex items-center gap-1.5 bg-[#6D5AE6] text-white text-xs font-medium px-3 py-1.5 rounded-lg hover:bg-[#5B48D1]"
                />
                <button
                  onClick={() => onDismiss(p.id)}
                  className="text-xs font-medium px-3 py-1.5 rounded-lg border border-[#E2E4EC] text-[#6B7280] hover:bg-white"
                >
                  Skip
                </button>
              </div>
            </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// Round avatar: shows the person's uploaded photo if they have one,
// otherwise falls back to their initial letter on a pastel background.
function Avatar({ person, size = 36 }) {
  const c = avatarColor(person.id); // { bg, fg } pastel color pair for this specific id

  if (person.photo) {
    // person.photo is a base64 data URL (see PersonModal's file input below),
    // so it can be dropped straight into a normal <img src="...">.
    return (
      <img
        src={person.photo}
        alt={person.name}
        className="rounded-full object-cover shrink-0"
        style={{ width: size, height: size }} // object-cover crops instead of stretching non-square photos
      />
    );
  }

  return (
    <div
      className="rounded-full flex items-center justify-center font-semibold shrink-0"
      style={{ width: size, height: size, background: c.bg, color: c.fg, fontSize: size * 0.4 }}
      // size is a number (e.g. 36), so width/height need "px" implicitly added by React for style objects
    >
      {person.name.charAt(0).toUpperCase()} {/* first letter of their name, capitalized */}
    </div>
  );
}

// The actual "go send it" button for a reminder -- built differently
// depending on the person's chosen contact method:
//  - Text:      an sms: link, which opens the device's own messaging app
//               with the message already typed in (works reliably).
//  - Email:     a mailto: link, same idea, with a subject line too.
//  - Instagram: there's no public way to open a DM thread with text
//               pre-filled (Instagram doesn't support that via a plain
//               link), so this copies the message to the clipboard AND
//               opens the person's profile, with a quick note telling
//               the user to paste it in themselves.
function SendMessageButton({ person, message, onSent, className }) {
  const method = person.contact_method || "sms";
  const meta = contactMethodMeta(method);

  if (method === "email") {
    return (
      <a
        href={`mailto:${person.email}?subject=${encodeURIComponent(`${milestoneLabel(person)}: ${person.name}`)}&body=${encodeURIComponent(message)}`}
        onClick={onSent}
        className={className}
      >
        <Mail size={12} /> Send Email
      </a>
    );
  }

  if (method === "instagram") {
    return (
      <a
        href={`https://instagram.com/${person.instagram}`}
        target="_blank"
        rel="noreferrer"
        onClick={() => {
          navigator.clipboard?.writeText(message); // best-effort -- copies so it can be pasted into the DM
          alert(`Message copied! Paste it into your DM to ${person.name} on Instagram.`);
          onSent?.();
        }}
        className={className}
      >
        <Instagram size={12} /> Open Instagram
      </a>
    );
  }

  // Default: sms
  return (
    <a
      href={`sms:${person.phone}?body=${encodeURIComponent(message)}`}
      onClick={onSent}
      className={className}
    >
      <MessageSquareText size={12} /> Send Text
    </a>
  );
}

// One row representing a single person, reused on the Dashboard and Birthdays page.
function BirthdayRow({ person, onDelete }) {
  const d = daysUntil(person); // recalculated on every render -- cheap enough not to memoize per-row
  const openPerson = useEditPerson(); // reaches the shared "open editor" function via context, no prop needed
  return (
    <div
      onClick={() => openPerson(person)}    // the ENTIRE row is now clickable, not just a pencil icon
      className="flex items-center justify-between px-2 py-2.5 rounded-xl hover:bg-[#F7F8FB] cursor-pointer"
    >
      <div className="flex items-center gap-3 min-w-0">
        <Avatar person={person} />
        <div className="min-w-0">
          <p className="text-sm font-medium flex items-center gap-1.5 truncate">
            {person.name} {hasContactInfo(person) && <Bell size={11} className="text-[#9CA3AF] shrink-0" />}
            {/* the bell icon only shows if a phone number was saved (reminders are possible) */}
          </p>
          <p className="text-xs text-[#6B7280] truncate">{formatShort(person.dob)} · {milestoneLabel(person)}</p>
        </div>
      </div>
      <div className="flex items-center gap-3 shrink-0">
        <div className="text-right">
          <p className="text-sm font-medium text-[#6D5AE6]">{d} days</p>
          <p className="text-[11px] text-[#9CA3AF]">away</p>
        </div>
        {onDelete && (
          <button
            onClick={(e) => { e.stopPropagation(); onDelete(); }} // stopPropagation: don't ALSO open the edit form
            className="p-1.5 rounded-lg hover:bg-white text-[#9CA3AF] hover:text-[#E8536B]"
          >
            <Trash2 size={14} />
          </button>
        )}
      </div>
    </div>
  );
}

// Shown wherever a list would otherwise be blank.
function EmptyState({ onAdd }) {
  return (
    <div className="text-center py-10 border border-dashed border-[#E2E4EC] rounded-xl">
      <p className="text-[#6B7280] mb-3 text-sm">No birthdays saved yet.</p>
      {onAdd && (
        <button onClick={onAdd} className="text-sm font-medium text-[#6D5AE6] hover:underline">
          Add your first one
        </button>
      )}
    </div>
  );
}

// ============================================================================
// MINI CALENDAR  (sidebar widget on the dashboard)
// ============================================================================
function MiniCalendarCard({ people }) {
  const openPerson = useEditPerson(); // shared "open editor" function via context
  const [dayDetail, setDayDetail] = useState(null); // { label, celebs } | null -- "pick who" popup for multi-person days
  const [cursor, setCursor] = useState(() => new Date());       // which month is currently displayed
  const [selected, setSelected] = useState(() => new Date().getDate()); // which day number is highlighted
  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  const firstDay = new Date(year, month, 1).getDay();           // 0 (Sun) - 6 (Sat): what weekday the 1st falls on
  const daysInMonth = new Date(year, month + 1, 0).getDate();   // day 0 of "next month" = last day of THIS month
  const today = startOfDay(new Date());

  // Map of { dayNumber: [person, ...] } for the currently displayed month --
  // used both for the little dot indicator AND for knowing who to open on click.
  const byDay = useMemo(() => {
    const map = {};
    people.forEach((p) => {
      const d = parseDob(p.dob);
      if (d.getMonth() === month) {
        map[d.getDate()] = map[d.getDate()] || [];
        map[d.getDate()].push(p);
      }
    });
    return map;
  }, [people, month]); // only recompute when the people list or the visible month changes

  // Build the flat array of grid cells: `null` for the blank cells before
  // day 1, then the day numbers 1 through daysInMonth.
  const cells = [];
  for (let i = 0; i < firstDay; i++) cells.push(null);
  for (let day = 1; day <= daysInMonth; day++) cells.push(day);

  return (
    <div className="bg-white border border-[#EBEDF3] rounded-2xl p-5">
      <div className="flex items-center justify-between mb-3">
        <h2 className="font-semibold text-[#1A1A2E] text-sm">{MONTH_NAMES[month]} {year}</h2>
        <div className="flex gap-1">
          <button
            onClick={() => setCursor(new Date(year, month - 1, 1))} // month - 1 rolls back to Dec of prior year automatically
            className="w-6 h-6 rounded-md bg-[#F3F1FE] text-[#6D5AE6] flex items-center justify-center"
          >
            <ChevronLeft size={13} />
          </button>
          <button
            onClick={() => setCursor(new Date(year, month + 1, 1))} // month + 1 rolls forward to Jan of next year automatically
            className="w-6 h-6 rounded-md bg-[#F3F1FE] text-[#6D5AE6] flex items-center justify-center"
          >
            <ChevronRight size={13} />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-7 gap-y-1 text-center">
        {WEEKDAY_LABELS.map((w) => (
          <div key={w} className="text-[10px] font-medium text-[#9CA3AF] pb-1">{w.charAt(0)}</div>
          // just the first letter (S, M, T...) to save space in the mini calendar
        ))}
        {cells.map((day, i) => {
          const isToday = day && year === today.getFullYear() && month === today.getMonth() && day === today.getDate();
          const isSelected = day === selected && !isToday;
          const celebs = day ? byDay[day] : null;
          const hasBirthday = Boolean(celebs && celebs.length > 0);
          return (
            <button
              key={i}                 // index is fine here since cells never reorder
              disabled={!day}         // blank cells (day === null) aren't clickable
              onClick={() => {
                setSelected(day);
                if (!hasBirthday) return;
                if (celebs.length === 1) openPerson(celebs[0]); // exactly one -> straight to editing them
                else setDayDetail({ label: `${MONTH_NAMES[month]} ${day}`, celebs }); // several -> let the user pick
              }}
              className={`text-xs h-7 w-7 mx-auto rounded-full flex items-center justify-center relative ${
                isToday
                  ? "bg-[#6D5AE6] text-white font-semibold"
                  : isSelected
                  ? "bg-[#F3F1FE] text-[#6D5AE6]"
                  : "text-[#374151] hover:bg-[#F7F8FB]"
              }`}
            >
              {day || ""} {/* render nothing for blank cells */}
              {hasBirthday && !isToday && <span className="absolute bottom-0.5 w-1 h-1 rounded-full bg-[#E8536B]" />}
              {/* small dot under the date number to flag "someone's birthday is here" */}
            </button>
          );
        })}
      </div>

      {dayDetail && (
        <DayDetailModal
          label={dayDetail.label}
          celebs={dayDetail.celebs}
          onClose={() => setDayDetail(null)}
          onPick={(p) => { openPerson(p); setDayDetail(null); }}
        />
      )}
    </div>
  );
}

// ============================================================================
// BIRTHDAYS PAGE  (full searchable list, with edit/delete)
// ============================================================================
function PeoplePage({ people, search, setSearch, searchMode, setSearchMode, onAdd, onBulk, onEdit, onDelete }) {
  return (
    <div>
      <PageHeader title="Birthdays" subtitle="All your saved birthdays." onAdd={onAdd} onBulk={onBulk} />
      <div className="flex items-center justify-between mb-2">
        <SearchModeToggle mode={searchMode} setMode={setSearchMode} />
      </div>
      <div className="relative mb-4">
        <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#9CA3AF]" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)} // every keystroke updates the shared `search` state
          placeholder={searchMode === "name" ? "Search by name..." : "Search by birthday..."}
          className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-[#E2E4EC] bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#6D5AE6]/30"
        />
      </div>
      <div className="bg-white border border-[#EBEDF3] rounded-2xl p-2">
        {people.length === 0 ? (
          <EmptyState onAdd={onAdd} />
        ) : (
          people.map((p) => (
            <BirthdayRow key={p.id} person={p} onEdit={() => onEdit(p)} onDelete={() => onDelete(p)} />
          ))
        )}
      </div>
    </div>
  );
}

// ============================================================================
// DATE OF BIRTH PICKER
// A native <input type="date"> puts the year behind a tiny scrolling list
// buried inside the browser's own calendar popup (slow for a birth year
// that might be 40+ years back). Three plain <select> dropdowns are much
// faster to use: every browser lets you scroll OR just type "1990" and
// jump straight there.
// ============================================================================
function DateOfBirthPicker({ value, onChange }) {
  // Parse whatever `value` came in with (e.g. when editing an existing
  // person) into the three separate pieces this component manages.
  const initial = value ? parseDob(value) : null;
  const [year, setYear] = useState(initial ? initial.getFullYear() : "");
  const [month, setMonth] = useState(initial ? initial.getMonth() + 1 : ""); // stored as 1-12, not 0-11, to match the <option> values below
  const [day, setDay] = useState(initial ? initial.getDate() : "");

  const thisYear = new Date().getFullYear();
  // Mostly past years (for birthdays/anniversaries), but a handful of future
  // ones too, since "Other event" is allowed to be a future date -- an
  // upcoming trip or deadline needs somewhere to pick 2027 from. Newest-first
  // within each group keeps the far more common case (a recent year) near
  // the top of the list.
  const years = [];
  for (let y = thisYear + 10; y >= thisYear - 120; y--) years.push(y);

  // How many days the currently-selected month/year actually has (handles
  // Feb having 28 or 29 days, 30-day months, etc.). Falls back to a leap
  // year (2000) when no year is picked yet, so Feb still shows up to 29
  // until the exact year narrows it down -- avoids briefly hiding day 29.
  const daysInMonth = month ? new Date(year || 2000, month, 0).getDate() : 31;

  // Combines whatever's currently selected into a "YYYY-MM-DD" string and
  // reports it up to the parent -- or reports "" if any piece is still blank.
  function commit(y, m, d) {
    if (!y || !m || !d) return onChange("");
    const clampedDay = Math.min(d, new Date(y, m, 0).getDate()); // e.g. bumps Feb 30 down to Feb 28/29
    onChange(`${y}-${String(m).padStart(2, "0")}-${String(clampedDay).padStart(2, "0")}`);
  }

  function handleMonth(e) {
    const m = Number(e.target.value) || "";
    setMonth(m);
    commit(year, m, day);
  }
  // Year is a plain <select>, same as Month: scrolling through the list
  // works exactly like scrolling any dropdown, and every browser already
  // supports typing digits ("1994") while it's open to jump straight to
  // that option -- no custom typing logic needed, and no risk of the
  // "typing gets clamped mid-keystroke" bug a free-typed number field had.
  function handleYear(e) {
    const y = Number(e.target.value) || "";
    setYear(y);
    commit(y, month, day);
  }

  // Day stays a number input (scroll wheel, spinner arrows, or type a number
  // directly) -- its range is only 1-31, so there's no equivalent "typing a
  // multi-digit value gets clamped mid-way" problem to worry about.
  function handleDay(e) {
    const raw = e.target.value;
    const d = raw === "" ? "" : Number(raw);
    setDay(d);
    commit(year, month, d);
  }
  function handleDayBlur() {
    if (day === "") return;
    const clamped = Math.min(daysInMonth, Math.max(1, day));
    if (clamped !== day) {
      setDay(clamped);
      commit(year, month, clamped);
    }
  }

  // Lets the Day field respond to the mouse wheel while focused -- scrolling
  // up increments, down decrements -- IN ADDITION to typing a number
  // directly or using the input's native up/down spinner arrows. Only acts
  // when the field is actually focused, so scrolling the page past it does
  // nothing.
  function handleDayWheel(e) {
    if (document.activeElement !== e.currentTarget) return;
    e.preventDefault(); // stop the page itself from scrolling while adjusting the value
    const base = day === "" ? 0 : Number(day);
    const next = Math.min(daysInMonth, Math.max(1, base + (e.deltaY < 0 ? 1 : -1)));
    setDay(next);
    commit(year, month, next);
  }

  const fieldClass =
    "px-2 py-2.5 rounded-xl border border-[#E2E4EC] bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#6D5AE6]/30";

  return (
    <div className="grid grid-cols-3 gap-2">
      <select value={month} onChange={handleMonth} className={fieldClass}>
        <option value="">Month</option>
        {MONTH_NAMES.map((m, i) => (
          <option key={m} value={i + 1}>{m.slice(0, 3)}</option> // "Jan", "Feb", ... -- keeps the column narrow
        ))}
      </select>

      {/* Day: a number input, so you can scroll (wheel or the native spinner
          arrows) OR just type a number directly -- either way works. */}
      <input
        type="number"
        inputMode="numeric"
        placeholder="Day"
        min={1}
        max={daysInMonth}
        value={day}
        onChange={handleDay}
        onBlur={handleDayBlur}
        onWheel={handleDayWheel}
        className={fieldClass}
      />

      {/* Year: a plain scrollable dropdown, same mechanic as Month. This is
          the field that used to be painful via the native date picker's
          tiny scrolling year list -- a normal <select> like this scrolls
          smoothly on its own, and still supports typing "1994" to jump. */}
      <select value={year} onChange={handleYear} className={fieldClass}>
        <option value="">Year</option>
        {years.map((y) => (
          <option key={y} value={y}>{y}</option>
        ))}
      </select>
    </div>
  );
}

// ============================================================================
// DELETE CONFIRMATION
// A small "are you sure?" dialog shown before a person is actually removed.
// Both Dashboard and the Birthdays page route their delete button through
// this instead of deleting immediately.
// ============================================================================
function ConfirmDeleteModal({ person, onCancel, onConfirm }) {
  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50" onClick={onCancel}>
      <div onClick={(e) => e.stopPropagation()} className="bg-white rounded-2xl p-6 w-full max-w-sm border border-[#EBEDF3]">
        <div className="flex items-center gap-3 mb-3">
          <div className="w-10 h-10 rounded-full bg-[#FEF2F3] text-[#E8536B] flex items-center justify-center shrink-0">
            <AlertTriangle size={18} />
          </div>
          <h3 className="font-semibold text-lg text-[#1A1A2E]">Delete birthday?</h3>
        </div>
        <p className="text-sm text-[#6B7280] mb-5">
          This removes <span className="font-medium text-[#1A1A2E]">{person.name}</span> and their saved photo,
          phone number, and reminders. This can't be undone.
        </p>
        <div className="flex gap-2">
          <button
            onClick={onCancel}
            className="flex-1 py-2.5 rounded-xl border border-[#E2E4EC] text-sm font-medium text-[#374151]"
          >
            Cancel
          </button>
          <button
            onClick={onConfirm}
            className="flex-1 py-2.5 rounded-xl bg-[#E8536B] text-white text-sm font-medium hover:bg-[#D63F58]"
          >
            Delete
          </button>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// ADD / EDIT MODAL
// ============================================================================
function PersonModal({ initial, onCancel, onSave }) {
  const isEdit = Boolean(initial.id); // if `initial` has an id, we're editing an existing person

  // Each field gets its own piece of local state, seeded from `initial`
  // (empty strings for a brand-new person).
  const [name, setName] = useState(initial.name || "");
  const [dob, setDob] = useState(initial.dob || "");
  const [phone, setPhone] = useState(initial.phone || "");
  const [email, setEmail] = useState(initial.email || "");
  const [instagram, setInstagram] = useState(initial.instagram || "");
  const [contactMethod, setContactMethod] = useState(initial.contact_method || "sms"); // "sms" | "email" | "instagram"
  const [photo, setPhoto] = useState(initial.photo || null); // base64 data URL, or null if no photo
  const [remind, setRemind] = useState(initial.remind !== false); // defaults to true for new people
  const [type, setType] = useState(initial.type || "birthday"); // "birthday" | "anniversary" | "event"
  const [repeating, setRepeating] = useState(initial.repeating !== false); // only shown/editable for "event"; birthdays & anniversaries are always repeating
  const [customMessage, setCustomMessage] = useState(initial.custom_message || ""); // overrides the type's default extra note, just for this person
  const [error, setError] = useState(""); // validation message shown above the buttons

  // Reads the chosen image file and turns it into a base64 "data:image/..."
  // string, which is small/simple enough to store directly inside the
  // person object (and therefore inside localStorage) with no server.
  function handlePhotoChange(e) {
    const file = e.target.files[0]; // the <input type="file"> only allows one file here
    if (!file) return;
    const reader = new FileReader();               // browser API for reading local files
    reader.onload = () => setPhoto(reader.result);  // reader.result is the finished base64 string
    reader.readAsDataURL(file);                     // kicks off the (async) read; onload fires when done
  }

  function handleSubmit(e) {
    e.preventDefault(); // stop the browser's default "reload the page" form behavior
    if (!name.trim()) return setError("Please enter a name.");           // .trim() catches "   " as empty
    if (!dob) return setError("Please enter a date of birth.");
    // Birthdays and anniversaries must be a real date that's already happened.
    // "Other event" is the one type allowed to be in the future (a trip,
    // deadline, or appointment you're counting DOWN to, not looking back on).
    if (type !== "event" && parseDob(dob) > startOfDay(new Date())) {
      return setError(`${type === "birthday" ? "Date of birth" : "Anniversary date"} can't be in the future.`);
    }
    setError("");             // clear any previous error
    onSave({
      id: initial.id || crypto.randomUUID(), // reuse the existing id when editing, generate a new one when adding
      name: name.trim(),
      dob,
      phone: phone.trim(),
      email: email.trim(),
      instagram: instagram.trim().replace(/^@/, ""), // strip a leading @ if they typed one -- stored without it
      contact_method: contactMethod,
      photo,
      remind,
      type,
      custom_message: customMessage.trim() || null, // "" would still override the default; null cleanly means "use the default"
      repeating: type === "event" ? repeating : true, // birthdays/anniversaries are always yearly-repeating
    });
  }

  return (
    // Fixed, full-screen semi-transparent backdrop. Clicking it closes the modal (onCancel).
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50" onClick={onCancel}>
      <form
        onClick={(e) => e.stopPropagation()} // stops clicks INSIDE the form from bubbling up and closing the modal
        onSubmit={handleSubmit}
        className="bg-white rounded-2xl p-6 w-full max-w-sm border border-[#EBEDF3]"
      >
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-semibold text-lg text-[#1A1A2E]">
            {isEdit ? `Edit ${typeMeta(type).label.toLowerCase()}` : "Add a birthday or event"}
          </h3>
          <button type="button" onClick={onCancel} className="p-1 rounded-lg hover:bg-[#F7F8FB]">
            {/* type="button" is important here -- without it, this button would submit the form */}
            <X size={18} />
          </button>
        </div>

        {/* --- Type selector: which kind of recurring date is this? Determines
               the wording used everywhere this entry shows up later (see
               milestoneLabel / milestoneVerbPhrase near the top of the file). --- */}
        <div className="flex gap-1.5 mb-4">
          {PERSON_TYPES.map((t) => {
            const Icon = t.icon;
            const active = type === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setType(t.id)}
                className={`flex-1 flex flex-col items-center gap-1 py-2 rounded-xl border text-xs font-medium transition-colors ${
                  active ? "border-[#6D5AE6] bg-[#F3F1FE] text-[#6D5AE6]" : "border-[#E2E4EC] text-[#6B7280] hover:bg-[#F7F8FB]"
                }`}
              >
                <Icon size={15} />
                {t.label}
              </button>
            );
          })}
        </div>

        {/* --- Photo picker: a round preview (photo or a blank placeholder circle)
               plus a hidden native file input triggered by clicking the preview. --- */}
        <div className="flex flex-col items-center mb-4 gap-2">
          <label className="relative cursor-pointer group">
            {/* wrapping the preview in a <label> means clicking anywhere on it opens the file picker */}
            {photo ? (
              <img src={photo} alt="Preview" className="w-20 h-20 rounded-full object-cover border border-[#E2E4EC]" />
            ) : (
              <div className="w-20 h-20 rounded-full bg-[#F3F1FE] border border-[#E2E4EC] flex items-center justify-center text-[#6D5AE6] text-xs font-medium text-center px-2">
                Add photo
              </div>
            )}
            <input
              type="file"
              accept="image/*"           // limits the file picker to image files
              onChange={handlePhotoChange}
              className="hidden"         // the styled circle above is what's visible; this input is invisible but still clickable via the <label>
            />
          </label>
          {photo && ( // only show this option once a custom photo has actually been set
            <button
              type="button"
              onClick={() => setPhoto(null)} // null means "no photo" -- Avatar then falls back to the initial-letter circle
              className="text-xs font-medium text-[#6D5AE6] hover:underline"
            >
              Revert to default photo
            </button>
          )}
        </div>

        <label className="block text-sm font-medium mb-1.5 text-[#374151]">
          {type === "birthday" ? "Name" : "Name / Title"}
        </label>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={type === "birthday" ? "e.g. Jordan Lee" : type === "anniversary" ? "e.g. Our Anniversary" : "e.g. Wedding, Graduation..."}
          className="w-full mb-4 px-3 py-2.5 rounded-xl border border-[#E2E4EC] bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#6D5AE6]/30"
        />

        <label className="block text-sm font-medium mb-1.5 text-[#374151]">
          {type === "birthday" ? "Date of birth" : type === "anniversary" ? "Anniversary date" : "Event date"}
        </label>
        <DateOfBirthPicker value={dob} onChange={setDob} />
        {type === "event" ? (
          // Only "Other event" needs to ask this -- birthdays and anniversaries
          // always repeat every year by definition, so there's nothing to
          // decide for them.
          <label className="flex items-center gap-2 mt-2 mb-4 text-sm text-[#374151] select-none cursor-pointer">
            <input
              type="checkbox"
              checked={repeating}
              onChange={(e) => setRepeating(e.target.checked)}
              className="w-4 h-4 rounded accent-[#6D5AE6]"
            />
            Repeats every year
          </label>
        ) : (
          <div className="mb-4" /> // replaces the bottom margin the checkbox above provides for events
        )}

        <label className="block text-sm font-medium mb-1.5 text-[#374151]">How should Birthdayly remind you to reach them?</label>
        <div className="flex gap-1.5 mb-2">
          {CONTACT_METHODS.map((m) => {
            const MIcon = m.icon;
            const active = contactMethod === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => setContactMethod(m.id)}
                className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl border text-xs font-medium transition-colors ${
                  active ? "border-[#6D5AE6] bg-[#F3F1FE] text-[#6D5AE6]" : "border-[#E2E4EC] text-[#6B7280] hover:bg-[#F7F8FB]"
                }`}
              >
                <MIcon size={14} />
                {m.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 mb-4">
          {/* Only ONE of these three is ever shown, matching whichever pill is selected above --
              each writes to its own piece of state, but only the active one is actually used
              (see hasContactInfo / SendMessageButton, which both key off contact_method). */}
          {contactMethod === "sms" && (
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="Phone number"
              className="flex-1 px-3 py-2.5 rounded-xl border border-[#E2E4EC] bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#6D5AE6]/30"
            />
          )}
          {contactMethod === "email" && (
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Email address"
              className="flex-1 px-3 py-2.5 rounded-xl border border-[#E2E4EC] bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#6D5AE6]/30"
            />
          )}
          {contactMethod === "instagram" && (
            <div className="flex-1 flex items-center">
              <span className="px-3 py-2.5 rounded-l-xl border border-r-0 border-[#E2E4EC] bg-[#F7F8FB] text-sm text-[#9CA3AF]">@</span>
              <input
                value={instagram}
                onChange={(e) => setInstagram(e.target.value)}
                placeholder="username"
                className="flex-1 px-3 py-2.5 rounded-r-xl border border-[#E2E4EC] bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#6D5AE6]/30"
              />
            </div>
          )}
          <label className="flex items-center gap-1.5 text-sm text-[#374151] shrink-0 select-none">
            <input
              type="checkbox"
              checked={remind}
              onChange={(e) => setRemind(e.target.checked)}
              className="w-4 h-4 rounded accent-[#6D5AE6]" // accent-color tints the native checkbox purple
            />
            Remind
          </label>
        </div>
        {contactMethod === "instagram" && (
          <p className="text-xs text-[#9CA3AF] -mt-3 mb-4">
            Instagram doesn't allow pre-filled DMs, so Confirm & Send will copy the message and open their
            profile for you to paste it in.
          </p>
        )}

        <label className="block text-sm font-medium mb-1.5 text-[#374151]">Custom message for {name || "them"} (optional)</label>
        <textarea
          value={customMessage}
          onChange={(e) => setCustomMessage(e.target.value)}
          rows={2}
          placeholder={`Leave blank to use your default ${typeMeta(type).label.toLowerCase()} message from Settings`}
          className="w-full mb-4 px-3 py-2.5 rounded-xl border border-[#E2E4EC] bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#6D5AE6]/30"
        />
        <p className="text-xs text-[#9CA3AF] -mt-3 mb-4">
          Birthdayly still greets them by name automatically -- this is just extra wording added after that,
          only for {name || "this person"}.
        </p>

        {error && <p className="text-sm text-[#E8536B] mb-2">{error}</p>} {/* only renders when there IS an error */}

        <div className="flex gap-2 mt-4">
          <button type="button" onClick={onCancel} className="flex-1 py-2.5 rounded-xl border border-[#E2E4EC] text-sm font-medium text-[#374151]">
            Cancel
          </button>
          <button type="submit" className="flex-1 py-2.5 rounded-xl bg-[#6D5AE6] text-white text-sm font-medium hover:bg-[#5B48D1]">
            {/* type="submit" triggers the form's onSubmit (handleSubmit) when clicked */}
            Save
          </button>
        </div>
      </form>
    </div>
  );
}

// ============================================================================
// BULK ADD MODAL  (one form row per person, added/removed dynamically)
// ============================================================================
function BulkAddModal({ onCancel, onSave }) {
  // `rows` is an array of in-progress people. We start with 2 blank rows so
  // there's somewhere to type immediately; "Add another row" appends more.
  const [rows, setRows] = useState([
    { name: "", dob: "", phone: "", remind: true },
    { name: "", dob: "", phone: "", remind: true },
  ]);
  const [error, setError] = useState("");

  // Updates a single field on a single row, leaving every other row untouched.
  // The `i === index ? {...row, [field]: value} : row` pattern is the standard
  // React way to "edit one item inside an array" without mutating the original.
  function updateRow(index, field, value) {
    setRows((prev) => prev.map((row, i) => (i === index ? { ...row, [field]: value } : row)));
  }

  function addRow() {
    setRows((prev) => [...prev, { name: "", dob: "", phone: "", remind: true }]);
  }

  function removeRow(index) {
    setRows((prev) => (prev.length === 1 ? prev : prev.filter((_, i) => i !== index)));
    // guard: never let it shrink to 0 rows, or there'd be nothing left on screen to fill in
  }

  function handleSubmit(e) {
    e.preventDefault();
    const people = []; // successfully-parsed people, built up as we validate each row

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const isBlank = !row.name.trim() && !row.dob; // a row nobody touched at all
      if (isBlank) continue;                        // silently skip fully-empty rows

      if (!row.name.trim() || !row.dob) {
        return setError(`Row #${i + 1} needs both a name and a date of birth.`);
      }
      if (parseDob(row.dob) > startOfDay(new Date())) {
        return setError(`Row #${i + 1}: date of birth can't be in the future.`);
      }
      people.push({
        id: crypto.randomUUID(),
        name: row.name.trim(),
        dob: row.dob,          // already "YYYY-MM-DD" thanks to the native date input
        phone: row.phone.trim(),
        photo: null,            // bulk-added people start without a photo; add one later via Edit
        remind: row.remind,
      });
    }

    if (people.length === 0) return setError("Fill in at least one row.");
    setError("");
    onSave(people); // hand the whole parsed batch back to the parent in one call
  }

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50" onClick={onCancel}>
      <form
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleSubmit}
        // max-h-[90vh] + flex flex-col caps the modal's height and lets only the
        // row list scroll, while the header and footer buttons stay pinned in place.
        className="bg-white rounded-2xl p-6 w-full max-w-md border border-[#EBEDF3] max-h-[90vh] flex flex-col"
      >
        <div className="flex items-start justify-between mb-4">
          <div className="w-11 h-11 rounded-xl bg-[#F3F1FE] text-[#6D5AE6] flex items-center justify-center">
            <Layers size={20} />
          </div>
          <button type="button" onClick={onCancel} className="p-1 rounded-lg hover:bg-[#F7F8FB]">
            <X size={18} />
          </button>
        </div>

        <h3 className="font-bold text-xl text-[#1A1A2E] mb-1">Add Multiple Birthdays</h3>
        <p className="text-sm text-[#6B7280] mb-4">Add several people at once — fill in as many rows as you'd like.</p>

        {/* overflow-y-auto is what makes this section scrollable independently of the modal;
            flex-1 lets it fill whatever space is left between the header and the buttons below. */}
        <div className="flex-1 overflow-y-auto -mr-2 pr-2 space-y-3 mb-4">
          {rows.map((row, i) => (
            <div key={i} className="bg-[#F7F8FB] border border-[#EBEDF3] rounded-xl p-3">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-medium text-[#9CA3AF]">#{i + 1}</span>
                <button
                  type="button"
                  onClick={() => removeRow(i)}
                  disabled={rows.length === 1} // last remaining row can't be deleted
                  className="text-[#9CA3AF] hover:text-[#E8536B] disabled:opacity-30 disabled:cursor-not-allowed"
                >
                  <Trash2 size={14} />
                </button>
              </div>

              <input
                value={row.name}
                onChange={(e) => updateRow(i, "name", e.target.value)}
                placeholder="Name"
                className="w-full mb-2 px-3 py-2 rounded-lg border border-[#E2E4EC] bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#6D5AE6]/30"
              />
              <div className="mb-2">
                <DateOfBirthPicker value={row.dob} onChange={(dob) => updateRow(i, "dob", dob)} />
              </div>

              <div className="flex items-center gap-2">
                <input
                  value={row.phone}
                  onChange={(e) => updateRow(i, "phone", e.target.value)}
                  placeholder="Phone (optional)"
                  className="flex-1 px-3 py-2 rounded-lg border border-[#E2E4EC] bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#6D5AE6]/30"
                />
                <label className="flex items-center gap-1.5 text-sm text-[#374151] shrink-0 select-none">
                  <input
                    type="checkbox"
                    checked={row.remind}
                    onChange={(e) => updateRow(i, "remind", e.target.checked)}
                    className="w-4 h-4 rounded accent-[#6D5AE6]"
                  />
                  Remind
                </label>
              </div>
            </div>
          ))}
        </div>

        <button
          type="button"
          onClick={addRow}
          className="flex items-center gap-1.5 text-sm font-medium text-[#6D5AE6] mb-4 hover:underline w-fit"
        >
          <Plus size={15} /> Add another row
        </button>

        {error && <p className="text-sm text-[#E8536B] mb-3">{error}</p>}

        <button type="submit" className="w-full py-3 rounded-xl bg-[#6D5AE6] text-white text-sm font-semibold hover:bg-[#5B48D1]">
          Save Birthdays
        </button>
      </form>
    </div>
  );
}

// ============================================================================
// CALENDAR PAGE  (full month grid + list view)
// ============================================================================
function CalendarPage({ people }) {
  const openPerson = useEditPerson(); // shared "open editor" function via context
  const [dayDetail, setDayDetail] = useState(null); // { label, celebs } | null -- the "pick who" popup for multi-person days
  const [cursor, setCursor] = useState(() => new Date()); // which month is showing
  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const today = startOfDay(new Date());

  // Map of { dayNumber: [person, person, ...] } for the visible month.
  const byDay = useMemo(() => {
    const map = {};
    people.forEach((p) => {
      const d = parseDob(p.dob);
      if (d.getMonth() === month) {
        map[d.getDate()] = map[d.getDate()] || []; // create the array the first time we see this day
        map[d.getDate()].push(p);
      }
    });
    return map;
  }, [people, month]);

  // Object.entries turns { 5: [...], 22: [...] } into [["5", [...]], ["22", [...]]];
  // we sort numerically since object keys come back as strings.
  const monthList = Object.entries(byDay).sort((a, b) => Number(a[0]) - Number(b[0]));

  const cells = [];
  for (let i = 0; i < firstDay; i++) cells.push(null);
  for (let day = 1; day <= daysInMonth; day++) cells.push(day);

  return (
    <div>
      <PageHeader title="Calendar" subtitle="View all birthdays on a monthly calendar." />

      <div className="bg-white border border-[#EBEDF3] rounded-2xl p-5 mb-5">
        <h2 className="font-semibold text-[#1A1A2E] mb-3">{MONTH_NAMES[month]}'s Birthdays ({monthList.length})</h2>
        {monthList.length === 0 ? (
          <p className="text-sm text-[#6B7280]">No birthdays in {MONTH_NAMES[month]}.</p>
        ) : (
          <div className="space-y-1">
            {monthList.map(([day, celebs]) =>
              // celebs is the array of people sharing that day; usually length 1, but could be more
              celebs.map((p) => (
                <div
                  key={p.id}
                  onClick={() => openPerson(p)} // opens this person's editor directly
                  className="flex items-center gap-3 px-2 py-2 rounded-xl hover:bg-[#F7F8FB] cursor-pointer"
                >
                  <Avatar person={p} size={32} />
                  <div>
                    <p className="text-sm font-medium">{p.name}</p>
                    <p className="text-xs text-[#6B7280]">{MONTH_NAMES[month]} {day} · {daysUntil(p)} days away</p>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      <div className="bg-white border border-[#EBEDF3] rounded-2xl p-5">
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-semibold text-[#1A1A2E]">{MONTH_NAMES[month]} {year}</h2>
          <div className="flex gap-1">
            <button onClick={() => setCursor(new Date(year, month - 1, 1))} className="w-8 h-8 rounded-lg bg-[#F3F1FE] text-[#6D5AE6] flex items-center justify-center">
              <ChevronLeft size={15} />
            </button>
            <button onClick={() => setCursor(new Date(year, month + 1, 1))} className="w-8 h-8 rounded-lg bg-[#F3F1FE] text-[#6D5AE6] flex items-center justify-center">
              <ChevronRight size={15} />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-7 gap-2 mb-2">
          {WEEKDAY_LABELS.map((w) => (
            <div key={w} className="text-center text-xs font-medium text-[#9CA3AF]">{w}</div>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-2">
          {cells.map((day, i) => {
            const isToday = day && year === today.getFullYear() && month === today.getMonth() && day === today.getDate();
            const celebs = day ? byDay[day] : null;
            const hasBirthday = Boolean(celebs && celebs.length > 0);
            // Use the first celebrant's palette color to tint the WHOLE cell, so the
            // birthday visually "owns" that date instead of a small dot in the corner.
            const cellColor = hasBirthday ? avatarColor(celebs[0].id) : null;

            return (
              <div
                key={i}
                title={hasBirthday ? celebs.map((c) => c.name).join(", ") : undefined} // hover tooltip lists everyone that day
                onClick={() => {
                  if (!hasBirthday) return; // ordinary empty days aren't clickable
                  if (celebs.length === 1) openPerson(celebs[0]); // exactly one person -> go straight to editing them
                  else setDayDetail({ label: `${MONTH_NAMES[month]} ${day}`, celebs }); // several -> let the user pick who
                }}
                className={`aspect-square rounded-xl border p-1.5 flex flex-col overflow-hidden relative ${
                  !day
                    ? "border-transparent"          // blank leading cells: invisible
                    : hasBirthday
                    ? "border-transparent cursor-pointer"  // birthday cells: colored background instead of a border, and clickable
                    : "bg-white border-[#EBEDF3]"    // ordinary empty day
                } ${isToday && !hasBirthday ? "ring-2 ring-[#6D5AE6] bg-[#F3F1FE]" : ""}`}
                style={hasBirthday ? { background: cellColor.bg } : undefined}
                // inline style here because the color is dynamic (depends on WHICH person), not a fixed class
              >
                {day && ( // skip rendering contents entirely for blank leading cells
                  <>
                    {/* Day number sits in the corner in a small pill so it stays legible
                        on top of a colored background or a photo. */}
                    <span
                      className={`text-[10px] font-semibold px-1 rounded z-10 ${
                        hasBirthday ? "bg-white/70" : isToday ? "text-[#6D5AE6]" : "text-[#9CA3AF]"
                      }`}
                      style={hasBirthday ? { color: cellColor.fg, alignSelf: "flex-start" } : undefined}
                    >
                      {day}
                      {isToday && hasBirthday ? " •" : ""} {/* small marker if today ALSO has a birthday */}
                    </span>

                    {hasBirthday && (
                      // Fills most of the cell with the celebrant's photo/initial (percentage-sized,
                      // not a fixed pixel Avatar, so it scales with the grid), plus their first name
                      // in a tiny truncated label underneath.
                      <div className="flex-1 flex flex-col items-center justify-center min-h-0">
                        {celebs[0].photo ? (
                          <img
                            src={celebs[0].photo}
                            alt={celebs[0].name}
                            className="w-[55%] aspect-square rounded-full object-cover"
                          />
                        ) : (
                          <div
                            className="w-[55%] aspect-square rounded-full flex items-center justify-center font-bold text-sm"
                            style={{ background: "rgba(255,255,255,0.55)", color: cellColor.fg }}
                          >
                            {celebs[0].name.charAt(0).toUpperCase()}
                          </div>
                        )}
                        <span
                          className="text-[9px] font-semibold leading-tight mt-0.5 max-w-full truncate px-0.5"
                          style={{ color: cellColor.fg }}
                        >
                          {celebs[0].name.split(" ")[0]} {/* first name only -- keeps it readable at this size */}
                        </span>
                      </div>
                    )}

                    {celebs && celebs.length > 1 && ( // small "+N" badge when more than one birthday shares a day
                      <span
                        className="absolute bottom-1 right-1 text-[9px] font-bold bg-white/90 rounded-full w-4 h-4 flex items-center justify-center"
                        style={{ color: cellColor.fg }}
                      >
                        +{celebs.length - 1}
                      </span>
                    )}
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {dayDetail && (
        <DayDetailModal
          label={dayDetail.label}
          celebs={dayDetail.celebs}
          onClose={() => setDayDetail(null)}
          onPick={(p) => { openPerson(p); setDayDetail(null); }} // open that person's editor AND close this popup
        />
      )}
    </div>
  );
}

// Popup shown when a calendar day has MORE than one person on it -- lets the
// user pick which one they meant to open, instead of guessing on their behalf.
function DayDetailModal({ label, celebs, onClose, onPick }) {
  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} className="bg-white rounded-2xl p-6 w-full max-w-sm border border-[#EBEDF3] max-h-[80vh] flex flex-col">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-semibold text-lg text-[#1A1A2E]">{label}</h3>
          <button onClick={onClose} className="p-1 rounded-lg hover:bg-[#F7F8FB]">
            <X size={18} />
          </button>
        </div>
        <div className="space-y-1 overflow-y-auto -mr-2 pr-2">
          {celebs.map((p) => (
            <button
              key={p.id}
              onClick={() => onPick(p)}
              className="w-full flex items-center gap-3 px-2 py-2 rounded-xl hover:bg-[#F7F8FB] text-left"
            >
              <Avatar person={p} size={32} />
              <div>
                <p className="text-sm font-medium">{p.name}</p>
                <p className="text-xs text-[#6B7280]">{milestoneLabel(p)}</p>
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// SETTINGS PAGE
// ============================================================================
function SettingsPage({ templates, setTemplate, autoTextsOn, setAutoTextsOn, people }) {
  // These "draft" values let the user edit freely without changing the
  // real app state until they explicitly click "Save Settings." One draft
  // per type, all saved together by the single button at the bottom.
  const [draftTemplates, setDraftTemplates] = useState(templates);
  const [draftAutoTexts, setDraftAutoTexts] = useState(autoTextsOn);
  const [saved, setSaved] = useState(false); // controls the temporary "Saved ✓" button label

  function handleSave() {
    // setTemplate is actually `updateTemplate(type, value)` from App.jsx --
    // each call saves straight to its own column in Supabase.
    for (const type of Object.keys(draftTemplates)) setTemplate(type, draftTemplates[type]);
    setAutoTextsOn(draftAutoTexts);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000); // revert the button label back after 2 seconds
  }

  // A believable fallback preview person for each type, used only when the
  // account has no REAL entry of that type yet to preview against.
  const FALLBACK_PREVIEW = {
    birthday: { id: "preview-birthday", name: "Emma", dob: `${new Date().getFullYear() - 25}-01-01`, type: "birthday" },
    anniversary: { id: "preview-anniversary", name: "Alex & Sam", dob: `${new Date().getFullYear() - 5}-06-15`, type: "anniversary" },
    event: { id: "preview-event", name: "Family Trip", dob: `${new Date().getFullYear()}-08-01`, type: "event", repeating: true },
  };
  // Prefer a REAL saved entry of each type so the preview feels concrete,
  // falling back to the synthetic example above if the account has none yet.
  function previewFor(type) {
    return people.find((p) => p.type === type) || FALLBACK_PREVIEW[type];
  }

  return (
    <div className="max-w-xl">
      <PageHeader title="Settings" subtitle="Manage your birthday reminder and messaging preferences." />

      <div className="bg-white border border-[#EBEDF3] rounded-2xl p-5 mb-5 flex items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-full bg-[#F3F1FE] text-[#6D5AE6] flex items-center justify-center shrink-0">
            <Bell size={16} />
          </div>
          <div>
            <p className="font-medium text-sm text-[#1A1A2E]">Automated Reminders</p>
            <p className="text-sm text-[#6B7280] mt-0.5">
              A day before each entry (with contact info saved), you'll be prompted on your Dashboard to
              confirm and send a message -- by text, email, or Instagram, whichever each person is set to.
            </p>
          </div>
        </div>
        <button
          onClick={() => setDraftAutoTexts((v) => !v)} // flip true/false based on the PREVIOUS value
          className={`w-11 h-6 rounded-full transition-colors relative shrink-0 ${draftAutoTexts ? "bg-[#6D5AE6]" : "bg-[#D1D5DB]"}`}
        >
          <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-transform ${draftAutoTexts ? "translate-x-5" : "translate-x-0.5"}`} />
          {/* this is a hand-built toggle switch: a colored track + a white circle that slides via translate-x */}
        </button>
      </div>

      {/* One editor per entry type -- this is the actual fix for messages
          "looking weird": a birthday text and an anniversary text no longer
          share the same wording, since each type has its own template. */}
      {PERSON_TYPES.map((t) => (
        <TemplateEditor
          key={t.id}
          typeMeta={t}
          value={draftTemplates[t.id]}
          onChange={(value) => setDraftTemplates((prev) => ({ ...prev, [t.id]: value }))}
          previewPerson={previewFor(t.id)}
        />
      ))}

      <button onClick={handleSave} className="flex items-center gap-2 bg-[#6D5AE6] text-white px-4 py-2.5 rounded-xl text-sm font-medium hover:bg-[#5B48D1] mb-5">
        {saved ? "Saved ✓" : "Save Settings"} {/* swaps label briefly after a successful save */}
      </button>

      <div className="bg-[#F3F1FE] border border-[#E4DEFC] rounded-2xl p-4 flex gap-3">
        <Info size={16} className="text-[#6D5AE6] shrink-0 mt-0.5" />
        <p className="text-sm text-[#4B4470]">
          Reminders only appear for entries that have contact info saved for their chosen channel. You'll see
          them on your Dashboard a day before each one — confirm to send, or skip. Text and email open your
          own device's messaging/mail app with nothing extra to set up; Instagram copies the message and opens
          their profile, since Instagram doesn't allow pre-filled DMs.
        </p>
      </div>
    </div>
  );
}

// One card: a type's icon/label, its template textarea, and a live preview
// rendered against a real (or fallback) example of that type.
function TemplateEditor({ typeMeta, value, onChange, previewPerson }) {
  const Icon = typeMeta.icon;
  const greeting = buildGreeting(previewPerson); // the auto-generated part -- name/age already baked in, nothing to configure
  return (
    <div className="bg-white border border-[#EBEDF3] rounded-2xl p-5 mb-5">
      <div className="flex items-center gap-2 mb-1">
        <Icon size={15} className="text-[#6D5AE6]" />
        <p className="font-medium text-sm text-[#1A1A2E]">{typeMeta.label} message</p>
      </div>
      <p className="text-sm text-[#6B7280] mb-3">
        Birthdayly automatically greets them by name -- write anything you'd like added after that, in your own words.
      </p>
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={2}
        placeholder="e.g. Hope you have an amazing day!"
        className="w-full mb-4 px-3 py-2.5 rounded-xl border border-[#E2E4EC] bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#6D5AE6]/30"
      />
      <p className="text-xs font-medium text-[#9CA3AF] mb-1.5">Full message preview</p>
      <div className="bg-[#F7F8FB] rounded-xl p-3 text-sm text-[#374151]">
        {value.trim() ? `${greeting} ${value}` : greeting} {/* live preview updates as you type, before saving */}
      </div>
    </div>
  );
}

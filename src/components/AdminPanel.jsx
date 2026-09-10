import React, { useEffect, useState } from "react";
import { ChevronDown, ChevronUp, ShieldCheck, Users } from "lucide-react";
import { supabase } from "../lib/supabaseClient.js";

// Small standalone copies of two date helpers from App.jsx. Deliberately
// NOT imported from there -- App.jsx already imports AdminPanel (to render
// the Admin tab), so importing back the other way would create a circular
// dependency between the two files. Duplicating ~10 lines here is simpler
// and safer than restructuring the whole app around a shared utils file.
const MONTH_NAMES_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function formatShort(dobString) {
  const [y, m, d] = dobString.split("-").map(Number);
  return `${MONTH_NAMES_SHORT[m - 1]} ${d}`;
}
function ageTurning(dobString) {
  const [y, m, d] = dobString.split("-").map(Number);
  const dob = new Date(y, m - 1, d);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  let next = new Date(today.getFullYear(), dob.getMonth(), dob.getDate());
  if (next < today) next = new Date(today.getFullYear() + 1, dob.getMonth(), dob.getDate());
  return next.getFullYear() - dob.getFullYear();
}
function ordinal(n) {
  const suffixes = ["th", "st", "nd", "rd"];
  const remainder = n % 100;
  return n + (suffixes[(remainder - 20) % 10] || suffixes[remainder] || suffixes[0]);
}
function milestoneLabel(person) {
  const years = ageTurning(person.dob);
  if (person.type === "anniversary") return `${ordinal(years)} anniversary`;
  if (person.type === "event") return "Recurring event";
  return `Turning ${years}`;
}

export default function AdminPanel() {
  const [users, setUsers] = useState([]);       // every row from `profiles`
  const [peopleByUser, setPeopleByUser] = useState({}); // { [user_id]: [person, person, ...] }
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState(null); // which user's row is expanded, or null

  useEffect(() => {
    async function load() {
      // Both of these only return every row (not just the admin's own)
      // because of the "admins read all" RLS policies in schema.sql --
      // this component doesn't need any special admin-only API, the
      // database itself is what's granting the wider access.
      const [{ data: profiles, error: profilesError }, { data: people, error: peopleError }] = await Promise.all([
        supabase.from("profiles").select("*").order("created_at", { ascending: false }),
        supabase.from("people").select("*"),
      ]);

      if (profilesError || peopleError) {
        console.warn("Birthdayly admin: failed to load", profilesError || peopleError);
        setLoading(false);
        return;
      }

      // Group the flat `people` list by whose account each row belongs to,
      // so the UI can show "3 birthdays" per user without re-querying per row.
      const grouped = {};
      (people || []).forEach((p) => {
        grouped[p.user_id] = grouped[p.user_id] || [];
        grouped[p.user_id].push(p);
      });

      setUsers(profiles || []);
      setPeopleByUser(grouped);
      setLoading(false);
    }
    load();
  }, []);

  if (loading) {
    return <p className="text-sm text-[#6B7280]">Loading users…</p>;
  }

  return (
    <div>
      <div className="flex items-center gap-2 mb-1">
        <h1 className="text-2xl font-bold text-[#1A1A2E]">Admin</h1>
      </div>
      <p className="text-sm text-[#6B7280] mb-6">
        Every account on this Birthdayly instance, and how many entries each one has saved. This view is read-only
        by design -- an admin can see that data exists, but editing it stays private to each account.
      </p>

      <div className="grid grid-cols-2 gap-4 mb-6">
        <div className="bg-white border border-[#EBEDF3] rounded-2xl p-4">
          <div className="w-9 h-9 rounded-full bg-[#EDE9FE] text-[#7C3AED] flex items-center justify-center mb-3">
            <Users size={16} />
          </div>
          <p className="text-2xl font-bold text-[#1A1A2E] leading-none">{users.length}</p>
          <p className="text-xs text-[#6B7280] mt-1.5">Total accounts</p>
        </div>
        <div className="bg-white border border-[#EBEDF3] rounded-2xl p-4">
          <div className="w-9 h-9 rounded-full bg-[#DBEAFE] text-[#2563EB] flex items-center justify-center mb-3">
            <ShieldCheck size={16} />
          </div>
          <p className="text-2xl font-bold text-[#1A1A2E] leading-none">{users.filter((u) => u.is_admin).length}</p>
          <p className="text-xs text-[#6B7280] mt-1.5">Admins</p>
        </div>
      </div>

      <div className="bg-white border border-[#EBEDF3] rounded-2xl divide-y divide-[#EBEDF3]">
        {users.map((u) => {
          const theirPeople = peopleByUser[u.id] || [];
          const isOpen = expanded === u.id;
          return (
            <div key={u.id}>
              <button
                onClick={() => setExpanded(isOpen ? null : u.id)} // click again to collapse
                className="w-full flex items-center justify-between px-4 py-3 text-left hover:bg-[#F7F8FB]"
              >
                <div>
                  <p className="text-sm font-medium text-[#1A1A2E] flex items-center gap-1.5">
                    {u.email}
                    {u.is_admin && (
                      <span className="text-[10px] font-semibold bg-[#EDE9FE] text-[#7C3AED] px-1.5 py-0.5 rounded-full">
                        ADMIN
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-[#6B7280] mt-0.5">
                    Joined {new Date(u.created_at).toLocaleDateString()} · {theirPeople.length} saved
                  </p>
                </div>
                {isOpen ? <ChevronUp size={16} className="text-[#9CA3AF]" /> : <ChevronDown size={16} className="text-[#9CA3AF]" />}
              </button>

              {isOpen && (
                <div className="px-4 pb-3">
                  {theirPeople.length === 0 ? (
                    <p className="text-xs text-[#9CA3AF] py-2">Nothing saved yet.</p>
                  ) : (
                    <div className="space-y-1">
                      {theirPeople.map((p) => (
                        <div key={p.id} className="flex items-center justify-between text-sm py-1.5">
                          <span className="text-[#374151]">{p.name}</span>
                          <span className="text-xs text-[#6B7280]">
                            {formatShort(p.dob)} · {milestoneLabel(p)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

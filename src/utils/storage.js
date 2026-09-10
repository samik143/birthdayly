// Unlike the sandboxed preview artifact (which isn't allowed to touch
// browser storage), this is a real deployed web page -- so we can use
// window.localStorage directly. Everything here is synchronous, which
// is why we don't need async/await like the AsyncStorage version did.

const KEYS = {
  people: "birthdayly:people",     // key under which the birthday list is stored
  template: "birthdayly:template", // key for the saved message template string
  autoTexts: "birthdayly:autoTexts", // key for the on/off reminder setting
};

// Reads and JSON-parses the saved birthday list.
// Returns null if nothing has been saved yet (first-ever visit).
export function loadPeople() {
  const raw = localStorage.getItem(KEYS.people); // returns a string or null
  return raw ? JSON.parse(raw) : null;            // parse it back into an array, or hand back null
}

// Stringifies the array and writes it to localStorage.
export function savePeople(people) {
  localStorage.setItem(KEYS.people, JSON.stringify(people)); // JSON.stringify turns the array into text
}

// Template is already a plain string, so no JSON needed -- but we still
// guard against "" vs missing, since setItem can't store null directly.
export function loadTemplate() {
  return localStorage.getItem(KEYS.template); // string, or null if never saved
}
export function saveTemplate(template) {
  localStorage.setItem(KEYS.template, template);
}

// Booleans aren't a real localStorage type (everything is a string), so
// we store "true"/"false" and convert back manually on read.
export function loadAutoTexts() {
  const raw = localStorage.getItem(KEYS.autoTexts); // "true", "false", or null
  return raw === null ? null : raw === "true";       // null = "never saved"; otherwise convert to boolean
}
export function saveAutoTexts(on) {
  localStorage.setItem(KEYS.autoTexts, String(on)); // String(true) -> "true"
}

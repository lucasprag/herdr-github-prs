// The person's sections (name and GitHub query, in order). Kept in Herdr's
// shared state, not per-copy localStorage, which resets when the layout
// rebuilds.

import { shared, setShared } from "herdr";
import { DEFAULT_SECTIONS } from "./query.js";

export { DEFAULT_SECTIONS };

const PREFS = "github-prs.prefs";

export function readPrefs() {
  const p = shared(PREFS) ?? {};
  const sections = Array.isArray(p.sections)
    ? p.sections.filter((s) => s && typeof s.id === "string").map((s) => ({ id: s.id, name: String(s.name ?? ""), query: String(s.query ?? "") }))
    : [];
  return { sections: sections.length ? sections : DEFAULT_SECTIONS };
}

export function writePrefs(patch) {
  setShared(PREFS, { ...readPrefs(), ...patch });
}

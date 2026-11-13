// Section queries. Pure: no Herdr imports, so `node --test` can load it as is.
//
// A section's query is a GitHub search, sent as written, with two additions:
//
//   @today, @today-30d     local midnight today, and the date 30 days before
//   stage:approved,queued  panel filters, applied to GitHub's answer for what
//   requested:@me,team     search can't ask: merge queue, conflicts, and a
//                          team request you haven't approved yet
//
// Panel filters take commas for any of, and a leading `-` negates them.

// A PR has exactly one stage: the first of these that holds.
export const STAGES = [
  ["merged", "merged"],
  ["closed", "closed without merging"],
  ["queued", "in a merge queue"],
  ["draft", "a draft"],
  ["conflicts", "conflicts with its base branch"],
  ["changes", "changes requested"],
  ["failing", "checks failed"],
  ["approved", "approved"],
  ["waiting", "waiting for review"],
];

const REQUESTED = ["@me", "team"];

// The sections the panel starts with, and Settings' Restore defaults.
const MINE = "author:@me is:pr is:open archived:false updated:>=@today-30d";

export const DEFAULT_SECTIONS = [
  { id: "review", name: "Needs your review", query: "requested:@me,team review-requested:@me -author:@me is:pr is:open archived:false updated:>=@today-30d" },
  { id: "action", name: "Needs action", query: `stage:conflicts,changes,failing ${MINE}` },
  { id: "merge", name: "Ready to merge", query: `stage:approved ${MINE}` },
  { id: "queue", name: "In merge queue", query: `stage:queued ${MINE}` },
  { id: "waiting", name: "Waiting for review", query: `stage:waiting ${MINE}` },
  { id: "drafts", name: "Your drafts", query: `stage:draft ${MINE}` },
  { id: "merged", name: "Merged today", query: "merged:>=@today author:@me is:pr is:merged archived:false" },
];

// The help table, as the help page shows it.
export const SYNTAX = [
  ["is:pr is:open author:@me", "any GitHub search; it goes to GitHub as written"],
  ["sort:updated-desc", "GitHub returns at most 100 PRs per search; sort picks which"],
  ["merged:>=@today", "@today is local midnight, so the search follows your day"],
  ["updated:>=@today-30d", "@today-<n>d is that many days before today"],
  ["stage:conflicts,changes,failing", `panel filter, the PR's stage: ${STAGES.map(([s]) => s).join(", ")}. A PR has the first that holds, in that order`],
  ["requested:@me,team", "panel filter: your review is requested of you, or of a team of yours and you haven't approved"],
];

export function ciState(pr) {
  const s = pr.commits?.nodes?.[0]?.commit?.statusCheckRollup?.state ?? null;
  if (s === "SUCCESS") return "passing";
  if (s === "FAILURE" || s === "ERROR") return "failing";
  if (s === "PENDING" || s === "EXPECTED") return "pending";
  return "none";
}

export function stageOf(pr) {
  if (pr.merged) return "merged";
  if (pr.closed) return "closed";
  if (pr.isInMergeQueue) return "queued";
  if (pr.isDraft) return "draft";
  if (pr.mergeable === "CONFLICTING") return "conflicts";
  if (pr.reviewDecision === "CHANGES_REQUESTED") return "changes";
  if (ciState(pr) === "failing") return "failing";
  if (pr.reviewDecision === "APPROVED") return "approved";
  return "waiting";
}

/** Who the PR asks to review: "@me" directly, "team" (a team of mine, and I haven't approved). */
export function requestedOf(pr, me, teams) {
  const requests = pr.reviewRequests?.nodes?.map((n) => n.requestedReviewer).filter(Boolean) ?? [];
  const out = [];
  if (requests.some((r) => r.__typename === "User" && r.login === me)) out.push("@me");
  const myReview = pr.latestReviews?.nodes?.find((r) => r.author?.login === me)?.state;
  if (requests.some((r) => r.__typename === "Team" && teams.has(r.slug)) && myReview !== "APPROVED") out.push("team");
  return out;
}

/** Splits on spaces outside double quotes, keeping the quotes for GitHub. */
export function tokenize(text) {
  const out = [];
  let cur = "";
  let quoted = false;
  for (const ch of String(text ?? "")) {
    if (ch === '"') quoted = !quoted;
    if (/\s/.test(ch) && !quoted) {
      if (cur) out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (cur) out.push(cur);
  return out;
}

const PANEL = {
  stage: { values: STAGES.map(([s]) => s), test: (values) => (pr) => values.includes(stageOf(pr)) },
  requested: {
    values: REQUESTED,
    test: (values) => (pr, ctx) => requestedOf(pr, ctx.me, ctx.teams).some((r) => values.includes(r)),
  },
};

/**
 * { error, github, test(pr, { me, teams }) }: `github` is the search to send
 * (dates not yet filled in, see expandDates), `test` the panel filters.
 */
export function parseQuery(text) {
  const github = [];
  const tests = [];
  for (const token of tokenize(text)) {
    const negate = token.startsWith("-");
    const body = negate ? token.slice(1) : token;
    const colon = body.indexOf(":");
    const key = colon > 0 ? body.slice(0, colon).toLowerCase() : "";
    const filter = PANEL[key];
    if (!filter) {
      github.push(token);
      continue;
    }
    const values = body.slice(colon + 1).split(",").map((v) => v.trim().toLowerCase()).filter(Boolean);
    if (!values.length) return fail(`${key}: needs a value: ${filter.values.join(", ")}`);
    const bad = values.find((v) => !filter.values.includes(v));
    if (bad) return fail(`${key}:${bad} isn't one of ${filter.values.join(", ")}`);
    const fn = filter.test(values);
    tests.push(negate ? (pr, ctx) => !fn(pr, ctx) : fn);
  }
  if (!github.length) return fail("Add a GitHub search, such as is:pr is:open author:@me");
  return { error: null, github: github.join(" "), test: (pr, ctx) => tests.every((f) => f(pr, ctx)) };
}

const fail = (error) => ({ error, github: "", test: () => false });

const pad = (n) => String(Math.floor(Math.abs(n))).padStart(2, "0");
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Fills in @today (local midnight with this machine's offset) and @today-<n>d (a date). */
export function expandDates(text, now = new Date()) {
  return text.replace(/@today(?:-(\d+)d)?/g, (_m, days) => {
    const d = new Date(now);
    d.setHours(0, 0, 0, 0);
    if (days) {
      d.setDate(d.getDate() - Number(days));
      return ymd(d);
    }
    const off = -d.getTimezoneOffset();
    return `${ymd(d)}T00:00:00${off >= 0 ? "+" : "-"}${pad(off / 60)}:${pad(off % 60)}`;
  });
}

/** When the PR last moved: merged PRs by their merge, the rest by their last update. */
export const movedAt = (pr) => Date.parse(pr.merged ? pr.mergedAt : pr.updatedAt);

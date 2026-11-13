// Run with: node --test
process.env.TZ = "America/Toronto";

import { test } from "node:test";
import assert from "node:assert/strict";
import { parseQuery, expandDates, stageOf, tokenize, DEFAULT_SECTIONS } from "../app/mods/github-prs/query.js";

const DEFAULTS = Object.fromEntries(DEFAULT_SECTIONS.filter((s) => s.id !== "merged").map((s) => [s.id, s.query]));

// The panel's classification before sections were configurable.
function classify(pr, me, teams) {
  const mine = pr.author?.login === me;
  const requests = pr.reviewRequests?.nodes?.map((n) => n.requestedReviewer).filter(Boolean) ?? [];
  const ci = pr.commits?.nodes?.[0]?.commit?.statusCheckRollup?.state ?? null;
  if (mine) {
    if (pr.isInMergeQueue) return "queue";
    if (pr.isDraft) return "drafts";
    if (pr.reviewDecision === "CHANGES_REQUESTED" || pr.mergeable === "CONFLICTING" || ci === "FAILURE" || ci === "ERROR") return "action";
    if (pr.reviewDecision === "APPROVED") return "merge";
    return "waiting";
  }
  if (requests.some((r) => r.__typename === "User" && r.login === me)) return "review";
  const myReview = pr.latestReviews?.nodes?.find((r) => r.author?.login === me)?.state;
  if (requests.some((r) => r.__typename === "Team" && teams.has(r.slug)) && myReview !== "APPROVED") return "review";
  return null;
}

const ctx = { me: "ada", teams: new Set(["reviewers"]) };

// GitHub's side of the defaults: author:@me or -author:@me.
const githubSide = (query, pr) => {
  const mine = pr.author.login === ctx.me;
  if (query.includes("-author:@me")) return !mine;
  if (query.includes("author:@me")) return mine;
  return true;
};

function* prs() {
  const ci = [null, "SUCCESS", "FAILURE", "ERROR", "PENDING", "EXPECTED"];
  const decisions = [null, "APPROVED", "CHANGES_REQUESTED", "REVIEW_REQUIRED"];
  const mergeable = ["MERGEABLE", "CONFLICTING", "UNKNOWN"];
  const requests = [[], [{ __typename: "User", login: "ada" }], [{ __typename: "Team", slug: "reviewers" }], [{ __typename: "Team", slug: "other" }], [{ __typename: "User", login: "grace" }]];
  const reviews = [[], [{ state: "APPROVED", author: { login: "ada" } }], [{ state: "COMMENTED", author: { login: "ada" } }]];
  for (const author of ["ada", "grace"])
    for (const isInMergeQueue of [false, true])
      for (const isDraft of [false, true])
        for (const state of ci)
          for (const reviewDecision of decisions)
            for (const m of mergeable)
              for (const req of requests)
                for (const rev of reviews)
                  yield {
                    author: { login: author }, isInMergeQueue, isDraft, reviewDecision, mergeable: m, merged: false, closed: false,
                    commits: { nodes: state ? [{ commit: { statusCheckRollup: { state } } }] : [] },
                    reviewRequests: { nodes: req.map((r) => ({ requestedReviewer: r })) },
                    latestReviews: { nodes: rev },
                  };
}

test("the default sections hold the same open PRs as before", () => {
  const parsed = Object.entries(DEFAULTS).map(([k, q]) => [k, q, parseQuery(q)]);
  let n = 0;
  for (const pr of prs()) {
    const got = parsed.filter(([, q, p]) => githubSide(q, pr) && p.test(pr, ctx)).map(([k]) => k);
    const want = classify(pr, ctx.me, ctx.teams);
    assert.deepEqual(got, want ? [want] : [], JSON.stringify(pr));
    n++;
  }
  assert.ok(n > 1000);
});

test("panel filters come out; the rest goes to GitHub as written", () => {
  const p = parseQuery('is:pr repo:acme/api "some words" -stage:draft requested:team');
  assert.equal(p.error, null);
  assert.equal(p.github, 'is:pr repo:acme/api "some words"');
  assert.deepEqual(tokenize('label:"needs review" x'), ['label:"needs review"', "x"]);
});

test("a negated panel filter", () => {
  const p = parseQuery("is:pr -stage:draft,queued");
  assert.equal(p.test({ isDraft: true }, ctx), false);
  assert.equal(p.test({ isInMergeQueue: true }, ctx), false);
  assert.equal(p.test({ reviewDecision: "APPROVED" }, ctx), true);
});

test("errors", () => {
  assert.match(parseQuery("is:pr stage:nope").error, /stage:nope isn't one of/);
  assert.match(parseQuery("is:pr stage:").error, /needs a value/);
  assert.match(parseQuery("stage:draft").error, /Add a GitHub search/);
  assert.match(parseQuery("").error, /Add a GitHub search/);
  assert.equal(parseQuery("is:pr state:open").error, null);
});

test("stages, in order", () => {
  assert.equal(stageOf({ merged: true, isInMergeQueue: true }), "merged");
  assert.equal(stageOf({ isInMergeQueue: true, isDraft: true }), "queued");
  assert.equal(stageOf({ mergeable: "CONFLICTING", reviewDecision: "APPROVED" }), "conflicts");
  assert.equal(stageOf({ reviewDecision: "APPROVED", commits: { nodes: [{ commit: { statusCheckRollup: { state: "ERROR" } } }] } }), "failing");
  assert.equal(stageOf({}), "waiting");
});

test("@today is local midnight; @today-<n>d a local date", () => {
  const now = new Date(Date.UTC(2026, 10, 13, 3)); // Nov 12, 22:00 in Toronto
  assert.equal(expandDates("merged:>=@today", now), "merged:>=2026-11-12T00:00:00-05:00");
  assert.equal(expandDates("updated:>=@today-30d x", now), "updated:>=2026-10-13 x");
});

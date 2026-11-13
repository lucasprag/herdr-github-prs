// Pull requests on github.com, in sections. Each section is a name and a
// GitHub search (query.js), set in Settings and kept in Herdr's shared state
// (prefs.js); the defaults sort the PRs that need me into what needs my
// review and where my own PRs stand. Sections with the same search share one
// `gh api graphql` call. Avatars are cached under data/github-prs/avatars.

import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { exec, theme, appHome, nextCommand } from "herdr";
import { mkdir, exists } from "fs/promises";
import { parseQuery, expandDates, ciState, movedAt } from "./query.js";
import { readPrefs, writePrefs } from "./prefs.js";
import { settingsPage, helpPage, newDraftSection } from "./pages.js";
import { iconButton } from "./ui.js";

const QUERY = `query($q: String!) { search(query: $q, type: ISSUE, first: 100) { issueCount nodes { ... on PullRequest {
  number title url isDraft updatedAt createdAt reviewDecision mergeable merged mergedAt closed
  isInMergeQueue mergeQueueEntry { position state }
  repository { nameWithOwner name } author { login avatarUrl }
  commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }
  reviewRequests(first: 20) { nodes { requestedReviewer { __typename ... on User { login } ... on Team { slug combinedSlug } } } }
  latestReviews(first: 20) { nodes { state author { login } } } } } } }`;

const REFRESH_MS = 120000;
const SYNC_MS = 1500;
const SPIN_MS = 900;
const AVATARS = "data/github-prs/avatars";

// What the PRs depend on; a change means asking GitHub again.
const dataKey = (prefs) => JSON.stringify(prefs.sections.map((s) => [s.id, s.query]));

function age(iso) {
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m`;
  if (s < 86400) return `${Math.round(s / 3600)}h`;
  return `${Math.round(s / 86400)}d`;
}

function statusWord(pr) {
  const entry = pr.isInMergeQueue ? pr.mergeQueueEntry : null;
  if (entry) {
    if (entry.state === "UNMERGEABLE") return ["Can't merge", "blocked"];
    if (entry.state === "MERGEABLE") return ["Merging", "done"];
    return [entry.position ? `Queued #${entry.position}` : "Queued", "muted"];
  }
  if (pr.merged) return ["Merged", "done"];
  if (pr.closed) return ["Closed", "dim"];
  if (pr.isDraft) return ["Draft", "dim"];
  if (pr.mergeable === "CONFLICTING") return ["Conflicts", "blocked"];
  if (pr.reviewDecision === "CHANGES_REQUESTED") return ["Changes requested", "blocked"];
  if (pr.reviewDecision === "APPROVED") return ["Approved", "done"];
  return ["Review required", "muted"];
}

// The PR icon, as GitHub draws it: gray draft, green open, yellow in the
// merge queue, purple merged, red closed, each with its Octicon (gh-<state>.svg,
// from @primer/octicons 19.15.0). Review and CI state stay in the status word
// and the check mark. GitHub's Primer colors, light and dark.
const GITHUB = {
  dark: { draft: "#9198a1", open: "#3fb950", queued: "#d29922", merged: "#ab7df8", closed: "#f85149" },
  light: { draft: "#59636e", open: "#1a7f37", queued: "#9a6700", merged: "#8250df", closed: "#d1242f" },
};

function prState(pr) {
  if (pr.merged) return "merged";
  if (pr.closed) return "closed";
  if (pr.isInMergeQueue) return "queued";
  if (pr.isDraft) return "draft";
  return "open";
}

function isDark(t) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(t.chrome ?? t.background ?? "");
  if (!m) return true;
  const [r, g, b] = m.slice(1).map((h) => parseInt(h, 16));
  return 0.299 * r + 0.587 * g + 0.114 * b < 128;
}

const iconColor = (t, pr) => GITHUB[isDark(t) ? "dark" : "light"][prState(pr)];
const prKey = (pr) => `${pr.repository.nameWithOwner}-${pr.number}`;

export default class PullRequests extends View {
  init(_props, cx) {
    this.page = "list"; // list | settings | help
    this.results = null; // { sectionId: { query, prs, error } } after the first load
    this.loadedKey = null;
    this.error = null;
    this.loading = true;
    this.folded = new Set();
    this.autoFolded = new Set(); // folded because empty; they open when PRs land
    this.avatars = {}; // login -> true (cached) | false (failed)
    this.draft = null; // the sections being edited
    this.helpBack = "list";
    this.refresh(cx);
    cx.timer.every(REFRESH_MS, (cx) => this.refresh(cx));
    // Another copy of the panel may save new sections.
    cx.timer.every(SYNC_MS, (cx) => {
      if (!this.busy && this.loadedKey && dataKey(readPrefs()) !== this.loadedKey) this.refresh(cx);
    });
    // keys.json / `herdr-app do`: github-prs.refresh, .settings, .help, .back,
    // .add-section:<name>=<query>.
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "refresh") this.refresh(cx);
        else if (c === "settings") this.openSettings(cx);
        else if (c === "help") this.openHelp(cx);
        else if (c === "back") this.back(cx);
        else if (c.startsWith("add-section:")) this.addSection(c.slice("add-section:".length));
        cx.notify();
      }
    });
  }

  // `add-section:<name>=<query>` adds the section at the end; a section with
  // that name already gets the new query instead.
  addSection(arg) {
    const eq = arg.indexOf("=");
    if (eq < 0) return;
    const name = arg.slice(0, eq).trim();
    const query = arg.slice(eq + 1).trim();
    if (!name || !query) return;
    const sections = readPrefs().sections;
    const same = sections.find((s) => s.name.toLowerCase() === name.toLowerCase());
    if (same) return writePrefs({ sections: sections.map((s) => (s === same ? { ...s, query } : s)) });
    const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "section";
    let id = base;
    for (let n = 2; sections.some((s) => s.id === id); n++) id = `${base}-${n}`;
    writePrefs({ sections: [...sections, { id, name, query }] });
  }

  async gh(args) {
    const r = await exec("gh", args);
    if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim().split("\n")[0] || `gh exited ${r.code}`);
    return r.stdout;
  }

  async search(q) {
    const out = JSON.parse(await this.gh(["api", "graphql", "-f", `q=${q}`, "-f", `query=${QUERY}`]));
    if (out.errors?.length) throw new Error(out.errors[0].message);
    return (out.data?.search?.nodes ?? []).filter((n) => n && n.number);
  }

  refresh(cx) {
    if (this.busy) return;
    this.busy = true;
    cx.notify(); // start the refresh icon spinning now, not when the data lands
    const started = Date.now();
    cx.spawn(async (cx) => {
      try {
        if (!this.me) {
          this.me = (await this.gh(["api", "user", "--jq", ".login"])).trim();
          const teams = (await this.gh(["api", "user/teams", "--jq", ".[].slug"])).split("\n").map((s) => s.trim()).filter(Boolean);
          this.teams = new Set(teams);
        }
        const prefs = readPrefs();
        const key = dataKey(prefs);
        const parsed = prefs.sections.map((s) => ({ s, p: parseQuery(s.query) }));
        const searches = new Map(); // GitHub query -> Promise<{ prs } | { error }>
        for (const { p } of parsed) {
          if (p.error) continue;
          const q = expandDates(p.github);
          if (!searches.has(q)) searches.set(q, this.search(q).then((prs) => ({ prs }), (e) => ({ error: String(e.message ?? e) })));
        }
        const ctx = { me: this.me, teams: this.teams };
        const results = {};
        const all = [];
        for (const { s, p } of parsed) {
          // A failed search keeps the PRs this same query found last time.
          const last = this.results?.[s.id]?.query === s.query ? this.results[s.id].prs : [];
          const r = p.error ? { error: p.error } : await searches.get(expandDates(p.github));
          if (r.error) { results[s.id] = { query: s.query, prs: last, error: r.error }; continue; }
          const prs = r.prs.filter((pr) => p.test(pr, ctx)).sort((a, b) => movedAt(b) - movedAt(a));
          results[s.id] = { query: s.query, prs, error: null };
          all.push(...prs);
        }
        for (const { s } of parsed) {
          const { prs, error } = results[s.id];
          const n = prs.length;
          const seen = this.results?.[s.id];
          if (error && this.autoFolded.has(s.id)) {
            this.folded.delete(s.id);
            this.autoFolded.delete(s.id);
          } else if (!seen && !error && n === 0 && !this.folded.has(s.id)) {
            this.folded.add(s.id);
            this.autoFolded.add(s.id);
          } else if (n > 0 && this.autoFolded.has(s.id)) {
            this.folded.delete(s.id);
            this.autoFolded.delete(s.id);
          }
        }
        this.results = results;
        this.loadedKey = key;
        this.error = null;
        this.loading = false;
        cx.notify();
        await this.fetchAvatars(all, cx);
      } catch (e) {
        this.error = String(e.message ?? e);
        this.loading = false;
      } finally {
        // At least one full turn, so a quick refresh still shows it happened.
        const left = SPIN_MS - (Date.now() - started);
        if (left > 0) await cx.sleep(left);
        this.busy = false;
      }
      cx.notify();
    });
  }

  // Avatars go through curl into the mod's own folder; a miss shows an initial.
  async fetchAvatars(nodes, cx) {
    const dir = `${appHome()}/${AVATARS}`;
    try { await mkdir(dir, { recursive: true }); } catch {}
    let changed = false;
    for (const pr of nodes) {
      const login = pr.author?.login, url = pr.author?.avatarUrl;
      if (!login || login in this.avatars) continue;
      const file = `${dir}/${login}.png`;
      try {
        if (!(await exists(file))) {
          if (!url) throw new Error("no url");
          const sep = url.includes("?") ? "&" : "?";
          const r = await exec("curl", ["-fsSL", "--max-time", "10", `${url}${sep}s=64`, "-o", file]);
          if (r.code !== 0) throw new Error(r.stderr);
        }
        this.avatars[login] = true;
      } catch {
        this.avatars[login] = false;
      }
      changed = true;
    }
    if (changed) cx.notify();
  }

  // ---- pages ----------------------------------------------------------------

  openSettings(cx) {
    this.draft = readPrefs().sections.map((s) => newDraftSection(s));
    this.page = "settings";
    cx.notify();
  }

  saveSettings(cx) {
    const sections = this.draft.map((d) => ({ id: d.id, name: d.name.value().trim() || "Untitled", query: d.query.value().trim() }));
    if (!sections.length) return;
    writePrefs({ sections });
    this.back(cx);
    this.refresh(cx);
  }

  openHelp(cx) {
    this.helpBack = this.page === "settings" ? "settings" : "list";
    this.page = "help";
    cx.notify();
  }

  closeHelp(cx) {
    this.page = this.helpBack;
    cx.notify();
  }

  back(cx) {
    this.page = "list";
    this.draft = null;
    cx.notify();
  }

  // ---- the list -------------------------------------------------------------

  avatar(t, login) {
    if (login && this.avatars[login]) return image(`${AVATARS}/${login}.png`).size(18).flex_none().rounded_full();
    return div().size(18).flex_none().rounded_full().bg(t.raised).border(1).border_color(t.border).flex().items_center().justify_center()
      .text_size(9.5).font_semibold().text_color(t.muted).child((login ?? "?")[0].toUpperCase());
  }

  ci(t, pr) {
    const s = ciState(pr);
    if (s === "passing") return svg("mods/github-prs/check.svg").size(13).flex_none().text_color(t.done);
    if (s === "failing") return svg("mods/github-prs/x.svg").size(13).flex_none().text_color(t.blocked);
    if (s === "pending") return div().size(7).mx(3).flex_none().rounded_full().bg(t.dim).loop("opacity", { from: 0.35, to: 1, period: 1200 });
    return null;
  }

  row(t, sectionId, pr) {
    const [word, tone] = statusWord(pr);
    const mark = pr.merged ? null : this.ci(t, pr);
    return v_flex()
      .id(`pr-${sectionId}-${prKey(pr)}`)
      .mx(8).px(10).py(6).gap(3).rounded(3).flex_none().cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .on_click(() => { exec("open", [pr.url]); })
      .child(h_flex().gap(8).items_center()
        .child(svg(`mods/github-prs/gh-${prState(pr)}.svg`).size(14).flex_none().text_color(iconColor(t, pr)))
        .child(div().flex_1().min_w(0).truncate().text_size(12.8).text_color(t.foreground).child(pr.title))
        .when(Boolean(mark), (el) => el.child(mark))
        .child(this.avatar(t, pr.author?.login)))
      .child(h_flex().pl(21).gap(6).items_center().text_size(11.5)
        .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(`${pr.repository.name} · #${pr.number} · ${age(pr.merged ? pr.mergedAt : pr.updatedAt)}`))
        .child(div().flex_none().text_color(t[tone] ?? t.muted).child(word)));
  }

  header(t, key, label, count) {
    const open = !this.folded.has(key);
    return h_flex()
      .id(`sec-${key}`)
      .h(30).px(18).gap(7).items_center().flex_none().cursor_pointer()
      .bg("#ffffff06") // white ~2.5%: a faint band over the panel
      .text_color(count ? t.foreground : t.muted)
      .hover((s) => s.text_color(t.foreground))
      .on_click((_e, cx) => {
        this.autoFolded.delete(key);
        open ? this.folded.add(key) : this.folded.delete(key);
        cx.notify();
      })
      .child(svg(`mods/github-prs/chevron-${open ? "down" : "right"}.svg`).size(12).flex_none())
      .child(div().text_size(13).font_medium().child(label || "Untitled"))
      .child(div().text_size(12).text_color(t.muted).child(count === null ? "" : String(count)));
  }

  listPage(t) {
    const sections = readPrefs().sections;
    const results = this.results ?? {};
    const open = new Set();
    const body = [];
    for (const s of sections) {
      const r = results[s.id];
      for (const pr of r?.prs ?? []) if (!pr.merged && !pr.closed) open.add(prKey(pr));
      body.push(this.header(t, s.id, s.name, r && (r.prs.length || !r.error) ? r.prs.length : null));
      if (r?.error) body.push(div().px(18).py(6).text_size(11.5).text_color(t.blocked).child(r.error));
      if (this.folded.has(s.id)) continue;
      for (const pr of r?.prs ?? []) body.push(this.row(t, s.id, pr));
    }
    const pill = (text) => div().h(20).px(7).rounded(2).border(1).border_color(t.border).flex().items_center().text_size(10.5).text_color(t.muted).child(text);
    return v_flex().size_full().min_h(0)
      .child(h_flex().h(42).flex_none().pl(14).pr(8).gap(8).items_center().border_b(1).border_color(t.border)
        .child(div().font_semibold().text_color(t.foreground).child("Pull requests"))
        .when(this.results !== null, (el) => el.child(pill(`${open.size} open`)))
        .child(div().flex_1())
        .child(iconButton(t, "pr-help", "help", (_e, cx) => this.openHelp(cx), { box: 24, size: 13, tip: "Query syntax" }))
        .child(iconButton(t, "pr-settings", "settings", (_e, cx) => this.openSettings(cx), { box: 24, size: 13, tip: "Settings" }))
        .child(iconButton(t, "pr-refresh", "refresh", (_e, cx) => this.refresh(cx), { box: 24, size: 13, tip: "Refresh", spin: this.busy ? SPIN_MS : 0 })))
      .when(Boolean(this.error), (el) => el.child(div().px(14).py(6).text_size(11.5).text_color(t.blocked).border_b(1).border_color(t.border).child(this.error)))
      .when(this.loading && this.results === null, (el) => el.child(div().px(14).py(10).text_size(12).text_color(t.dim).child("Loading…")))
      .when(this.results !== null, (el) => el.child(v_flex().id("pr-list").flex_1().min_h(0).overflow_y_scrollbar().children(body)));
  }

  render() {
    const t = theme();
    let page;
    if (this.page === "help") page = helpPage(this, t);
    else if (this.page === "settings" && this.draft) page = settingsPage(this, t);
    else page = this.listPage(t);
    return v_flex().id("pr-root").size_full().min_h(0).bg(t.chrome).overflow_hidden().text_size(13).child(page);
  }
}

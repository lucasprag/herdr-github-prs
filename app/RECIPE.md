# GitHub PRs panel

A side panel that lists GitHub pull requests next to your terminals, in sections. Each section is a name and a GitHub search, set in a Settings page where sections can be renamed, edited, reordered, added, deleted or reset to the defaults. Each PR is one two-line row: state icon, title, CI check and author avatar, then repo, number, age and a status word. Clicking a row opens the PR in the browser. Everything goes through the `gh` CLI, which keeps the login.

![GitHub PRs panel settings](preview.png)

## What you see

The panel fills a block, normally a side panel stack, on the theme's `chrome` background at text size 13.

- **Header, 42px, 1px `border` line below.** "Pull requests" (semibold, `foreground`) and a pill (20px tall, 1px `border`, radius 2, text 10.5 in `muted`) with "N open": the open PRs across all sections, each counted once. On the right three 24px icon buttons in `dim` with a `hover` background: help (circled `?`), settings (gear) and refresh (two arrows, turning once every 900ms while loading).
- **Error line**, when loading failed as a whole (no `gh`, not logged in): the message at 11.5 in `blocked`, 1px `border` below.
- **The list** scrolls. "Loading…" at 12 in `dim` before the first answer.
  - Section header, 30px, 18px side padding, fill `#ffffff06`: a 12px chevron (down open, right folded), the name at 13 medium, the count at 12 in `muted`. The text is `foreground` when the section has PRs, `muted` when empty, `foreground` on hover. A failed section shows no count and its error at 11.5 in `blocked` under the header, folded or not.
  - PR row, 8px outer margin, 10px/6px padding, radius 3, `hover` background. First line: the state icon at 14px (Octicons: draft, open, queued, merged, closed, in GitHub's Primer colors for dark or light themes, picked by the brightness of `theme().chrome`), the title at 12.8 in `foreground` (truncates), the CI mark (a 13px check in `done` when passing, an `x` in `blocked` when failing, a 7px dot pulsing between 35% and 100% opacity every 1.2s when pending, nothing for merged PRs), and the author's 18px round avatar (an initial on `raised` when there's no picture). Second line, indented 21px, at 11.5: "repo · #123 · 3h" in `dim` (merge time for merged PRs, last update otherwise), and the status word on the right: "Queued #2" / "Merging" / "Can't merge" for the merge queue, then Merged, Closed, Draft, Conflicts, Changes requested, Approved, or Review required, in `done`, `blocked`, `dim` or `muted`.
- **Settings page**: a 42px header with a back chevron, "Settings" and a `?` that opens the help. "Sections" with a one-line explanation; one bordered card per section with a name input, up/down/delete buttons (no up on the first, no down on the last, no delete when only one is left) and a query input in JetBrains Mono, with the parse error under it in `blocked`. Below: "Add a section" (with a plus) and "Restore defaults". A footer with Cancel and Save; Save is solid, and with an invalid query it isn't and the footer says "Fix the query errors to save."
- **Help page**: a 42px header with back and "Query syntax"; four notes in `muted`, then the token table: each token in JetBrains Mono 11.5 over its meaning at 12 in `muted`, 1px `border` between them.

## How it behaves

- **Queries:** a query is split on spaces outside double quotes. `stage:` and `requested:` tokens (optionally with a leading `-`) are the panel's filters; every other token is sent to GitHub as written. `@today` becomes local midnight with the machine's offset (`2026-11-13T00:00:00-05:00`) and `@today-<n>d` the local date n days earlier (`2026-10-14`), filled in at each load. Errors: an unknown `stage:` or `requested:` value, a filter with no value, or a query with no GitHub part.
- **Stages:** a PR has one stage, the first of these that holds: merged, closed, queued (`isInMergeQueue`), draft, conflicts (`mergeable` CONFLICTING), changes (`reviewDecision` CHANGES_REQUESTED), failing (last commit's `statusCheckRollup` FAILURE or ERROR), approved (`reviewDecision` APPROVED), waiting.
- **`requested:`** `@me` holds when a review request names the viewer; `team` when one names a team the viewer belongs to and the viewer's latest review isn't APPROVED.
- **Loading:** on start, on refresh and every 2 minutes. The viewer's login and team slugs load once. Every distinct GitHub search runs once, in parallel; each section filters its search's answer with its panel filters and sorts it by when the PR last moved, newest first. A failed search keeps the PRs the same query found last time and shows the error.
- **Folding:** on the first load, empty sections fold; a section folded that way opens when PRs arrive. Once the person folds or opens a header by hand, it stays as they left it.
- **Settings:** edits stay in the form until Save; Cancel or back drops them. Save writes the sections and reloads. A 1.5-second timer compares the saved sections with what was loaded, so another copy's change reloads this one.
- **Commands** (`keys.json` or `herdr-app do`): `github-prs.refresh`, `.settings`, `.help`, `.back`, `.add-section:<name>=<query>` (adds the section at the end, or changes the query of the one with that name).

## Built from

- **One mod, `github-prs`**, `mod.json` `{ "place": "none", "title": "Pull requests" }`. One `View` (`main.js`) with three pages: the list (in `main.js`), settings and help (`pages.js`). `ui.js` has the icon buttons, buttons and inputs; `prefs.js` the settings.
- **`query.js`**, pure (no Herdr imports, tested with `node --test` from `tests/query.test.mjs`): `parseQuery(text)` returns `{ error, github, test(pr, { me, teams }) }`; `expandDates(text, now)`; `stageOf(pr)`, `requestedOf(pr, me, teams)`, `ciState(pr)`, `movedAt(pr)`; `DEFAULT_SECTIONS`; `SYNTAX` is the help table.
- **Data:** `exec("gh", ["api", "graphql", "-f", "q=<search>", "-f", "query=<document>"])`, one `search(query: $q, type: ISSUE, first: 100)` per distinct search, asking each `PullRequest` for number, title, url, isDraft, updatedAt, createdAt, reviewDecision, mergeable, merged, mergedAt, closed, isInMergeQueue, `mergeQueueEntry { position state }`, `repository { nameWithOwner name }`, `author { login avatarUrl }`, the last commit's `statusCheckRollup { state }`, `reviewRequests(first: 20)` (User login or Team slug) and `latestReviews(first: 20) { state author { login } }`. `gh api user --jq .login` and `gh api user/teams --jq '.[].slug'` once.
- **Avatars:** `curl` of `avatarUrl` with `s=64` into `<appHome>/data/github-prs/avatars/<login>.png`, shown with `image("data/github-prs/avatars/<login>.png")`.
- **Settings** in shared state `github-prs.prefs`: `{ sections: [{ id, name, query }] }`; empty or missing means the defaults.
- **`herdr` functions:** `exec`, `appHome`, `theme`, `shared`, `setShared`, `nextCommand`. `fs/promises` `mkdir` and `exists` for the avatar folder.
- **`gpui-base`:** `v_flex`, `h_flex`, `InputState`/`Input`.
- **Icons:** its own SVGs in the mod folder: Octicons for the five PR states (`gh-draft`, `gh-open`, `gh-queued`, `gh-merged`, `gh-closed`), `pr.svg` for a layout button, chevrons (down, right, left, up), check, x, refresh, help, settings, plus, trash.

## Watch out

- **`mod.json` first.** A folder that lands in `mods/` without `"place": "none"` gets docked into the shown layout. `scripts/install-mod.sh` copies `mod.json` before anything else.
- **Keep caches out of the mod folder.** The install script syncs with `--delete`, so anything written inside `mods/github-prs/` disappears on the next install. Avatars live under `data/`.
- **GitHub search doesn't fail on a bad query;** it answers with no results.
- **Herdr's input is one line.** Long queries scroll; the defaults put the panel filters first so the part that tells sections apart is visible.
- **No panel until a layout has a block for it:** `{ "id": "prs", "type": "block", "content": { "mod": "github-prs" } }` in a side panel stack, and a button running `layout.select { stack, child: "prs" }` and `layout.show`. Shipped layouts and mods are read-only: clone first.

## Done when

- `herdr-app check` passes on `mods/github-prs`, and `node --test` passes in the repo.
- With `gh` logged in, the panel shows the seven default sections with counts, your open PRs under the section for their stage, avatars and CI marks included, and the header pill counts each open PR once.
- A PR that asks for your review directly, or of one of your teams you haven't approved for, shows under "Needs your review"; once you approve for the team, it leaves on the next refresh.
- Clicking a PR opens it in the browser; clicking a section header folds and opens it.
- Settings → Add a section named "Mine" with `is:pr is:open author:@me -stage:draft`, move it to the top and Save: it shows first, with its own count. A query like `is:pr stage:someday` shows "stage:someday isn't one of …" and blocks Save.
- Restore defaults brings back the seven sections; Cancel leaves the saved ones as they were.
- `herdr-app do 'github-prs.add-section:Bad=is:pr stage:nope'` adds a section whose error shows under its header.

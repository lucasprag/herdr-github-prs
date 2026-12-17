# GitHub PRs panel

**The pull requests that need you, in a [Herdr](https://herdr.dev) side panel, next to your terminals.**

The panel lists PRs in sections. Each section is a name and a GitHub search,
so you decide what goes where: PRs waiting on your review, your own PRs by
where they stand, a teammate's open PRs, one repo's PRs with a label. Each PR
shows its state icon, title, CI check, author, repo, number, how long since it
last moved, and a status word (Approved, Conflicts, Changes requested, Queued
#2…). Click one to open it in the browser.

<table>
  <tr>
    <td valign="top"><img src="screenshots/list.png" width="250" alt="The panel with five open PRs: two under Needs your review, one each under Ready to merge, In merge queue and Your drafts, and three under Merged today"></td>
    <td valign="top"><img src="app/preview.png" width="250" alt="Settings: seven sections, each a name and a GitHub search, with buttons to reorder, delete, add a section and restore the defaults"></td>
    <td valign="top"><img src="screenshots/help.png" width="250" alt="The query syntax page: GitHub's search syntax plus the panel's dates and filters"></td>
  </tr>
</table>

## Requirements

- The Herdr app.
- The [GitHub CLI](https://cli.github.com) (`gh`), logged in. The panel reads
  GitHub through `gh api graphql` and never stores a token of its own.

  ```sh
  brew install gh
  gh auth login
  ```

  The token needs `read:org` for the team-review filter (`gh auth login` asks
  for it by default).

## Install

1. Clone this repo and copy the mod into Herdr:

   ```sh
   git clone https://github.com/lucasprag/herdr-github-prs ~/Projects/herdr-github-prs
   ~/Projects/herdr-github-prs/scripts/install-mod.sh
   ```

   The script copies `app/mods/github-prs` to
   `~/.config/herdr-app/mods/github-prs` (or `$HERDR_APP_HOME/mods/...`) and
   runs `herdr-app check` on it. Run it again after every pull.

2. Put the panel in your layout. Its `mod.json` has `"place": "none"`, so Herdr
   doesn't add it anywhere on its own. Add a block to a side panel stack, for
   example the `panel-body` stack of a layout cloned from `main`:

   ```json
   { "id": "prs", "type": "block", "content": { "mod": "github-prs" } }
   ```

   Then add a button that shows it, for example in a clone of the `tabs` mod,
   using the panel's own icon:

   ```js
   run("layout.select", { stack: "panel-body", child: "prs" });
   run("layout.show", { id: "panel" });
   // icon: svg("mods/github-prs/pr.svg")
   ```

   Shipped layouts and mods are read-only, so clone them first
   (`layout.clone`, `mod.clone`).

## Sections and queries

Sections live in **Settings** (the gear), where you can rename them, edit
their queries, reorder them, delete them, add new ones, or restore the
defaults. Out of the box there are seven:

| Section | Query |
|---|---|
| Needs your review | `requested:@me,team review-requested:@me -author:@me is:pr is:open archived:false updated:>=@today-30d` |
| Needs action | `stage:conflicts,changes,failing author:@me is:pr is:open archived:false updated:>=@today-30d` |
| Ready to merge | `stage:approved author:@me …` (same as above) |
| In merge queue | `stage:queued author:@me …` |
| Waiting for review | `stage:waiting author:@me …` |
| Your drafts | `stage:draft author:@me …` |
| Merged today | `merged:>=@today author:@me is:pr is:merged archived:false` |

A query goes to GitHub as written, so [GitHub's search
syntax](https://docs.github.com/en/search-github/searching-on-github/searching-issues-and-pull-requests)
works as is: `is:pr`, `author:`, `review-requested:`, `repo:`, `org:`,
`label:`, `draft:`, `review:`, `status:`, `sort:` and the rest. The panel adds
two dates and two filters of its own:

| Token | Meaning |
|---|---|
| `@today` | local midnight today, with your machine's offset, so `merged:>=@today` follows your day, not UTC's |
| `@today-30d` | the date that many days before today |
| `stage:conflicts,changes,failing` | the PR's stage, one of: merged, closed, queued, draft, conflicts, changes, failing, approved, waiting. A PR has the first that holds, in that order |
| `requested:@me,team` | your review is requested of you, or of one of your teams and you haven't approved yet |

- `stage:` and `requested:` are filtered in the panel, after GitHub answers,
  because GitHub's search can't ask about merge queues, conflicts, or whether
  you already approved for your team.
- They take commas for any of, and a leading `-` negates them: `-stage:draft`.
- GitHub returns at most 100 PRs per search. Add `sort:updated-desc` if a
  search could find more and you want the newest.
- Sections with the same GitHub search share one request.
- GitHub answers a mistyped search with no results, not an error, so a section
  that stays empty may have a typo.

The help button (`?`) in the panel shows the same table.

## The list

- Sections show in your order; click a header to fold or open it. A section
  that starts empty starts folded and opens when PRs arrive.
- Within a section, the PR that moved last comes first: merged PRs by when
  they merged, the rest by their last update.
- The header counts the open PRs across all sections, each PR once.
- If a section's search fails, it keeps the PRs it last showed and the error
  appears under its header.

The panel refreshes when it opens, when you click refresh, and every two
minutes.

Sections are kept in Herdr's shared state under `github-prs.prefs`, so they
survive layout changes. Avatars are cached in
`~/.config/herdr-app/data/github-prs/avatars`.

## Keys

`keys.json` can send these to the panel: `github-prs.refresh`,
`github-prs.settings`, `github-prs.help`, `github-prs.back`, and
`github-prs.add-section:<name>=<query>`, which adds a section at the end (or
changes the query of the section with that name), e.g.
`herdr-app do 'github-prs.add-section:Platform=is:pr is:open repo:acme/platform'`.
Commands reach the panel only while it's in the shown layout.

## Development

Edit `app/mods/github-prs/`, then run `scripts/install-mod.sh`; Herdr reloads
the copy right away. The query parser (`query.js`) has no Herdr imports, so its
tests run with plain Node:

```sh
node --test
```

`app/RECIPE.md` describes the panel for anyone rebuilding it from scratch.

## Credits

The PR state icons (`gh-*.svg`) are [Octicons](https://github.com/primer/octicons)
19.15.0, MIT licensed by GitHub. This project isn't affiliated with or
endorsed by GitHub.

## License

[MIT](LICENSE)

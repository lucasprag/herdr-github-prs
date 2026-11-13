// Settings (sections) and help (the query syntax).

import { div } from "gpui-kit";
import { v_flex, h_flex, InputState } from "gpui-base";
import { SYNTAX, parseQuery } from "./query.js";
import { DEFAULT_SECTIONS } from "./prefs.js";
import { iconButton, button, input } from "./ui.js";

function pageHeader(view, t, id, title, back, extra) {
  return h_flex().h(42).flex_none().pl(6).pr(8).gap(6).items_center().border_b(1).border_color(t.border)
    .child(iconButton(t, `pr-back-${id}`, "chevron-left", back, { tip: "Back" }))
    .child(div().flex_1().min_w(0).truncate().font_semibold().text_color(t.foreground).child(title))
    .when(Boolean(extra), (el) => el.child(extra));
}

// ---- settings ---------------------------------------------------------------

let nextId = 0;

/** A section being edited: its inputs. Call from init or a handler, never render. */
export function newDraftSection(s) {
  const id = s.id ?? `s${Date.now().toString(36)}${(nextId++).toString(36)}`;
  const name = InputState.new({ placeholder: "Name", value: s.name ?? "" });
  const query = InputState.new({ placeholder: "is:pr is:open author:@me", value: s.query ?? "" });
  name.on("change", (_e, cx) => cx.notify());
  query.on("change", (_e, cx) => cx.notify());
  return { id, name, query };
}

function draftSection(view, t, d, index, count) {
  const move = (delta) => (_e, cx) => {
    const list = view.draft;
    const [item] = list.splice(index, 1);
    list.splice(index + delta, 0, item);
    cx.notify();
  };
  const error = parseQuery(d.query.value()).error;
  return v_flex().id(`pr-draft-${d.id}`).p(10).gap(6).rounded(3).border_1().border_color(t.border)
    .child(h_flex().gap(4).items_center()
      .child(div().flex_1().min_w(0).child(input(t, `pr-name-${d.id}`, d.name)))
      .child(index > 0 ? iconButton(t, `pr-up-${d.id}`, "chevron-up", move(-1), { tip: "Move up" }) : div().size(26))
      .child(index < count - 1 ? iconButton(t, `pr-down-${d.id}`, "chevron-down", move(1), { tip: "Move down" }) : div().size(26))
      .child(count > 1
        ? iconButton(t, `pr-delete-${d.id}`, "trash", (_e, cx) => { view.draft.splice(index, 1); cx.notify(); }, { tip: "Delete section" })
        : div().size(26)))
    .child(input(t, `pr-query-${d.id}`, d.query, true))
    .when(Boolean(error), (el) => el.child(div().text_size(11.5).text_color(t.blocked).child(error)));
}

export function settingsPage(view, t) {
  const sections = view.draft;
  const invalid = sections.some((d) => parseQuery(d.query.value()).error);
  const back = (_e, cx) => view.back(cx);
  const help = iconButton(t, "pr-help-from-settings", "help", (_e, cx) => view.openHelp(cx), { tip: "Query syntax" });
  return v_flex().size_full().min_h(0)
    .child(pageHeader(view, t, "settings", "Settings", back, help))
    .child(v_flex().id("pr-settings").flex_1().min_h(0).overflow_y_scrollbar().px(14).py(12).gap(8)
      .child(div().text_size(12).font_semibold().text_color(t.foreground).child("Sections"))
      .child(div().text_size(11.5).text_color(t.dim).child("Each section is a name and a GitHub search. The help (?) lists what the panel adds to GitHub's syntax."))
      .children(sections.map((d, i) => draftSection(view, t, d, i, sections.length)))
      .child(h_flex().gap(8)
        .child(button(t, "pr-add-draft", "Add a section", (_e, cx) => {
          const s = newDraftSection({ name: "New section", query: "is:pr is:open " });
          view.draft.push(s);
          s.name.focus();
          cx.notify();
        }, { icon: "plus" }))
        .child(button(t, "pr-restore-defaults", "Restore defaults", (_e, cx) => {
          view.draft = DEFAULT_SECTIONS.map((s) => newDraftSection(s));
          cx.notify();
        }))))
    .child(h_flex().flex_none().px(14).py(10).gap(8).justify_end().items_center().border_t(1).border_color(t.border)
      .when(invalid, (el) => el.child(div().flex_1().text_size(11.5).text_color(t.blocked).child("Fix the query errors to save.")))
      .child(button(t, "pr-cancel", "Cancel", back))
      .child(button(t, "pr-save", "Save", (_e, cx) => { if (!invalid) view.saveSettings(cx); }, { solid: !invalid })));
}

// ---- help -------------------------------------------------------------------

export function helpPage(view, t) {
  const notes = [
    "A section shows the PRs its GitHub search finds, latest activity first.",
    "GitHub's search syntax works as is: is:pr, author:, review-requested:, repo:, label:, draft:, review:, status: and the rest.",
    "The panel fills in two dates and adds two filters of its own, for what GitHub's search can't ask.",
    "Panel filters take commas for any of, and a leading - negates them: -stage:draft.",
  ];
  return v_flex().size_full().min_h(0)
    .child(pageHeader(view, t, "help", "Query syntax", (_e, cx) => view.closeHelp(cx)))
    .child(v_flex().id("pr-help").flex_1().min_h(0).overflow_y_scrollbar().px(14).py(12).gap(12)
      .child(v_flex().gap(3).text_size(12).text_color(t.muted).children(notes.map((n) => div().child(n))))
      .child(v_flex().border_t(1).border_color(t.border)
        .children(SYNTAX.map(([token, meaning], i) => v_flex().id(`pr-syntax-${i}`).py(6).gap(2)
          .border_b(1).border_color(t.border)
          .child(div().font_family("JetBrains Mono").text_size(11.5).text_color(t.foreground).child(token))
          .child(div().text_size(12).text_color(t.muted).child(meaning))))));
}

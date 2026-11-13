// Small pieces the settings and help pages draw: icons, buttons, inputs.

import { div, svg } from "gpui-kit";
import { h_flex, Input } from "gpui-base";

export const icon = (name) => svg(`mods/github-prs/${name}.svg`);

/** A square icon button, dim until hovered. `spin` turns the glyph (refresh). */
export function iconButton(t, id, name, onClick, opts = {}) {
  const glyph = icon(name).size(opts.size ?? 14);
  return div().id(id).size(opts.box ?? 26).flex_none().flex().items_center().justify_center()
    .rounded(2).text_color(t.dim).cursor_pointer()
    .hover((s) => s.bg(t.hover).text_color(t.foreground))
    .when(Boolean(opts.tip), (el) => el.tooltip(opts.tip))
    .on_click(onClick)
    .child(opts.spin ? glyph.spin(opts.spin) : glyph);
}

/** A bordered text button with an optional icon. */
export function button(t, id, label, onClick, opts = {}) {
  return h_flex().id(id).h(28).px(10).gap(6).flex_none().items_center().cursor_pointer()
    .rounded(2).border_1().border_color(opts.solid ? t.solid : t.border)
    .bg(opts.solid ? t.solid : t.chrome)
    .text_size(12).text_color(opts.solid ? t.solid_foreground : t.foreground)
    .hover((s) => (opts.solid ? s.opacity(0.88) : s.bg(t.hover)))
    .on_click(onClick)
    .when(Boolean(opts.icon), (el) => el.child(icon(opts.icon).size(13).flex_none()))
    .child(label);
}

export function input(t, id, state, mono) {
  return h_flex().id(id).h(30).px(8).items_center().rounded(2).border_1().border_color(t.input).bg(t.background)
    .on_click(() => state.focus())
    .child(Input.new(state).flex_1().h_full().text_size(12.5).text_color(t.foreground)
      .when(Boolean(mono), (el) => el.font_family("JetBrains Mono")));
}

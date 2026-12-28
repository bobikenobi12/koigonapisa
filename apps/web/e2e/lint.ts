// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Page } from "@playwright/test";

/** What is wrong with how the open page is made, one line each (docs/DESIGN.md). Runs in the browser. */
export function lint(page: Page, opts: { phone: boolean }): Promise<string[]> {
  return page.evaluate(({ phone }) => {
    const out: string[] = [];
    const seen = (e: Element) => {
      const r = e.getBoundingClientRect();
      return r.width > 1 && r.height > 1 && e.checkVisibility({ opacityProperty: true, visibilityProperty: true });
    };
    const name = (e: Element) => `${e.tagName.toLowerCase()}${typeof e.className === "string" && e.className ? `.${e.className.trim().split(/\s+/).slice(0, 2).join(".")}` : ""} „${(e.getAttribute("aria-label") ?? e.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 40)}“`;
    const add = (rule: string, found: string[]) => {
      if (found.length) out.push(`${rule} (${found.length}): ${[...new Set(found)].slice(0, 8).join("; ")}`);
    };

    const h1 = Array.from(document.querySelectorAll("h1")).filter((e) => e.checkVisibility());
    if (h1.length !== 1) out.push(`one h1: there are ${h1.length}`);
    if (document.documentElement.lang !== "bg") out.push(`lang: „${document.documentElement.lang}“`);

    // a class nobody draws: a typo, or a leftover
    const css: string[] = [];
    const read = (rules: CSSRuleList) => {
      for (const r of Array.from(rules)) {
        if (r instanceof CSSStyleRule) css.push(r.selectorText);
        if ("cssRules" in r) read((r as CSSGroupingRule).cssRules);
      }
    };
    for (const s of Array.from(document.styleSheets)) {
      try {
        read(s.cssRules);
      } catch {
        // another site's stylesheet
      }
    }
    const drawn = css.join("\n");
    const classes = new Map<string, Element>();
    for (const e of Array.from(document.querySelectorAll("[class]"))) for (const c of Array.from(e.classList)) if (!classes.has(c)) classes.set(c, e);
    add("class without a rule", [...classes].filter(([c]) => !/^(group|peer)(\/|$)|^ah-mark/.test(c) && !drawn.includes(`.${CSS.escape(c)}`)).map(([c, e]) => `${c} on ${e.tagName.toLowerCase()}`));

    // nothing smaller than 13 px, but what a drawing writes
    const small: string[] = [];
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const e = n.parentElement;
      if (!e || !n.textContent?.trim() || e.closest("svg, script, style, sup, sub, .ah-mark") || !seen(e)) continue;
      const size = Number.parseFloat(getComputedStyle(e).fontSize);
      if (size < 13) small.push(`${size}px ${name(e)}`);
    }
    add("small text", small);

    const press = Array.from(document.querySelectorAll<HTMLElement>("a[href], button, summary, select, input:not([type=hidden]), textarea, [role=option]")).filter((e) => seen(e) && !e.closest("[aria-hidden=true], [inert]"));
    add("words cut in a button", press.filter((e) => e.matches("button, a, summary") && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== "inline" && getComputedStyle(e).textOverflow !== "ellipsis").map(name));

    // an example cut in half in an empty field (textareas wrap it)
    const pen = document.createElement("canvas").getContext("2d")!;
    const cut: string[] = [];
    for (const e of Array.from(document.querySelectorAll<HTMLInputElement>("input[placeholder]"))) {
      if (!seen(e) || e.value) continue;
      const cs = getComputedStyle(e);
      pen.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      // not clientWidth, which for a text field leaves the padding out
      const room = e.offsetWidth - [cs.paddingLeft, cs.paddingRight, cs.borderLeftWidth, cs.borderRightWidth].reduce((sum, v) => sum + Number.parseFloat(v), 0);
      const needs = pen.measureText(e.placeholder).width;
      if (needs > room + 1) cut.push(`„${e.placeholder}“ ${Math.round(needs)} in ${Math.round(room)}`);
    }
    add("placeholder cut", cut);

    // „чл. | 5“, „бр. | 20“, „L-| 0123“ in what the site itself writes: lib/ui/cite-words.ts `joined`, components/ui/whole.tsx
    const parted: string[] = [];
    const PAIR = /(?<!\p{L})(?:(?:чл|ал|бр|изр)\. (?=\d)|§ (?=\d)|(?:KN|L|U)-(?=[0-9A-Za-z]{4}))/gu;
    const chrome = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = chrome.nextNode(); n; n = chrome.nextNode()) {
      const text = n.textContent ?? "";
      const e = n.parentElement?.closest("h1, h2, h3, a, button, label, summary, dt, dd, th, [role=status], .k-stamp, dialog p");
      if (!e || text.search(PAIR) < 0 || e.closest(".k-law, .k-prov__text, .k-cite, pre, svg") || !seen(e)) continue;
      for (const m of text.matchAll(PAIR)) {
        const at = (i: number) => {
          const r = document.createRange();
          r.setStart(n!, i);
          r.setEnd(n!, i + 1);
          return r.getBoundingClientRect();
        };
        const a = at(m.index);
        const b = at(m.index + m[0].length);
        if (a.height && b.top >= a.bottom - 2) parted.push(`„${text.slice(m.index, m.index + m[0].length + 8)}“ in ${name(e)}`);
      }
    }
    add("parted at the end of a line", parted);

    if (phone) {
      const little: string[] = [];
      for (const e of press) {
        // words that can be pressed are as high as their line; axe asks for 24 px around them
        if (e.matches(".k-term, .k-sort, a:not(.k-btn, .k-icon-btn, .k-chip, .k-page, .k-brand, .k-cite-chip, .k-chip > a, .k-foot li a, .k-tabs > a, .k-seg > a, .k-menu a)")) continue;
        // a control is pressed by its label or by the box drawn around it
        const box = e.closest("label, .k-field") ?? e;
        const r = box.getBoundingClientRect();
        const broad = r.width >= (box.textContent?.trim() ? 24 : 43.5);
        if (r.height >= 43.5 && broad) continue;
        box.scrollIntoView({ block: "center" });
        const at = box.getBoundingClientRect();
        const hit = (dy: number) => {
          const t = document.elementFromPoint(at.left + at.width / 2, at.top + at.height / 2 + dy);
          return Boolean(t && box.contains(t));
        };
        const tall = r.height >= 43.5 || (hit(-21) && hit(21));
        if (!tall || !broad) little.push(`${Math.round(r.width)}×${Math.round(r.height)} ${name(box)}`);
      }
      add("small to press", little);
      window.scrollTo(0, 0);
    }
    return out;
  }, opts);
}

/** Where the page is wider than its window: the window's width and what sticks out. */
export async function tooWide(page: Page, width: number): Promise<string[]> {
  // a frame, for the breakpoints to follow the new width
  await page.waitForTimeout(100);
  return page.evaluate((vw) => {
    const wide = document.scrollingElement!.scrollWidth;
    // a button that hangs over the page's margin does not make the page wider
    const docked = (e: Element | null): boolean => Boolean(e) && (getComputedStyle(e!).position === "fixed" || docked(e!.parentElement));
    const out = Array.from(document.querySelectorAll("main .wrap .k-btn:not(.k-btn--quiet), main .wrap .k-field")).flatMap((e) => {
      const wrap = e.closest(".wrap")!;
      const edge = wrap.getBoundingClientRect().right - Number.parseFloat(getComputedStyle(wrap).paddingRight);
      const r = e.getBoundingClientRect();
      // a bar docked to the window has the window's margin, not the page's
      return r.width && r.right > edge + 1 && !docked(e) && !e.closest("dialog, .k-ms__panel, .k-lawt, .k-table-scroll, .k-insp, [popover]") ? [`past the margin at ${vw}: „${(e.textContent ?? "").trim().slice(0, 40)}“ → ${Math.round(r.right)} of ${Math.round(edge)}`] : [];
    });
    if (wide <= vw) return out.slice(0, 4);
    const clipped = (e: Element) => {
      for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) if (getComputedStyle(a).overflowX !== "visible") return true;
      return false;
    };
    const sticks = Array.from(document.querySelectorAll("body *"))
      .filter((e) => e.getBoundingClientRect().right > vw + 1 && !clipped(e))
      .slice(0, 4)
      .map((e) => `${e.tagName.toLowerCase()}.${String(e.className).slice(0, 40)} „${(e.textContent ?? "").trim().slice(0, 40)}“ → ${Math.round(e.getBoundingClientRect().right)}`);
    return [`${wide} px wide in ${vw}: ${sticks.join("; ")}`];
  }, width);
}

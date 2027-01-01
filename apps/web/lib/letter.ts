// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/** A letter the site sends: plain text, and the same words in the site's look. */
export interface Letter {
  subject: string;
  text: string;
  html: string;
}

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The light theme of app/globals.css; a letter cannot read its variables. */
const PAPER = "#fafaf8", INK = "#14171c", INK_2 = "#474d56", RULE = "#d3d6cf", RED = "#c0141b";

/**
 * The dark theme, for the mail programs that ask (Apple Mail, iOS, Outlook on a Mac). Gmail and Outlook.com
 * drop this and turn the light colours round by themselves; the button's border keeps its edge there.
 */
const DARK = "@media (prefers-color-scheme:dark){.l-bg{background:#121417!important}.l-ink{color:#edede7!important}.l-soft{color:#bfc3c0!important}.l-red{color:#ff7a6e!important}.l-line{border-color:#edede7!important}.l-rule{border-color:#3a3f45!important}.l-btn{background:#edede7!important;border-color:#edede7!important;color:#121417!important}}";

/** Paragraphs, one button (or a code to type), a small line at the end. */
export function letter(subject: string, paragraphs: (string | undefined)[], action: { label: string; url: string } | { code: string }, footer?: string): Letter {
  const body = paragraphs.filter((p): p is string => Boolean(p));
  const p = (s: string, style = "", cls = "") => `<p${cls ? ` class="${cls}"` : ""} style="margin:0 0 16px;${style}">${escape(s).replace(/\n/g, "<br>")}</p>`;
  return {
    subject,
    text: [...body, "code" in action ? action.code : `${action.label}:\n${action.url}`, ...(footer ? [`-- \n${footer}`] : [])].join("\n\n"),
    // the site's own look in what every mail program draws: colours inline, no pictures, no web fonts
    html: [
      `<!doctype html><html lang="bg"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>${escape(subject)}</title><style>:root{color-scheme:light dark}${DARK}</style></head>`,
      `<body class="l-bg" style="margin:0;padding:0;background:${PAPER}">`,
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="l-bg" style="background:${PAPER}"><tr><td align="center" style="padding:28px 16px">`,
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="l-ink" style="max-width:560px;text-align:left;font:16px/1.55 'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:${INK}"><tr><td>`,
      `<p class="l-ink l-line" style="margin:0 0 24px;padding:0 0 12px;border-bottom:1px solid ${INK};font:700 22px/1.2 Georgia,'Times New Roman',serif">Кой го написа<span class="l-red" style="color:${RED}">?</span></p>`,
      ...body.map((s) => p(s)),
      "code" in action
        ? `<p class="l-ink" style="margin:24px 0;font:700 30px/1.2 Consolas,Menlo,monospace;letter-spacing:5px;color:${INK}">${escape(action.code)}</p>`
        : `<p style="margin:24px 0"><a href="${escape(action.url)}" class="l-btn" style="display:inline-block;padding:11px 19px;border:1px solid ${INK_2};border-radius:3px;background:${INK};color:#ffffff;font-weight:600;text-decoration:none">${escape(action.label)}</a></p>`,
      footer ? p(footer, `padding:16px 0 0;border-top:1px solid ${RULE};font-size:14px;color:${INK_2}`, "l-soft l-rule") : "",
      "</td></tr></table></td></tr></table></body></html>",
    ].join("\n"),
  };
}

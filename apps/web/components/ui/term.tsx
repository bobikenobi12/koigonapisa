// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { useTranslations } from "next-intl";
import { Fragment, type ReactNode } from "react";
import { Link } from "@/i18n/navigation";
import { findTerms, getTerm, plainName } from "@/lib/glossary";
import { Popover } from "./popover";

/**
 * A word of the dictionary with its plain explanation on a tap (lib/glossary). SERVER ONLY: the
 * dictionary must not travel to the browser. Only in the site's own words, never inside the text of
 * a law: there the same word may mean something else.
 */
export function GlossaryTerm({ id, children }: { id: string; children?: ReactNode }) {
  const t = useTranslations("ui.term");
  const term = getTerm(id);
  if (!term) return <>{children}</>;
  const name = plainName(term);
  // a basis nobody could check against an open source is not cited (lib/glossary: `checked`)
  const basis = (term.basis ?? []).filter((b) => b.checked !== false);
  return (
    <Popover trigger={children ?? name} title={name.charAt(0).toLocaleUpperCase("bg") + name.slice(1)}>
      <span className="block">{term.short}</span>
      {term.legal || basis.length ? (
        <span className="k-pop__more">
          {term.legal ? <span className="block">{term.legal}</span> : null}
          {basis.length ? <span className="block">{t("basis", { basis: basis.map((b) => b.cite).join("; ") })}</span> : null}
        </span>
      ) : null}
      <Link href={`/rechnik#${term.id}`} prefetch={false} className="k-link k-link--action mt-2 inline-block">{t("more")}</Link>
    </Popover>
  );
}

/** A piece of the site's own text with its first difficult words explained. Pass one `seen` for the whole page. */
export function Explained({ text, seen }: { text: string; seen?: Set<string> }) {
  const parts: ReactNode[] = [];
  let at = 0;
  for (const m of findTerms(text, seen)) {
    parts.push(text.slice(at, m.start), <GlossaryTerm key={m.start} id={m.id}>{text.slice(m.start, m.end)}</GlossaryTerm>);
    at = m.end;
  }
  parts.push(text.slice(at));
  return <>{parts.map((p, i) => <Fragment key={i}>{p}</Fragment>)}</>;
}

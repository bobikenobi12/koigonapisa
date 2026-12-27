// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { useTranslations } from "next-intl";
import { FileLink } from "@/components/reading/file-link";
import { Section } from "@/components/ui/layout";
import { TextLink } from "@/components/ui/link";
import { getTerm, glossary, plainName, type Term } from "@/lib/glossary";
import { searchKey } from "@/lib/glossary/search";
import { num } from "@/lib/ui/num";

/** A term's anchor is its id; a group's has a prefix, because „акт“ and „ниво“ are both. */
export const groupAnchor = (id: string) => `razdel-${id}`;

const upper = (s: string) => s.charAt(0).toLocaleUpperCase("bg") + s.slice(1);

function Entry({ term: t }: { term: Term }) {
  const m = useTranslations("glossary");
  // a basis nobody could check against an open source is not cited (lib/glossary: `checked`)
  const basis = (t.basis ?? []).filter((b) => b.checked !== false);
  const related = t.related.map((id) => getTerm(id)).filter((r): r is Term => Boolean(r));
  const more = t.legal || basis.length || t.example;
  return (
    // dt and dd are direct children (a dl allows one div between); the last row takes the height of the right column
    <div id={t.id} data-term={searchKey(t)} className="grid grid-cols-1 gap-x-9 border-t border-rule py-5 first:border-t-0 target:bg-news lg:grid-cols-2 lg:grid-rows-[auto_auto_1fr]">
      <dt className="font-serif text-item lg:col-start-1">{upper(t.term)}</dt>
      <dd className="mt-1 max-w-[36em] lg:col-start-1">{t.short}</dd>
      {more ? (
        <dd className="mt-2 max-w-[40em] space-y-1.5 text-small text-ink-2 lg:col-start-2 lg:row-span-3 lg:row-start-1 lg:mt-1">
          {t.legal ? <p>{t.legal}</p> : null}
          {basis.length ? (
            <p>
              {m("basis")}{" "}
              {basis.map((b, i) => (
                <span key={b.cite}>{i ? "; " : ""}{b.href ? <TextLink href={b.href}>{b.cite}</TextLink> : b.cite}</span>
              ))}
            </p>
          ) : null}
          {t.example ? <p>{m("example")} {t.example.href ? <TextLink href={t.example.href}>{t.example.text}</TextLink> : t.example.text}</p> : null}
        </dd>
      ) : null}
      {related.length ? (
        <dd className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-small text-ink-2 lg:col-start-1">
          <span>{m("related")}</span>
          {related.map((r) => <FileLink key={r.id} href={`#${r.id}`}>{plainName(r)}</FileLink>)}
        </dd>
      ) : null}
    </div>
  );
}

/** The whole dictionary (lib/glossary), group by group: every word on the page, so that the browser's own search and a link to #term work. */
export function GlossaryList() {
  return glossary.groups.map((g) => {
    const terms = glossary.terms.filter((t) => t.group === g.id);
    return (
      <div key={g.id} data-group>
        <Section id={groupAnchor(g.id)} title={g.title} action={<span data-count className="text-small text-ink-2">{num(terms.length)}</span>}>
          <dl>{terms.map((t) => <Entry key={t.id} term={t} />)}</dl>
        </Section>
      </div>
    );
  });
}

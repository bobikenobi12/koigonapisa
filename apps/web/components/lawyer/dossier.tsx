// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { getTranslations } from "next-intl/server";
import { Marked } from "@/components/search/marked";
import { LawQuote } from "@/components/ui/law";
import { LawText } from "@/components/ui/law-text";
import { Rows } from "@/components/ui/layout";
import { TextLink } from "@/components/ui/link";
import { Code } from "@/components/ui/navigation";
import { Table } from "@/components/ui/table";
import type { Dossier } from "@/lib/lawyer-dossier";
import { sourceWords } from "@/lib/legal/source-words";

const H = "mb-2 font-sans text-ui font-semibold tracking-normal";

/**
 * Everything behind a problem, for a lawyer who wants more than the page's own words (problem-facts.tsx):
 * the whole citing text on the day, the cited provision's history with its ДВ issues, the machine
 * check and the sources.
 */
export async function LawyerDossier({ d }: { d: Dossier }) {
  const t = await getTranslations("lawyers");
  const quote = d.citing.quote;
  const text = d.citing.text;
  // the quoted words, set off in the citing text when they are in it
  const at = quote && text ? text.indexOf(quote) : -1;
  return (
    <div className="grid grid-cols-1 gap-8">
      <section aria-labelledby="ld-citing">
        <h3 id="ld-citing" className={H}>{d.citing.label}, {t("citingTitle", { date: d.date })}</h3>
        {text ? (
          <LawQuote small className="max-w-[42em]">
            <LawText text={text} label={d.citing.label} draw={(a, b) => <Marked text={text.slice(a, b)} marks={at >= a && at < b ? [[at - a, at - a + quote!.length]] : []} />} />
          </LawQuote>
        ) : (
          <p className="text-ink-2">{t("citingNone")}</p>
        )}
        {quote && at < 0 ? <p className="mt-2 text-small text-ink-2">„{quote}“</p> : null}
      </section>

      <section aria-labelledby="ld-history">
        <h3 id="ld-history" className={H}>{t("historyTitle", { label: d.finding.tgt.label })}</h3>
        {!d.target.exact && d.target.rows.length ? <p className="mb-2 text-ink-2">{t("historyAncestor", { label: d.target.label })}</p> : null}
        {d.target.rows.length ? (
          <Table
            caption={t("historyTitle", { label: d.finding.tgt.label })}
            columns={[
              { key: "from", label: t("historyFrom") },
              { key: "to", label: t("historyTo") },
              { key: "state", label: t("historyState") },
              { key: "cause", label: t("historyCause") },
            ]}
            rows={d.target.rows.map((r, i) => ({
              key: String(i),
              cells: [
                r.from ?? t("historyFromUnknown"),
                r.to ?? t("historyNow"),
                t(`versionStatus.${r.status}`),
                <span key="c">
                  {r.cause}
                  {r.dv ? <>, <TextLink href={r.dv.url}>{r.dv.label}</TextLink></> : null}
                  {r.by ? `, ${r.by}` : ""}
                </span>,
              ],
            }))}
          />
        ) : (
          <p className="text-ink-2">{t("historyNone")}</p>
        )}
      </section>

      {d.anchors.length ? (
        <section aria-labelledby="ld-sources">
          <h3 id="ld-sources" className={H}>{t("sourcesTitle")}</h3>
          <Rows tight>
            {d.anchors.map((a, i) => (
              <li key={i}>
                <TextLink href={a.url} className="break-words">{a.fact ? sourceWords(a.fact, "bg") : a.url}</TextLink>
                {a.quote ? <p className="mt-1 text-small text-ink-2">„{a.quote}“</p> : null}
              </li>
            ))}
          </Rows>
        </section>
      ) : null}

      <section aria-labelledby="ld-kernel">
        <h3 id="ld-kernel" className={H}>{t("kernelTitle")}</h3>
        <p className="mb-2 max-w-[42em] text-ink-2">{t(d.kernel ? "kernelNote" : "kernelNone")}</p>
        {d.kernel ? <Code label={d.kernel.theorem}>{d.kernel.statement}</Code> : null}
        {d.kernel ? <p className="mt-1 break-all text-small text-ink-3">{d.kernel.theorem}</p> : null}
      </section>
    </div>
  );
}

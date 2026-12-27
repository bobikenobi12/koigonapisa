// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Finding, Reference } from "@murtvi/schema";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { ButtonLink } from "@/components/ui/button";
import { Icon, type IconName } from "@/components/ui/icon";
import { TextLink } from "@/components/ui/link";
import { Code, Disclosure } from "@/components/ui/navigation";
import { formatDate } from "@/lib/format";
import { sourceWords } from "@/lib/legal/source-words";
import { sentenceStart, unbroken } from "@/lib/legal/unit-noun";
import type { FindingOpinions } from "@/lib/opinions";
import { kernelVerdictWord } from "@/lib/trust";

function Step({ icon, title, children }: { icon: IconName; title: ReactNode; children?: ReactNode }) {
  return (
    <li className="grid grid-cols-[1.25rem_minmax(0,1fr)] gap-x-2.5 border-t border-rule py-3 first:border-t-0">
      <Icon name={icon} className="mt-0.5" />
      <div>
        <h3 className="font-semibold">{title}</h3>
        {children ? <div className="mt-1 grid grid-cols-1 gap-2 text-small text-ink-2">{children}</div> : null}
      </div>
    </li>
  );
}

/**
 * „Как го знаем“, in the order it was done: what was read in ДВ, what the machine checked, that an
 * AI and not a lawyer compared it with ДВ, and what lawyers said. The theorem is one click further.
 */
export async function Evidence({ f, reference, opinions }: { f: Finding; reference?: Pick<Reference, "kernel">; opinions: FindingOpinions }) {
  const t = await getTranslations("finding");
  const tl = await getTranslations("lawyers");
  const tr = await getTranslations("review");
  const kernel = reference?.kernel;
  const l = f.lawyers;
  const verdict = kernel?.verdict ? kernelVerdictWord(kernel.verdict, "bg") : undefined;
  const proof = f.proof;
  const theorem = proof ? (proof.theorem.startsWith(`${proof.module}.`) ? proof.theorem : `${proof.module}.${proof.theorem}`) : undefined;
  return (
    <section aria-labelledby="kak">
      <h2 id="kak" className="text-item">{t("howWeKnow")}</h2>
      <ol className="mt-1.5">
        <Step icon="doc" title={t("read")}>
          <ul className="grid grid-cols-1 gap-2.5">
            {f.anchors.map((a, i) => (
              <li key={i}>
                <TextLink href={a.url}>{unbroken(sentenceStart(a.fact ? sourceWords(a.fact, "bg") : t("source")))}</TextLink>
                {a.quote ? <blockquote className="mt-1 border-l-2 border-rule pl-2.5 font-serif text-ink">„{a.quote}“</blockquote> : null}
              </li>
            ))}
          </ul>
        </Step>
        <Step icon={proof || kernel?.theorem ? "check" : "warn"} title={t(proof || kernel?.theorem ? "machine" : "machineNone")}>
          {proof || kernel?.theorem ? (
            <>
              <p>{t("machineText")}</p>
              <Disclosure summary={t("theorem")}>
                <div className="grid grid-cols-1 gap-2">
                  {proof ? (
                    <>
                      <Code label={t("theorem")}>{proof.statement}</Code>
                      <p className="break-all">{theorem}{proof.leanVersion ? `, Lean ${proof.leanVersion}` : ""}{proof.checked ? `, ${formatDate(proof.checked.slice(0, 10), "bg")}` : ""}</p>
                      {proof.source ? <Code label={t("theoremSource")}>{proof.source}</Code> : null}
                      {proof.axioms?.length ? <p className="break-words">{t("axioms", { list: proof.axioms.join(", ") })}</p> : null}
                    </>
                  ) : (
                    <p className="break-all">{verdict ? `${sentenceStart(verdict)}: ` : ""}{kernel!.theorem} [{kernel!.index}]</p>
                  )}
                </div>
              </Disclosure>
            </>
          ) : (
            <p>{t("machineNoneText")}</p>
          )}
        </Step>
        {f.review?.verdict === "holds" ? (
          <Step icon="search" title={t("ai", { date: formatDate(f.review.date, "bg") })}>
            <p>{t("aiText")}</p>
            {f.review.reason ? (
              <Disclosure summary={t("aiReason")}>
                <p>{unbroken(sourceWords(f.review.reason, "bg"))}</p>
              </Disclosure>
            ) : null}
          </Step>
        ) : null}
        <Step icon="seal" title={f.tier === "proven" ? t("lawyers") : t("lawyersNone")}>
          {l ? (
            <p>
              {tl("findingLine", { confirm: l.confirm, dispute: l.dispute })}
              {l.names?.length ? ` ${tl("findingNames", { names: l.names.join(", ") })}` : null}
            </p>
          ) : null}
          {opinions.opinions.length ? (
            <>
              <p>{tr("opinions.counts", opinions.counts)}</p>
              <ul className="grid grid-cols-1 gap-1">
                {opinions.opinions.map((o) => (
                  <li key={o.issue}>
                    <TextLink href={o.url}>{tr("opinions.issue", { number: o.issue })}</TextLink>: {tr(o.verdict).toLocaleLowerCase("bg")}, {tr(`roles.${o.role}` as "roles.other")}
                    {o.conflict ? `, ${tr("opinions.conflict")}` : ""}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          {f.tier === "proven" ? null : <p><ButtonLink href={`/za-yuristi/proverka/${f.id}`} size="sm">{tl("action")}</ButtonLink></p>}
        </Step>
      </ol>
    </section>
  );
}

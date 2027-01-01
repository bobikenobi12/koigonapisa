// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Finding } from "@murtvi/schema";
import { getTranslations } from "next-intl/server";
import { CiteText } from "@/components/ui/cite";
import { Compare } from "@/components/ui/compare";
import { LawQuote } from "@/components/ui/law";
import { LawText } from "@/components/ui/law-text";
import { TextLink } from "@/components/ui/link";
import { RingedText, Stamp, Strike } from "@/components/ui/marks";
import type { Facts } from "@/lib/lawyer-dossier";
import { joined } from "@/lib/ui/cite-words";

/** Side by side: the words that cite, ringed, and what stands where they point, stamped with what became of it and by which issue of ДВ. */
export async function ProblemFacts({ facts, kind }: { facts: Facts; kind: Finding["kind"] }) {
  const t = await getTranslations("lawyers");
  const { citing, target, intended } = facts.view;
  const e = citing.excerpt;
  const gone = target.state === "repealed" || target.state === "voided" || target.state === "absent";
  const none = target.state === "never";
  // „никога“ only when we know it: a provision that was there and is not any more is „вече няма“
  const stamp =
    kind === "ambiguous" ? t("stamp.two")
    : kind === "act-repealed" ? t("stamp.act")
    : none || target.state === "absent" ? t(kind === "dangling" ? "stamp.none" : "stamp.gone")
    : kind === "misdirected" && target.state === "live" ? t("stamp.other")
    : t(`stamp.${target.state}`);
  const by = facts.since?.dv?.label ?? facts.since?.date;
  return (
    <Compare
      from={{
        label: t("from"),
        title: <TextLink look="quiet" href={citing.href}><CiteText label={citing.label} /></TextLink>,
        children: e ? (
          <LawQuote small>
            <RingedText {...e} label={citing.label} />
          </LawQuote>
        ) : (
          <p className="text-ink-2">{t("citingNone")}</p>
        ),
      }}
      to={{
        label: t("to"),
        title: target.href && !none ? <TextLink look="quiet" href={target.href}><CiteText label={target.label} /></TextLink> : <CiteText label={target.label} />,
        children: (
          <>
            {facts.targetText ? (
              <LawQuote small>{gone ? <Strike text={facts.targetText} label={target.label} /> : <LawText text={facts.targetText} label={target.label} />}</LawQuote>
            ) : (
              <p className="text-ink-2">{t(none ? "targetNever" : "citingNone")}</p>
            )}
            {none && target.href ? <p className="text-small"><TextLink look="action" href={target.href}>{t("nearest")}</TextLink></p> : null}
            {facts.since?.dv ? <p className="text-small text-ink-2">{facts.since.date ? `${t("targetSince", { date: facts.since.date })} ` : null}<TextLink href={facts.since.dv.url}>{joined(facts.since.dv.label)}</TextLink></p> : null}
          </>
        ),
        foot: <Stamp>{`${stamp}${by && (gone || target.state === "pending") ? `, ${by}` : ""}`}</Stamp>,
      }}
      then={
        intended ? (
          <section aria-labelledby="pf-intended">
            <h2 id="pf-intended" className="font-sans text-ui font-semibold tracking-normal">
              {t("intended")} <TextLink look="quiet" href={intended.href}><CiteText label={intended.label} /></TextLink>
            </h2>
            {facts.intendedText ? <LawQuote small label={intended.label} className="mt-2">{facts.intendedText}</LawQuote> : null}
          </section>
        ) : undefined
      }
    />
  );
}

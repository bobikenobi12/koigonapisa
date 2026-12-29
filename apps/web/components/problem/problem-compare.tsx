// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { getTranslations } from "next-intl/server";
import { DayLink } from "@/components/day";
import { CiteText } from "@/components/ui/cite";
import { Compare } from "@/components/ui/compare";
import { LawQuote } from "@/components/ui/law";
import { LawText } from "@/components/ui/law-text";
import { TextLink } from "@/components/ui/link";
import { RingedText, Stamp, Strike } from "@/components/ui/marks";
import { Disclosure } from "@/components/ui/navigation";
import { formatDate, formatDv } from "@/lib/format";
import { latinLookalikes } from "@/lib/legal/homoglyph";
import { unitNoun, unbroken } from "@/lib/legal/unit-noun";
import type { ProblemView } from "@/lib/problem";
import { clipped } from "@/lib/problem-page";
import type { Finding } from "@murtvi/schema";

type ActRef = { short: string; title: string };

const Title = ({ label, act, href }: { label: string; act?: ActRef; href?: string }) => {
  const text = <CiteText label={unbroken(label)} act={act} />;
  return href ? <DayLink href={href} className="k-link">{text}</DayLink> : text;
};

/** Long texts are cut; the whole of it opens in place. */
function Whole({ text, label, more }: { text: string; label: string; more: string }) {
  if (!clipped(text)) return null;
  return (
    <Disclosure summary={more}>
      <LawQuote small label={label}>{text}</LawQuote>
    </Disclosure>
  );
}

/**
 * The problem in the law's own words: the citing text with the reference ringed, what it points to,
 * stamped with what became of it and by which issue, and after a renumbering where the reference
 * should point. Drawn on the server for the finding's day.
 */
export async function ProblemCompare({ f, view, srcAct, tgtAct }: { f: Finding; view: ProblemView; srcAct: ActRef; /** Left out when we do not hold the act. */ tgtAct?: ActRef }) {
  const t = await getTranslations("finding");
  const { citing, target, intended } = view;
  const noun = unitNoun(f.tgt.path);
  const dv = target.cause?.dv ? `, ${unbroken(formatDv(target.cause.dv, "bg"))}` : "";
  const never = target.state === "never";
  const gone = target.state === "repealed" || target.state === "voided" || target.state === "absent";
  const text = !never && target.text ? latinLookalikes(target.text) : undefined;
  const shown = text ? (clipped(text) ?? text) : undefined;
  const stamp = (() => {
    if (f.kind === "ambiguous") return t("stamp.two");
    if (f.kind === "act-repealed") return `${t("stamp.act")}${dv}`;
    if (target.state === "repealed") return `${t("stamp.repealed", { g: noun.gender })}${dv}`;
    if (target.state === "voided") return `${t("stamp.voided", { g: noun.gender })}${dv}`;
    if (target.state === "pending") return t("stamp.pending", { date: target.since ? formatDate(target.since, "bg") : "" });
    if (f.kind === "misdirected") return `${t("stamp.other")}${f.brokenSince?.cause?.dv ? `, ${unbroken(formatDv(f.brokenSince.cause.dv, "bg"))}` : ""}`;
    return never || f.kind === "dangling" ? t("stamp.none", { such: noun.such }) : `${t("stamp.gone", { such: noun.such })}${f.brokenSince?.cause?.dv ? `, ${unbroken(formatDv(f.brokenSince.cause.dv, "bg"))}` : ""}`;
  })();
  return (
    <Compare
      from={{
        label: t("from"),
        title: <Title label={citing.label} act={srcAct} href={citing.href} />,
        children: citing.excerpt ? (
          <LawQuote small>
            <RingedText {...citing.excerpt} label={citing.label} />
          </LawQuote>
        ) : (
          <p className="text-ink-2">{t("noText")}</p>
        ),
      }}
      to={{
        label: t("to"),
        title: <Title label={target.label} act={tgtAct} href={never ? undefined : target.href} />,
        children: (
          <>
            {shown ? (
              <LawQuote small>
                {target.stem ? <span className="mb-1.5 block text-ink-3">{latinLookalikes(target.stem)}</span> : null}
                {gone ? <Strike text={shown} label={target.label} /> : <LawText text={shown} label={target.label} />}
              </LawQuote>
            ) : (
              <p className="text-ink-2">{never ? t("never", { such: noun.such }) : t(gone ? "noLastText" : "noText")}</p>
            )}
            {text ? <Whole text={text} label={target.label} more={t("whole")} /> : null}
            {never && target.href ? <p className="text-small"><TextLink look="action" href={target.href}>{t("nearest")}</TextLink></p> : null}
          </>
        ),
        foot: <Stamp>{stamp}</Stamp>,
      }}
      then={
        intended ? (
          <section aria-labelledby="should">
            <h2 id="should" className="font-semibold">
              {t("shouldPoint")} <Title label={intended.label} act={tgtAct} href={intended.href} />
            </h2>
            {intended.text ? (
              <div className="mt-2 grid grid-cols-1 gap-2">
                <LawQuote small label={intended.label}>{clipped(latinLookalikes(intended.text)) ?? latinLookalikes(intended.text)}</LawQuote>
                <Whole text={latinLookalikes(intended.text)} label={intended.label} more={t("whole")} />
              </div>
            ) : null}
          </section>
        ) : undefined
      }
    />
  );
}

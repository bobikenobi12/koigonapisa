// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { ActSummary, Finding } from "@murtvi/schema";
import { useTranslations } from "next-intl";
import { CiteText } from "@/components/ui/cite";
import { Meta, Rows, Section } from "@/components/ui/layout";
import { TextLink } from "@/components/ui/link";
import { TierMark } from "@/components/ui/marks";
import { headline } from "@/lib/striking";

/** A few problems of other kinds, from other acts (lib/striking.ts), and the way to all of them. */
export function MoreProblems({ findings, acts, all }: { findings: Finding[]; acts: ReadonlyMap<string, Pick<ActSummary, "short" | "title">>; all: string }) {
  const t = useTranslations("home");
  return (
    <Section id="more" className="!mt-0" title={t("more")} action={<TextLink look="action" href={all}>{t("all")}</TextLink>}>
      <Rows>
        {findings.map((f) => (
          <li key={f.id}>
            <h3 className="text-item">
              <TextLink look="quiet" href={`/nahodka/${f.id}`}>{headline(f, acts)}</TextLink>
            </h3>
            <Meta className="mt-1.5">
              <TierMark tier={f.tier} />
              <span><CiteText label={f.src.label} act={acts.get(f.src.act)} /></span>
              {f.brokenSince ? <span>{t(f.timing?.case === "before-coverage" ? "sinceYearAtLeast" : "sinceYear", { year: f.brokenSince.date.slice(0, 4) })}</span> : null}
            </Meta>
          </li>
        ))}
      </Rows>
    </Section>
  );
}

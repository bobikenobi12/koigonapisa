// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useTranslations } from "next-intl";
import { TextLink } from "@/components/ui/link";
import { TierMark } from "@/components/ui/marks";
import { problemLine } from "@/lib/legal/answer";
import type { ProvisionProblem } from "@/lib/legal/check";

/** More than these are one click away, on the provision's page. */
const SHOWN = 3;

/** A provision in force that refers to one that is not: said under its verdict, with the way to the problem. */
export function ProblemLine({ problems, href }: { problems: ProvisionProblem[]; /** The provision. */ href: string }) {
  const t = useTranslations("check");
  if (!problems.length) return null;
  const [first] = problems;
  return (
    <div data-testid="provision-problems" className="mt-2.5 border-l-2 border-red pl-3 text-small">
      <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
        <span>{problemLine(problems, t)}</span>
        {problems.length === 1 ? <TierMark tier={first!.tier} /> : null}
      </span>
      <span className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
        {problems.length === 1 ? (
          <TextLink look="action" href={`/nahodka/${first!.id}`}>{t("openFinding")}</TextLink>
        ) : (
          problems.slice(0, SHOWN).map((p) => (
            <span key={p.id} className="flex basis-full flex-wrap items-center gap-x-3">
              <TextLink look="action" href={`/nahodka/${p.id}`}>{p.tgt}</TextLink>
              <TierMark tier={p.tier} />
            </span>
          ))
        )}
        {problems.length > SHOWN ? <TextLink look="action" href={href}>{t("problemMore", { count: problems.length - SHOWN })}</TextLink> : null}
      </span>
    </div>
  );
}

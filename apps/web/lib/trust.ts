// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * The trust boundary (BLUEPRINT §2.6), in both languages, carried with every finding: on the
 * page, in Markdown twins, in the JSON API notes and in every MCP tool result.
 */

import type { DefectKind, Finding, Tier } from "@murtvi/schema";
import { formatDate } from "./format";
import type { RefKernelState } from "./legal/ref-kernel";

export type Lang = "bg" | "en";

/** The verdict of each defect kind in a few words: a label in lists, never part of a sentence. */
export const VERDICT: Record<DefectKind, Record<Lang, string>> = {
  dangling: { bg: "няма такава разпоредба", en: "nonexistent target" },
  absent: { bg: "вече няма такава разпоредба", en: "absent target" },
  repealed: { bg: "отменена разпоредба", en: "repealed" },
  "act-repealed": { bg: "отменен акт", en: "act repealed" },
  pending: { bg: "разпоредба, която още не е в сила", en: "not yet in force" },
  "ks-voided": { bg: "разпоредба, обявена за противоконституционна", en: "declared unconstitutional" },
  "ks-partial": { bg: "разпоредба, отчасти обявена за противоконституционна", en: "partly declared unconstitutional" },
  misdirected: { bg: "друга разпоредба под този номер", en: "misdirected" },
  ambiguous: { bg: "двусмислен номер", en: "ambiguous" },
  "orphan-delegation": { bg: "подзаконов акт без основание", en: "orphaned delegation" },
  "expired-deadline": { bg: "изтекъл срок", en: "expired deadline" },
  cycle: { bg: "препратки в кръг", en: "cycle" },
};

/** What the rule establishes for each kind, as a clause about the reference and the provision it points to. */
const FINDS: Record<DefectKind, Record<Lang, string>> = {
  dangling: { bg: "препратката сочи към разпоредба, която никога не е съществувала", en: "the reference points to a provision that never existed" },
  absent: { bg: "препратката сочи към разпоредба, която вече не съществува", en: "the reference points to a provision that no longer exists" },
  repealed: { bg: "препратката сочи към отменена разпоредба", en: "the reference points to a repealed provision" },
  "act-repealed": { bg: "препратката сочи към отменен акт", en: "the reference points to a repealed act" },
  pending: { bg: "препратката сочи към разпоредба, която още не е в сила", en: "the reference points to a provision that is not yet in force" },
  "ks-voided": { bg: "препратката сочи към разпоредба, обявена за противоконституционна", en: "the reference points to a provision declared unconstitutional" },
  "ks-partial": { bg: "препратката сочи към разпоредба, отчасти обявена за противоконституционна", en: "the reference points to a provision declared partly unconstitutional" },
  misdirected: { bg: "под номера, към който сочи препратката, вече стои друга разпоредба", en: "another provision now stands under the number the reference points to" },
  ambiguous: { bg: "под номера, към който сочи препратката, има две различни разпоредби", en: "two different provisions stand under the number the reference points to" },
  "orphan-delegation": { bg: "подзаконовият акт вече няма законово основание", en: "the secondary act no longer has a basis in the law" },
  "expired-deadline": { bg: "срокът в разпоредбата вече е изтекъл", en: "the deadline in the provision has passed" },
  cycle: { bg: "препратките водят една към друга в кръг", en: "the references lead to each other in a circle" },
};

export const TIER_LABEL: Record<Tier, Record<Lang, string>> = {
  proven: { bg: "Потвърдено от юрист", en: "Proven" },
  probable: { bg: "Вероятно", en: "Probable" },
  signal: { bg: "За проверка", en: "Signal" },
};

export const TIER_DEFINITION: Record<Tier, Record<Lang, string>> = {
  proven: {
    bg: "Проверено е машинно. Двама юристи с проверено вписване в публичен регистър са сверили проблема с „Държавен вестник“ и го потвърждават. Никой юрист не го оспорва.",
    en: "Kernel-checked in Lean, and two independent lawyers, each checked against a public register, confirmed this finding against the State Gazette, with no dissent left unsettled.",
  },
  probable: {
    bg: "Проверено е машинно и източникът е посочен. Двама юристи още не са го потвърдили.",
    en: "Kernel-checked in Lean, but at least one fact is derived from our consolidation rather than read verbatim, and two lawyers have not yet confirmed it.",
  },
  signal: {
    bg: "Възможен проблем. Вижте източника, преди да разчитате на него.",
    en: "Weaker evidence: a provision inside a range that otherwise works, or a reading we are less sure of. The verdict is checked in Lean, except where the cited act is repealed as a whole and we do not hold its text: those carry no proof. Open the source before relying on it.",
  },
};

export interface TrustBoundary {
  proves: string;
  doesNotProve: string;
}

/**
 * The §2.6 wording with what the rule found about the target filled in (`FINDS`). A signal without a Lean proof
 * says so; a proved signal (a member inside a working range) says what the kernel checked.
 */
export function trustBoundary(kind: DefectKind, tier: Tier, lang: Lang, proved = false): TrustBoundary {
  const found = FINDS[kind][lang];
  if (tier === "signal" && proved) {
    // A member inside a range that still leads somewhere: the kernel proves the member's state,
    // the tier says the range as a whole still works.
    return lang === "bg"
      ? {
          proves: `Машинно доказано: при тези факти ${found}. Това важи за тази разпоредба от диапазона.`,
          doesNotProve: "Не е доказано, че фактите са прочетени вярно, нито че цялата препратка не работи: диапазонът води и до действащи разпоредби. Затова е „За проверка“.",
        }
      : {
          proves: `Lean proves: given these facts, ${found}. This holds for this member of the range.`,
          doesNotProve: "Lean does not prove: that the facts were read correctly, nor that the reference as a whole is defective: the range still leads to provisions in force, so this is a signal.",
        };
  }
  if (tier === "signal") {
    return lang === "bg"
      ? {
          proves: "Няма машинно доказателство. Проблемът е открит автоматично.",
          doesNotProve: "Не е доказано, че препратката не работи. Вижте източника в „Държавен вестник“, преди да разчитате на това.",
        }
      : {
          proves: "Lean proves: nothing. This is a heuristic signal with no proof.",
          doesNotProve: "Lean does not prove: that the reference is defective. Check the sources (link to ДВ) before relying on this signal.",
        };
  }
  return lang === "bg"
    ? {
        proves: `Машинно доказано: при тези факти ${found}.`,
        doesNotProve: "Не е доказано, че фактите са прочетени вярно. Това се проверява по „Държавен вестник“ и от юристи.",
      }
    : {
        proves: `Lean proves: given these facts, ${found}.`,
        doesNotProve: "Lean does not prove: that the facts were read correctly. That is checked against the sources (link to ДВ) and by human review (κ = …).",
      };
}

/** The kernel's defect names (`defect:<kind>` in the export) as the site's defect kinds. */
const LEAN_KIND: Record<string, DefectKind> = {
  actRepealed: "act-repealed",
  dangling: "dangling",
  repealed: "repealed",
  voided: "ks-voided",
  pending: "pending",
  absent: "absent",
  ambiguous: "ambiguous",
  misdirected: "misdirected",
};

/** The same verdict as a clause about the reference and its target. */
function kernelFinds(verdict: string, lang: Lang): string {
  if (verdict === "ok") return lang === "bg" ? "разпоредбата, към която сочи препратката, е в сила" : "the provision the reference points to is in force";
  if (verdict === "inactive") return lang === "bg" ? "текстът с препратката не е в сила" : "the citing text is not in force";
  const kind = LEAN_KIND[verdict.replace(/^defect:/, "")];
  return kind ? FINDS[kind][lang] : verdict;
}

/** A kernel verdict ("ok", "inactive", "defect:<kind>") in words. */
export function kernelVerdictWord(verdict: string, lang: Lang): string {
  if (verdict === "ok") return lang === "bg" ? "работи" : "in order";
  if (verdict === "inactive") return lang === "bg" ? "текстът с препратката не е в сила" : "the citing text is not in force";
  const kind = LEAN_KIND[verdict.replace(/^defect:/, "")];
  return kind ? VERDICT[kind][lang] : verdict;
}

/**
 * The boundary for one reference of the corpus, from what the kernel established about it
 * (`refKernel`). "In order" is said with Lean only for a reference the kernel checked, on the day
 * it was checked; a reference judged by nothing is out of scope, never in order.
 */
export function refTrustBoundary(state: RefKernelState, lang: Lang): TrustBoundary {
  if (state.kind === "out-of-scope") {
    const why =
      state.scope === "outside"
        ? lang === "bg" ? "актът не е сред проверените" : "the cited act is not in the corpus"
        : state.scope === "spent"
          ? lang === "bg"
            ? "параграфът само изменя друг акт и действието му се е изчерпало"
            : "the § only amended another act, and that amendment has taken effect"
          : lang === "bg" ? "препратката е към целия акт" : "it cites the act as a whole";
    return lang === "bg"
      ? {
          proves: `Няма машинно доказателство, защото ${why}.`,
          doesNotProve: "Не е доказано, че препратката работи. Не сме проверили накъде води. Вижте източника.",
        }
      : {
          proves: `Lean proves: nothing. The reference is out of scope: ${why}.`,
          doesNotProve: "Lean does not prove: that the reference is in order. We did not check where it leads; check the source.",
        };
  }
  if (state.kind === "unchecked") {
    return lang === "bg"
      ? {
          proves: "Няма машинно доказателство за тази препратка. Резултатът е по същото правило.",
          doesNotProve: "Не е доказано, че препратката работи. Вижте източника в „Държавен вестник“.",
        }
      : {
          proves: "Lean proves: nothing about this reference. It was computed by the same rule, but no theorem was checked.",
          doesNotProve: "Lean does not prove: that the reference is in order. Check the ДВ source.",
        };
  }
  const found = kernelFinds(state.verdict, lang);
  // the theorem that lifts one checked reference to „no defect of the specification holds“
  const thm = `${state.theorem} [${state.index}]${state.verdict === "ok" ? ", Murtvi.ok_of_map" : ""}`;
  return lang === "bg"
    ? {
        proves: `Машинно доказано: при записаните факти към ${formatDate(state.asOf, "bg")} ${found}. Теорема: ${thm}.`,
        doesNotProve: "Не е доказано, че фактите са прочетени вярно, нито че сме разчели препратката вярно. Това се проверява по „Държавен вестник“ и от юристи.",
      }
    : {
        proves: `Lean proves: given the recorded facts, on ${state.asOf} ${found}. Theorem: ${thm}.`,
        doesNotProve: "Lean does not prove: that the facts were read correctly from ДВ, or that the citation was read correctly (which words lead to which provision). Those are checked against the sources and by human review.",
      };
}

/** The boundary as one sentence pair, for plain-text and tool outputs. */
export function trustSentence(f: Pick<Finding, "kind" | "tier" | "proof">, lang: Lang): string {
  const t = trustBoundary(f.kind, f.tier, lang, Boolean(f.proof));
  return `${t.proves} ${t.doesNotProve}`;
}

/** Why a citation was not checked on a day before our text of the act begins: an answer about us, never about the law. */
export function beforeHistory(r: { act: { short: string }; label: string; knownFrom: string; reason?: "unknown-unit" }, lang: Lang): string {
  const from = lang === "bg" ? formatDate(r.knownFrom, lang) : r.knownFrom;
  if (r.reason) {
    return lang === "bg"
      ? `Не е проверено. Нямаме първоначалния текст на ${r.act.short}, а ${r.label} не се среща в промените, които имаме.`
      : `Not checked. We do not hold the earliest text of ${r.act.short}, and no amendment we hold names ${r.label}.`;
  }
  return lang === "bg"
    ? `Не е проверено. Имаме текста на ${r.act.short} от ${from} нататък. За по-ранна дата не знаем дали ${r.label} е в сила.`
    : `Not checked. Our text of ${r.act.short} begins on ${from}. For an earlier day we do not know whether ${r.label} was in force; this does not mean that it was not.`;
}

/**
 * The boundary for a „Проверка на препратка“ answer. When a certified finding backs the verdict it
 * is that finding's boundary; otherwise nothing about this input was checked by Lean, and the
 * sentence says so whether the answer is "in order" or a defect.
 */
export function checkTrustBoundary(
  check: { verdict: "ok" | DefectKind; finding?: Pick<Finding, "kind" | "tier" | "proof">; kernel?: { theorem: string; agrees: boolean } },
  lang: Lang,
): TrustBoundary {
  if (check.finding) return trustBoundary(check.finding.kind, check.finding.tier, lang, Boolean(check.finding.proof));
  const ok = check.verdict === "ok";
  if (check.kernel?.agrees) {
    const found = check.verdict === "ok" ? kernelFinds("ok", lang) : FINDS[check.verdict][lang];
    return lang === "bg"
      ? {
          proves: `Машинно доказано: при нашите факти към тази дата ${found}. Теорема: ${check.kernel.theorem}.`,
          doesNotProve: "Не е доказано, че фактите са прочетени вярно. Вижте източника в „Държавен вестник“.",
        }
      : {
          proves: `Lean proves: given the corpus facts, on this day ${found}. Theorem: ${check.kernel.theorem}.`,
          doesNotProve: "Lean does not prove: that the facts were read correctly from ДВ. Check the source.",
        };
  }
  return lang === "bg"
    ? {
        proves: "Няма машинно доказателство за тази проверка. Отговорът е по същото правило.",
        doesNotProve: ok
          ? "Не е доказано, че разпоредбата е в сила, нито че фактите са прочетени вярно. Вижте източника в „Държавен вестник“."
          : "Не е доказано, че препратката не работи, нито че фактите са прочетени вярно. Вижте източника в „Държавен вестник“.",
      }
    : {
        proves: "Lean proves: nothing about this query. The answer is computed with the same rule as the certified findings, but no theorem was checked for this citation.",
        doesNotProve: ok
          ? "Lean does not prove: that the provision is in force, or that the facts were read correctly. Check the ДВ source."
          : "Lean does not prove: that the reference is defective, or that the facts were read correctly. Check the ДВ source.",
      };
}

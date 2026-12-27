// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * A finding in plain words for a non-lawyer: one sentence on what is wrong, one on why it
 * matters. The headline of the problem page and the claim on its share card. The precise
 * wording (facts, consolidation caveats) stays in `Finding.explanation`.
 */

import type { DefectKind, Finding } from "@murtvi/schema";
import { sentenceStart, unitNoun, type UnitNoun } from "./legal/unit-noun";
import type { Lang } from "./trust";

type Parts = { src: string; tgt: string; /** the cited unit, for agreement */ unit: UnitNoun };
type Line = (p: Parts) => string;

const WHAT: Record<DefectKind, Record<Lang, Line>> = {
  dangling: {
    bg: ({ src, tgt, unit }) => `${src} препраща към ${tgt}, но ${unit.such} няма.`,
    en: ({ src, tgt }) => `${src} points to ${tgt}, but no version of the act that we hold contains such a provision.`,
  },
  absent: {
    bg: ({ src, tgt, unit }) => `${src} препраща към ${tgt}, но ${unit.such} вече няма.`,
    en: ({ src, tgt }) => `${src} points to ${tgt}, but no such provision exists today.`,
  },
  repealed: {
    bg: ({ src, tgt, unit }) => `${src} препраща към ${tgt}, но ${unit.this} е отменен${unit.end}.`,
    en: ({ src, tgt }) => `${src} points to ${tgt}, which has been repealed.`,
  },
  "act-repealed": {
    bg: ({ src, tgt }) => `${src} препраща към ${tgt}, но целият акт е отменен.`,
    en: ({ src, tgt }) => `${src} points to ${tgt}, but the whole act has been repealed.`,
  },
  pending: {
    bg: ({ src, tgt, unit }) => `${src} препраща към ${tgt}, но ${unit.this} още не е в сила.`,
    en: ({ src, tgt }) => `${src} points to ${tgt}, which is not yet in force.`,
  },
  "ks-voided": {
    bg: ({ src, tgt, unit }) => `${src} препраща към ${tgt}, но ${unit.this} е обявен${unit.end} за противоконституцион${{ m: "ен", f: "на", n: "но" }[unit.gender]}.`,
    en: ({ src, tgt }) => `${src} points to ${tgt}, which the Constitutional Court has struck down.`,
  },
  "ks-partial": {
    bg: ({ src, tgt, unit }) => `${src} препраща към ${tgt}, но част от ${unit.this} е обявена за противоконституционна.`,
    en: ({ src, tgt }) => `${src} points to ${tgt}, part of which the Constitutional Court has struck down.`,
  },
  misdirected: {
    bg: ({ src, tgt }) => `${src} препраща към ${tgt}, но под този номер вече стои друг текст.`,
    en: ({ src, tgt }) => `${src} points to ${tgt}, but a different text now has that number.`,
  },
  ambiguous: {
    bg: ({ src, tgt, unit }) => `${src} препраща към ${tgt}, но под този номер има ${unit.two} и ${unit.gender === "m" ? "двата" : "двете"} са в сила.`,
    en: ({ src, tgt }) => `${src} points to ${tgt}, but two different provisions have that number and both are in force.`,
  },
  "orphan-delegation": {
    bg: ({ src, tgt, unit }) => `${src} сочи като основание ${tgt}, но ${unit.this} вече не действа.`,
    en: ({ src, tgt }) => `${src} relies on ${tgt} as its legal basis, which no longer holds.`,
  },
  "expired-deadline": {
    bg: ({ src }) => `${src} зависи от срок, който вече е изтекъл.`,
    en: ({ src }) => `${src} depends on a deadline that has already passed.`,
  },
  cycle: {
    bg: ({ src }) => `${src} препраща в кръг: веригата от препратки се връща в началото си.`,
    en: ({ src }) => `${src} points in a circle: the chain of references leads back to where it started.`,
  },
};

const GONE: Record<Lang, Line> = {
  bg: ({ src }) => `Препратката води до текст, който вече не действа. Затова правилото в ${src} може да е неприложимо или спорно.`,
  en: ({ src }) => `The reference leads to text that is no longer law, so the rule in ${src} may be unenforceable or open to dispute.`,
};

const WHY: Record<DefectKind, Record<Lang, Line>> = {
  dangling: {
    bg: () => "Препратката не води доникъде. Не е ясно кое правило е имал предвид законодателят.",
    en: ({ src }) => `The reference leads nowhere, so anyone applying ${src} has to guess what the legislator meant.`,
  },
  absent: {
    bg: ({ src }) => `Препратката не води доникъде. Затова правилото в ${src} е трудно приложимо.`,
    en: ({ src }) => `The reference leads nowhere, so the rule in ${src} is hard to apply.`,
  },
  repealed: GONE,
  "act-repealed": GONE,
  pending: {
    bg: ({ src }) => `Правилото в ${src} води до текст, който още не действа.`,
    en: ({ src }) => `Until the target takes effect, the rule in ${src} leads to text that is not yet law.`,
  },
  "ks-voided": {
    bg: ({ src }) => `Препратката води до текст, който не може да се прилага. Затова правилото в ${src} може да е неприложимо или спорно.`,
    en: ({ src }) => `The target cannot be applied, so the rule in ${src} may be unenforceable or open to dispute.`,
  },
  "ks-partial": {
    bg: ({ src }) => `Препратката води до текст, част от който не може да се прилага. Затова правилото в ${src} може да е спорно.`,
    en: ({ src }) => `Part of the target cannot be applied, so the rule in ${src} may be open to dispute.`,
  },
  misdirected: {
    bg: () => "Който следва препратката, стига до друго правило, а не до това, което законодателят е имал предвид.",
    en: () => "Readers land on a different text from the one the legislator meant.",
  },
  ambiguous: {
    bg: () => "Не може да се каже кое от двете правила се прилага. Това остава за тълкуване.",
    en: () => "It cannot be told which of the two provisions applies; only interpretation can settle it.",
  },
  "orphan-delegation": {
    bg: () => "Подзаконов акт без основание може да се оспори пред съд.",
    en: () => "Without a valid legal basis, the secondary act can be challenged in court.",
  },
  "expired-deadline": {
    bg: () => "Правилото зависи от срок, който вече не може да бъде спазен.",
    en: () => "The rule depends on a deadline that can no longer be met.",
  },
  cycle: {
    bg: () => "Който следва препратките, никога не стига до самото правило.",
    en: () => "Anyone following the references never reaches the actual rule.",
  },
};

export interface PlainFinding {
  what: string;
  why: string;
}

export function plainFinding(f: Pick<Finding, "kind" | "src" | "tgt">, lang: Lang): PlainFinding {
  const parts: Parts = { src: f.src.label, tgt: f.tgt.label, unit: unitNoun(f.tgt.path) };
  return { what: sentenceStart(WHAT[f.kind][lang](parts)), why: WHY[f.kind][lang](parts) };
}

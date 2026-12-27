// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * The export's Bulgarian sentences (`explanation.bg`) and source facts (`anchors[].fact`) carry a
 * few traces of the pipeline: English change types („чл. 5 от ЗПП: repealed, ДВ, …“), the word
 * „seed“, ISO dates and a doubled full stop after „г.“. This is how they read on a page. The data
 * itself (API, MCP) stays as exported.
 *
 * Pure. Tested in tests/source-words.test.ts.
 */

import { causeLabel, formatDate } from "../format";
import type { Lang } from "../trust";

const CHANGE = /(:?) (enacted|amended|inserted|renumbered|repealed|ks-voided|lapsed|seed), (?=ДВ)/g;

export function sourceWords(text: string, lang: Lang): string {
  if (lang !== "bg") return text;
  return text
    .replace(CHANGE, (_m, _colon: string, type: string) => `: ${causeLabel(type as Parameters<typeof causeLabel>[0], "bg")}, `)
    .replace(/, seed\)/g, ")")
    .replace(/в seed текста/g, "в консолидирания текст")
    .replace(/(?<![\d-])\d{4}-\d{2}-\d{2}(?![\d-])/g, (d) => formatDate(d, "bg"))
    .replace(/(?<=\sг)\.\.(?!\.)/g, ".");
}

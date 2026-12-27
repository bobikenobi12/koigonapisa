// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { CiteText, Words } from "@/components/ui/cite";
import { citeWords, definiteTitle } from "@/lib/ui/cite-words";

/** The citation of a check's answer. A § named with its part ends in „… на ЗЗД“, so its long form is put together here. */
export function Cite({ label, act }: { label: string; act?: { short: string; title: string } }) {
  const tail = act ? ` на ${act.short}` : "";
  if (act && label.endsWith(tail)) return <Words short={label} full={`${citeWords(label.slice(0, -tail.length))} на ${definiteTitle(act.title)}`} />;
  return <CiteText label={label} act={act} />;
}

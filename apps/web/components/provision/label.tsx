// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { CiteText } from "../ui/cite";

/**
 * The name of a provision. „чл. 5, ал. 2“ stays on one line; the row of a printed table is named by
 * its first words („ред „Устройствени зони за …““), and those wrap like any sentence.
 */
export function Label({ label }: { label: string }) {
  if (label.length <= 28) return <CiteText label={label} />;
  return (
    <span className="[overflow-wrap:anywhere] [&_.k-short]:whitespace-normal">
      <CiteText label={label} />
    </span>
  );
}

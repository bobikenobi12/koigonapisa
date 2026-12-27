// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { CiteText } from "../ui/cite";

/** The name of a provision, without its act: the page says that one. */
export function Label({ label }: { label: string }) {
  return <CiteText label={label} />;
}

// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { Fragment } from "react";
import { joined } from "@/lib/ui/cite-words";

/** „KN-6FN2EV“, „L-0123456789“: a number a person copies or reads out. */
const NUMBER = /(?<![\p{L}\p{N}])((?:KN|K|L|U)-[0-9A-Za-z]{4,})/u;

/**
 * A sentence of the site in which „чл. 5“, „бр. 20“ and the number of a request or a profile never part at
 * the end of a line. The number keeps its plain hyphen, so that a copied one is found again.
 */
export function Whole({ children }: { children: string }) {
  return joined(children).split(NUMBER).map((s, i) => (i % 2 ? <span key={i} className="whitespace-nowrap">{s}</span> : <Fragment key={i}>{s}</Fragment>));
}

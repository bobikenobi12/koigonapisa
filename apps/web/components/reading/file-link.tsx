// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { ReactNode } from "react";
import { cx } from "@/components/ui/cx";

/** A link to a file or an API answer, or down this page: a plain <a>, nothing for the router to fetch ahead. */
export function FileLink({ href, download, mono, children }: { href: string; download?: boolean; mono?: boolean; children: ReactNode }) {
  return (
    <a href={href} download={download} className={cx("underline decoration-line underline-offset-[0.18em] hover:text-blue", mono && "font-mono text-code [overflow-wrap:anywhere]")}>
      {children}
    </a>
  );
}

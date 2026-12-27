// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { ReactNode } from "react";
import { CopyButton } from "@/components/ui/copy-button";
import { Code } from "@/components/ui/navigation";

/** Something to copy and run: the command or the text, its button under it. */
export function Copyable({ label, copy, children, note }: { label: string; copy: string; children: string; note?: ReactNode }) {
  return (
    <div data-testid="example">
      <Code label={label}>{children}</Code>
      <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-2">
        <CopyButton text={children} size="sm">{copy}</CopyButton>
        {note ? <span className="text-small text-ink-2">{note}</span> : null}
      </div>
    </div>
  );
}

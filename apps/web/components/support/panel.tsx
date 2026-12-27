// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { Card } from "@/components/ui/card";
import { Icon, type IconName } from "@/components/ui/icon";

/** What came out of a form, in the form's place: it takes the focus, so that it is read aloud and Tab goes on from here. */
export function Panel({ testId, icon, title, children, actions, level = 2, focus = true }: { testId: string; icon: IconName; title: ReactNode; children?: ReactNode; actions?: ReactNode; level?: 1 | 2; focus?: boolean }) {
  const head = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focus) head.current?.focus();
  }, [focus]);
  const H = level === 1 ? "h1" : "h2";
  return (
    <div role="status" data-testid={testId} className="max-w-[40rem]">
      <Card>
        <div className="flex items-start gap-3">
          <span className="mt-1 text-item"><Icon name={icon} /></span>
          <div className="min-w-0">
            <H ref={head} tabIndex={-1} className="text-title outline-none">{title}</H>
            {children ? <div className="mt-2 space-y-2">{children}</div> : null}
            {actions ? <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-3">{actions}</div> : null}
          </div>
        </div>
      </Card>
    </div>
  );
}

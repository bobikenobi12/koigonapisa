// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { ReactNode } from "react";
import { Link } from "@/i18n/navigation";
import { cx } from "./cx";
import { Icon, type IconName } from "./icon";

/** A sheet of paper on the page: one object (a text, a form). Not for lists: those are Rows. */
export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("k-card", className)}>{children}</div>;
}

/** A way in, asked as the reader would ask it („Получихте ли глоба?“), and where it leads. */
export function EntryTile({ href, icon, title, children }: { href: string; icon: IconName; title: ReactNode; children: ReactNode }) {
  return (
    <Link href={href} className="k-tile">
      <Icon name={icon} />
      <b>{title}</b>
      <span>{children}</span>
    </Link>
  );
}

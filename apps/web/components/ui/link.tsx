// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { ComponentProps, ReactNode } from "react";
import { Link } from "@/i18n/navigation";
import { cx } from "./cx";
import { Icon } from "./icon";

export type LinkLook = "text" | "action" | "quiet";

/**
 * A link in words. `text`: underlined, in a sentence. `action`: blue, on its own line, does or shows
 * something („Вижте доказателството“). `quiet`: a headline or a name that is itself the link.
 * An address that starts with http gets the ↗ and rel=noopener.
 */
export function TextLink({
  href,
  look = "text",
  className,
  children,
  ...rest
}: { href: string; look?: LinkLook; className?: string; children: ReactNode } & Omit<ComponentProps<"a">, "href" | "className" | "children">) {
  const cls = cx("k-link", look !== "text" && `k-link--${look}`, className);
  if (/^(https?:|mailto:)/.test(href))
    return (
      <a href={href} rel="noopener" className={cls} {...rest}>
        {children}
        {/* the word joiner keeps the arrow on the line of the last word */}
        {href.startsWith("http") ? <>{"\u2060"}<Icon name="out" /></> : null}
      </a>
    );
  return (
    <Link href={href} className={cls} {...rest}>
      {children}
    </Link>
  );
}

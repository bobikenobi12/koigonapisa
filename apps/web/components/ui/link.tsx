// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { Children, type ComponentProps, type ReactNode } from "react";
import { Link } from "@/i18n/navigation";
import { joined } from "@/lib/ui/cite-words";
import { cx } from "./cx";
import { Icon } from "./icon";

export type LinkLook = "text" | "action" | "quiet";

/** A file, an answer of the API, a picture or a place on this page: nothing for the router to fetch ahead. */
const PLAIN = /^#|^\/api\/|\.[a-z][a-z\d]{1,4}(?:[?#]|$)|\/(?:opengraph|twitter)-image$/;
/** Longer than this a last word (an address) may break, and the arrow goes with its end. */
const WORD = 24;

/** The words with the arrow tied to the last one: a line never begins with the arrow alone. */
function withArrow(children: ReactNode): ReactNode {
  const parts = Children.toArray(children);
  const last = parts.at(-1);
  const m = typeof last === "string" ? /^(.*[\s\u00a0-])?([^\s-]+)\s*$/su.exec(last) : null;
  if (!m || m[2]!.length > WORD) return <>{children}<span className="k-link__end">{"\u2060"}<Icon name="out" /></span></>;
  return (
    <>
      {parts.slice(0, -1)}
      {m[1]}
      <span className="k-link__end">{m[2]}<Icon name="out" /></span>
    </>
  );
}

/**
 * A link in words. `text`: underlined, in a sentence. `action`: blue, on its own line, does or shows
 * something („Вижте доказателството“). `quiet`: a headline or a name that is itself the link. `mono`: a
 * path or a file name. An address that starts with http gets the ↗ and rel=noopener; one of a file, of
 * the API or of a place on this page is a plain <a>.
 */
export function TextLink({
  href,
  look = "text",
  mono,
  prefetch,
  className,
  children: words,
  ...rest
}: { href: string; look?: LinkLook; mono?: boolean; /** `false` where many links lead to heavy pages. */ prefetch?: boolean; className?: string; children: ReactNode } & Omit<ComponentProps<"a">, "href" | "className" | "children">) {
  // „чл. 5“ and „бр. 20“ stay on one line
  const children = typeof words === "string" ? joined(words) : words;
  const cls = cx("k-link", look !== "text" && `k-link--${look}`, mono && "k-link--mono", className);
  if (/^(https?:|mailto:)/.test(href))
    return (
      <a href={href} rel="noopener" className={cls} {...rest}>
        {href.startsWith("http") ? withArrow(children) : children}
      </a>
    );
  if (PLAIN.test(href)) return <a href={href} className={cls} {...rest}>{children}</a>;
  return (
    <Link href={href} prefetch={prefetch} className={cls} {...rest}>
      {children}
    </Link>
  );
}

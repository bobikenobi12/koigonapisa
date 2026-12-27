// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { ComponentProps } from "react";
import { Link } from "@/i18n/navigation";
import { ButtonLink } from "@/components/ui/button";
import { TextLink } from "@/components/ui/link";

/**
 * Links to pages of the law. A page of an act is half a megabyte and there are hundreds of links to
 * such pages in a list, so none is fetched before it is asked for. The parts of the design system
 * hand what they do not know to the router's link, but do not name `prefetch` in their types.
 */
const later = { prefetch: false } as object;

export const LawLink = (p: ComponentProps<typeof TextLink>) => <TextLink {...later} {...p} />;
/**
 * The same link as plain HTML, for lists that can be long and mostly stand folded: a component for
 * each would cost a phone a third of a second when the page wakes up.
 */
export const PlainLink = ({ look, ...p }: ComponentProps<"a"> & { look?: "quiet" }) => <a {...p} className={look ? `k-link k-link--${look}` : "k-link"} />;
export const LawButton = (p: ComponentProps<typeof ButtonLink>) => <ButtonLink {...later} {...p} />;
/** ChipLink, without fetching ahead. */
export const LawChip = ({ href, current, children }: { href: string; current?: boolean; children: string }) => (
  <Link href={href} prefetch={false} scroll={false} className="k-chip" aria-current={current ? "true" : undefined}>{children}</Link>
);

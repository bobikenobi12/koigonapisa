// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { ComponentProps, ReactNode } from "react";
import { Link } from "@/i18n/navigation";
import { cx } from "./cx";
import { Icon, type IconName } from "./icon";

export type ButtonVariant = "primary" | "secondary" | "quiet" | "danger";
export type ButtonSize = "sm" | "md" | "lg";
export type ButtonState = "idle" | "pending" | "success" | "failed";

interface Look {
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: IconName;
  /** Full width (phones, narrow columns). */
  wide?: boolean;
}

const look = ({ variant = "secondary", size = "md", wide }: Look, className?: string) =>
  cx("k-btn", variant !== "secondary" && `k-btn--${variant}`, size !== "md" && `k-btn--${size}`, wide && "k-btn--wide", className);

/**
 * A control that acts here and now; the label is a polite imperative („Проверете“). Say what
 * happens with `state`: `pending` disables it and shows `stateLabel` („Проверяваме…“) with a
 * spinner, `success` and `failed` show their word for two seconds. In a <form> with a server action
 * use SubmitButton (submit-button.tsx), which knows by itself.
 */
export function Button({
  variant,
  size,
  icon,
  wide,
  state = "idle",
  stateLabel,
  className,
  children,
  disabled,
  type = "button",
  ...rest
}: Look & { state?: ButtonState; stateLabel?: ReactNode; children: ReactNode } & Omit<ComponentProps<"button">, "children">) {
  const pending = state === "pending";
  return (
    <button
      type={type}
      className={look({ variant, size, wide }, className)}
      data-state={state === "idle" ? undefined : state}
      data-testid={pending ? "pending" : undefined}
      aria-busy={pending || undefined}
      disabled={disabled || pending}
      {...rest}
    >
      {pending ? <span className="k-spin" aria-hidden="true" /> : state === "success" ? <Icon name="check" /> : state === "failed" ? <Icon name="warn" /> : icon ? <Icon name={icon} /> : null}
      <span>{state !== "idle" && stateLabel ? stateLabel : children}</span>
    </button>
  );
}

/** Looks like a button, goes to an address: open in a new tab, copy, no JavaScript needed. */
export function ButtonLink({ href, variant, size, icon, wide, scroll, prefetch, className, children, ...rest }: Look & { href: string; scroll?: boolean; /** `false` where many links lead to heavy pages. */ prefetch?: boolean; children: ReactNode } & Omit<ComponentProps<"a">, "href" | "children">) {
  const cls = look({ variant, size, wide }, className);
  const body = (
    <>
      {icon ? <Icon name={icon} /> : null}
      <span>{children}</span>
    </>
  );
  // files, API answers and other sites: a plain link, nothing for the router to fetch
  if (/^(https?:|mailto:|#|\/api\/)|\.[a-z]+$/.test(href)) return <a href={href} className={cls} {...rest}>{body}</a>;
  return <Link href={href} scroll={scroll} prefetch={prefetch} className={cls} {...rest}>{body}</Link>;
}

interface IconLook {
  icon: IconName;
  /** The name: read aloud and shown on hover. Required. */
  label: string;
  size?: "sm" | "md";
  /** With a border, when it stands beside bordered controls. */
  framed?: boolean;
  /** Keeps the hover name inside the page at the right edge. */
  tipEnd?: boolean;
  noTip?: boolean;
}

const iconCls = ({ size, framed }: Pick<IconLook, "size" | "framed">, className?: string) => cx("k-icon-btn", size === "sm" && "k-icon-btn--sm", framed && "k-icon-btn--framed", className);

export function IconButton({ icon, label, size, framed, tipEnd, noTip, className, type = "button", ...rest }: IconLook & Omit<ComponentProps<"button">, "children">) {
  const b = (
    <button type={type} aria-label={label} className={iconCls({ size, framed }, className)} {...rest}>
      <Icon name={icon} />
    </button>
  );
  return noTip ? b : <Tooltip text={label} end={tipEnd}>{b}</Tooltip>;
}

export function IconLink({ icon, label, size, framed, tipEnd, noTip, href, className, disabled, ...rest }: IconLook & { href: string; disabled?: boolean; /** false: the page stays where it is scrolled. */ scroll?: boolean } & Omit<ComponentProps<"a">, "href" | "children">) {
  const cls = iconCls({ size, framed }, className);
  if (disabled) return <span role="link" aria-disabled="true" aria-label={label} className={cls}><Icon name={icon} /></span>;
  const a = (
    <Link href={href} aria-label={label} className={cls} {...rest}>
      <Icon name={icon} />
    </Link>
  );
  return noTip ? a : <Tooltip text={label} end={tipEnd}>{a}</Tooltip>;
}

/** The name of an icon button on hover and focus. Never the only place where something is said. */
export function Tooltip({ text, end, children }: { text: string; end?: boolean; children: ReactNode }) {
  return <span className={cx("k-tip", end && "k-tip--end")} data-tip={text}>{children}</span>;
}

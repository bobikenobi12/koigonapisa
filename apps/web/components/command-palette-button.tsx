// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore, type ComponentType } from "react";
import { plainClick } from "./search/search-frame";
import { Kbd } from "./ui/a11y";
import { Icon } from "./ui/icon";
import type { PaletteLabels, PaletteProps } from "./command-palette";

const never = () => () => {};
const isMac = () => /Mac|iPhone|iPad/.test(navigator.platform);

/**
 * The search button in the top bar and the ⌘K / Ctrl+K / „/“ shortcut. Without JavaScript, in a new
 * tab, or when the dialog's code does not arrive, it is a link to /tarsene. The code loads on the
 * first open (or when the button is pointed at), so no page pays for it up front.
 */
export function PaletteButton({ places, labels }: { places: { href: string; label: string }[]; labels: PaletteLabels }) {
  const [Palette, setPalette] = useState<ComponentType<PaletteProps> | null>(null);
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLAnchorElement>(null);
  // the server does not know the keyboard
  const mac = useSyncExternalStore(never, isMac, () => false);
  // the shortcut is said once it works, not before the page has woken up
  const awake = useSyncExternalStore(never, () => true, () => false);

  const load = () => import("./command-palette").then((m) => setPalette(() => m.CommandPalette));
  const show = () => {
    setOpen(true);
    // a whole load: the code is missing because the site has a newer version, or the network has gone
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    if (!Palette) load().catch(() => window.location.assign("/tarsene"));
  };
  const early = () => {
    if (!Palette) load().catch(() => {});
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName));
      const shortcut = (e.key.toLowerCase() === "k" || e.code === "KeyK") && (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey;
      if (shortcut || (e.key === "/" && !typing && !e.metaKey && !e.ctrlKey && !e.altKey)) {
        // another dialog is open: it keeps the keyboard
        if (document.querySelector("dialog[open]:modal")) return;
        e.preventDefault();
        show();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  return (
    <>
      <Link
        ref={button}
        prefetch={false}
        href="/tarsene"
        onPointerEnter={early}
        onFocus={early}
        onClick={(e) => {
          if (!plainClick(e)) return;
          e.preventDefault();
          show();
        }}
        aria-haspopup="dialog"
        aria-keyshortcuts={awake ? "Meta+K Control+K /" : undefined}
        aria-busy={(open && !Palette) || undefined}
        data-testid="search-open"
        className="k-find"
      >
        <Icon name="search" />
        <span>{labels.open}</span>
        <Kbd>{mac ? "⌘K" : "Ctrl K"}</Kbd>
      </Link>
      {open && Palette ? (
        <Palette
          places={places}
          labels={labels}
          onClose={() => {
            setOpen(false);
            button.current?.focus();
          }}
        />
      ) : null}
    </>
  );
}

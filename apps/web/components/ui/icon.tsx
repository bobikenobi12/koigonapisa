// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { cx } from "./cx";

/**
 * The one set of pictures on the site: 24 px box, 1.8 line, round ends. States of a reference are
 * circles (`s-*`), tiers are diamonds (`t-*`); those are drawn only by StateMark and TierMark.
 * An icon is decoration beside a word (aria-hidden); a button with only an icon needs a `label`.
 */
const PATHS = {
  search: <><circle cx="11" cy="11" r="6.5" /><path d="m16 16 5 5" /></>,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  check: <path d="m5 12.5 4.500 4.500L19 7" />,
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  right: <path d="m9 5 7 7-7 7" />,
  left: <path d="m15 5-7 7 7 7" />,
  down: <path d="m5 9 7 7 7-7" />,
  up: <path d="m5 15 7-7 7 7" />,
  arrow: <path d="M4 12h15m-6-6 6 6-6 6" />,
  out: <path d="M7 17 17 7M9 7h8v8" />,
  play: <path d="M7 4.500v15l12-7.500z" fill="currentColor" />,
  pause: <path d="M8 5v14M16 5v14" strokeWidth="3" />,
  copy: <><rect x="8.500" y="8.500" width="12" height="12" rx="1.500" /><path d="M15.500 8.500v-5h-12v12h5" /></>,
  share: <path d="M12 15V3.500m-4 4 4-4 4 4M5 12v8.500h14V12" />,
  download: <path d="M12 3.500V15m-4-4 4 4 4-4M5 17v3.500h14V17" />,
  print: <path d="M7 9V3.500h10V9M7 17H3.500V9h17v8H17M7 14h10v6.500H7z" />,
  refresh: <path d="M20 12a8 8 0 1 1-2.400-5.700M20 3.500v4.500h-4.500" />,
  user: <><circle cx="12" cy="8.500" r="4" /><path d="M4 20.500c1.400-4 4.400-5.500 8-5.500s6.600 1.500 8 5.500" /></>,
  seal: <><path d="m12 2.500 8 3v6c0 5-3.500 8.500-8 10-4.500-1.500-8-5-8-10v-6z" /><path d="m8.500 11.800 2.500 2.400 4.500-4.800" /></>,
  doc: <path d="M5.500 2.500h9l4 4v15h-13zM9 11h6m-6 4h6" />,
  book: <path d="M4 4.500c3-1 6-.700 8 1 2-1.700 5-2 8-1v14c-3-1-6-.700-8 1-2-1.700-5-2-8-1zM12 5.500v14" />,
  quote: <path d="M5 6.500h14M5 12h14M5 17.500h8" />,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5.300l3.300 2" /></>,
  calendar: <path d="M4 5.500h16v15H4zM4 10h16M8 3v4m8-4v4" />,
  filter: <path d="M4 6h16M7 12h10m-7 6h4" />,
  proof: <><rect x="3.500" y="3.500" width="17" height="17" rx="1.500" /><path d="m8 12.300 2.800 2.700L16 9.500" /></>,
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v5.500M12 7.700v.1" /></>,
  warn: <><path d="M12 3.500 22 20.500H2z" /><path d="M12 10v5m0 2.600v.1" /></>,
  offline: <path d="M3 9.500a13 13 0 0 1 18 0M6.500 13.500a8 8 0 0 1 11 0M12 18v.1M3.500 3.500l17 17" />,
  bin: <path d="M4.500 6.500h15M9 6.500v-3h6v3M6.500 6.500l1 14h9l1-14M10 10.500v6m4-6v6" />,
  heart: <path d="M12 20 4.500 12.500a4.800 4.800 0 0 1 7.500-6 4.800 4.800 0 0 1 7.500 6z" />,
  moon: <path d="M20 14.500A8.500 8.500 0 0 1 9.500 4a8.500 8.500 0 1 0 10.500 10.500z" />,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2.500v2.500m0 14v2.500M2.500 12H5m14 0h2.500M5.300 5.300 7 7m10 10 1.700 1.700m0-13.400L17 7M7 17l-1.700 1.700" /></>,
  "sort-up": <path d="M12 19V5m-5 5 5-5 5 5" />,
  "sort-down": <path d="M12 5v14m-5-5 5 5 5-5" />,

  "s-live": <><circle cx="12" cy="12" r="9" /><path d="m8 12.300 2.800 2.700L16 9.500" /></>,
  "s-repealed": <><circle cx="12" cy="12" r="9" /><path d="M7 12h10" /></>,
  "s-absent": <circle cx="12" cy="12" r="9" strokeDasharray="3.600 3.470" />,
  "s-never": <><circle cx="12" cy="12" r="9" strokeDasharray="3.600 3.470" /><path d="m9 9 6 6m0-6-6 6" /></>,
  "s-voided": <><circle cx="12" cy="12" r="9" /><path d="m8.500 8.500 7 7m0-7-7 7" /></>,
  "s-moved": <><circle cx="12" cy="12" r="9" /><path d="M8 15.500V12a2 2 0 0 1 2-2h6m-2.500-2.700L16.200 10l-2.700 2.700" /></>,
  "s-ambiguous": <><circle cx="12" cy="12" r="9" /><path d="M8.500 10h7m-7 4h7" /></>,
  "s-pending": <><circle cx="12" cy="12" r="9" /><path d="M12 7v5.300l3.300 2" /></>,
  "s-unknown": <><circle cx="12" cy="12" r="9" /><path d="M9.500 9.700a2.500 2.500 0 1 1 3.600 2.300c-.8.400-1.100.900-1.100 1.700M12 16.700v.1" /></>,

  "t-proven": <><path d="M12 2.500 21.500 12 12 21.500 2.500 12z" fill="currentColor" /><path d="m8.300 12.200 2.600 2.500 4.700-5" stroke="var(--paper)" strokeWidth="2" /></>,
  "t-probable": <><path d="M12 2.500 21.500 12 12 21.500 2.500 12z" /><path d="M12 2.500v19L2.500 12z" fill="currentColor" /></>,
  "t-signal": <path d="M12 2.500 21.500 12 12 21.500 2.500 12z" strokeDasharray="3.200 2.600" />,
} as const;

export type IconName = keyof typeof PATHS;
export const ICON_NAMES = Object.keys(PATHS) as IconName[];

export function Icon({ name, className }: { name: IconName; className?: string }) {
  return (
    <svg className={cx("k-i", className)} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      {PATHS[name]}
    </svg>
  );
}

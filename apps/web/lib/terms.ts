// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/** /usloviya: data published up to this day is CC0 for good; what came later is not offered for reuse. */
export const CC0_UNTIL = "2026-12-29";
/** The day /usloviya and /poveritelnost are from. */
export const TERMS_FROM = "2026-12-30";

/** The day they are from as shown: with subscriptions they say more, from the day those are taken (lib/billing.ts). */
export const termsFrom = (billing: string | undefined): string => (billing && billing > TERMS_FROM ? billing : TERMS_FROM);

// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/** /usloviya: data published up to this day is CC0 for good; what came later is not offered for reuse. */
export const CC0_UNTIL = "2026-12-29";
/** The day /usloviya and /poveritelnost are from. */
export const TERMS_FROM = "2026-12-30";

/** /poveritelnost names what each add-in reads since this day. */
export const PRIVACY_FROM = "2027-01-02";

/** The day they are from as shown: they say more from the day subscriptions are taken (lib/billing.ts) and from the day sign-up opens (lib/signup.ts). */
export const termsFrom = (...later: (string | undefined)[]): string => [TERMS_FROM, ...later].reduce<string>((a, b) => (b && b > a ? b : a), TERMS_FROM);

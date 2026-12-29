// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { REPO_URL } from "./format";

/** /usloviya: what was published up to this day is CC0 for good; what came later has the terms of that page. */
export const CC0_UNTIL = "2026-12-28";
/** The day the terms are from. */
export const TERMS_FROM = "2026-12-29";

/** The last data given under CC0. Fixed: a later export is not offered here. */
export const CC0_EXPORT = { url: `${REPO_URL}/releases/download/export-2026-12-28-52294774896/koigonapisa-export.tar.gz`, asOf: "2026-12-28", bytes: 85_907_695 };
export const CC0_RELEASE = { url: `${REPO_URL}/releases/tag/data-v2026.12.15`, asOf: "2026-12-14" };

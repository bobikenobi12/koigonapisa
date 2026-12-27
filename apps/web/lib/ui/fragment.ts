// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/** What stands after # in the address, as text; a malformed escape („#%“, „#50%“) names nothing on a page. */
export function fragment(hash: string = window.location.hash): string {
  try {
    return decodeURIComponent(hash.slice(1));
  } catch {
    return "";
  }
}

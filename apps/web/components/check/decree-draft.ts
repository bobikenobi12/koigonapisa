// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * What the reader has put in the decree field, kept while the tab is open: it comes back after the
 * printable report or the other tab, and moves over when it was pasted into the citation field. Only
 * in memory: never in the address, in storage or in a request. Touched only by event handlers and
 * components in the browser, so nothing of it exists on the server.
 */
let text = "";

export const decreeDraft = {
  get: () => text,
  put: (value: string) => {
    text = value;
  },
};

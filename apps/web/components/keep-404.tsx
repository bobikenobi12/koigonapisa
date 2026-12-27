// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { Component, type ReactNode } from "react";

/**
 * Keeps a page's own words on the screen of a 404. The server sends them with status 404; in the
 * browser `notFound()` is thrown again, and without this the site's general 404 would replace them.
 */
export class Keep404 extends Component<{ page: ReactNode; children: ReactNode }, { gone: boolean }> {
  state = { gone: false };

  static getDerivedStateFromError(error: unknown) {
    if (String((error as { digest?: unknown } | null)?.digest ?? "").endsWith(";404")) return { gone: true };
    throw error;
  }

  render() {
    return this.state.gone ? this.props.page : this.props.children;
  }
}

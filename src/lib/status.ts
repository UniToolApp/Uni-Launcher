/** Pure helpers: which release to offer and what state an app is in. No React, no Tauri. */
import { cmpVersion } from "@blueprint/updater/version";
import type { Release } from "@blueprint/updater/updater";

/** What the Windows registry reports for an installed app (see src-tauri/src/apps.rs). */
export interface Installed {
  product: string;
  version: string;
  location: string;
  exe: string;
  uninstall: string;
}

export type AppStatus = "loading" | "error" | "unavailable" | "notInstalled" | "installed" | "update";

/** The newest release that has a Windows installer. */
export function latestInstallable(releases: Release[]): Release | null {
  return [...releases].filter((r) => r.installer).sort((a, b) => cmpVersion(b.version, a.version))[0] ?? null;
}

export function appStatus(o: { loading: boolean; error: boolean; latest: Release | null; installed: Installed | null }): AppStatus {
  if (o.installed) {
    if (o.latest && cmpVersion(o.latest.version, o.installed.version) > 0) return "update";
    return "installed";
  }
  if (o.loading) return "loading";
  if (o.error) return "error";
  return o.latest ? "notInstalled" : "unavailable";
}

/** Percent 0–100 for a progress bar; 0 when the total is unknown. */
export function percent(received: number, total: number) {
  return total > 0 ? Math.min(100, Math.round((received / total) * 100)) : 0;
}

/** Case- and diacritic-insensitive match on every given text, for the search box. */
export function matches(query: string, ...texts: (string | undefined)[]) {
  const norm = (s: string) =>
    s
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[ً-ٰٟـ]/g, "") // Arabic harakat and tatweel
      .replace(/[أإآ]/g, "ا")
      .replace(/ة/g, "ه")
      .replace(/ى/g, "ي");
  const q = norm(query.trim());
  if (!q) return true;
  return texts.some((t) => t && norm(t).includes(q));
}

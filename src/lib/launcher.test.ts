import { describe, expect, it } from "vitest";
import type { Release } from "@blueprint/updater/updater";
import { BUILTIN_CATALOG, mergeCatalog, parseCatalog, parseEntry } from "./catalog";
import { appStatus, latestInstallable, matches, percent, type Installed } from "./status";

const rel = (version: string, installer = true): Release => ({
  version,
  name: `v${version}`,
  notes: "",
  publishedAt: "2026-01-01T00:00:00Z",
  url: `https://github.com/o/r/releases/tag/v${version}`,
  installer: installer ? { name: `App_${version}_x64-setup.exe`, url: "https://github.com/x", size: 10 } : null,
  sumsUrl: "https://github.com/sums",
});
const inst = (version: string): Installed => ({ product: "App", version, location: "", exe: "", uninstall: "" });

describe("catalog", () => {
  it("built-in apps have unique ids and valid repos", () => {
    const ids = BUILTIN_CATALOG.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const a of BUILTIN_CATALOG) expect(parseEntry(a)).not.toBeNull();
  });

  it("drops malformed or unsafe entries", () => {
    expect(parseEntry({ id: "../x", repo: "o/r", product: "X" })).toBeNull();
    expect(parseEntry({ id: "x", repo: "o/r/../../y", product: "X" })).toBeNull();
    expect(parseEntry({ id: "x", repo: "o/r" })).toBeNull();
    expect(parseEntry({ id: "x", repo: "o/r", product: "X", icon: "https://evil.example/i.png" })?.icon).toBeUndefined();
  });

  it("accepts a plain string name and an { apps } wrapper", () => {
    const list = parseCatalog(JSON.stringify({ apps: [{ id: "new", repo: "o/new", product: "New", name: "New App" }] }));
    expect(list).toHaveLength(1);
    expect(list[0].name).toEqual({ ar: "New App", en: "New App" });
  });

  it("merges: remote overrides by id, keeps built-in extras, hides hidden apps", () => {
    const remote = parseCatalog(JSON.stringify([
      { id: "new", repo: "o/new", product: "New" },
      { id: "uniomr", repo: "UniToolApp/UniOMR", product: "UniOMR", name: { ar: "س", en: "S" } },
      { id: "unistaff", repo: "UniToolApp/Unistaff", product: "UniStaff", hidden: true },
    ]));
    const merged = mergeCatalog(BUILTIN_CATALOG, remote);
    expect(merged.map((a) => a.id)).toEqual(["new", "uniomr", "uniarchive"]);
    expect(merged[1].name.en).toBe("S");
    expect(merged[1].icon).toBe(BUILTIN_CATALOG.find((a) => a.id === "uniomr")!.icon);
  });
});

describe("status", () => {
  it("picks the newest release that has an installer", () => {
    expect(latestInstallable([rel("1.2.0"), rel("1.10.0"), rel("2.0.0", false)])?.version).toBe("1.10.0");
    expect(latestInstallable([rel("1.0.0", false)])).toBeNull();
  });

  it("derives the app state", () => {
    const base = { loading: false, error: false };
    expect(appStatus({ ...base, latest: rel("1.2.0"), installed: null })).toBe("notInstalled");
    expect(appStatus({ ...base, latest: rel("1.2.0"), installed: inst("1.1.9") })).toBe("update");
    expect(appStatus({ ...base, latest: rel("1.2.0"), installed: inst("1.2.0") })).toBe("installed");
    expect(appStatus({ ...base, latest: null, installed: inst("1.0.0") })).toBe("installed");
    expect(appStatus({ ...base, latest: null, installed: null })).toBe("unavailable");
    expect(appStatus({ loading: true, error: false, latest: null, installed: null })).toBe("loading");
    expect(appStatus({ loading: false, error: true, latest: null, installed: null })).toBe("error");
  });

  it("percent handles unknown totals", () => {
    expect(percent(50, 200)).toBe(25);
    expect(percent(5, 0)).toBe(0);
    expect(percent(300, 200)).toBe(100);
  });

  it("search ignores case, harakat and hamza forms", () => {
    expect(matches("أرشيف", "الارشيف الجامعي")).toBe(true);
    expect(matches("omr", "UniOMR")).toBe(true);
    expect(matches("payroll", "UniArchive")).toBe(false);
    expect(matches("  ", "anything")).toBe(true);
  });
});

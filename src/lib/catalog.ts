/**
 * The list of the organisation's apps. A built-in copy ships with the launcher, and a newer list is
 * read from GitHub when the launcher starts, so a new app can be added without a launcher release.
 * No React here: the store and the tests use it directly.
 */

export interface Localized {
  ar: string;
  en: string;
}

export interface CatalogApp {
  /** Short ASCII id, also the download folder name. */
  id: string;
  /** GitHub "owner/name" whose Releases hold the Windows installer and SHA256SUMS.txt. */
  repo: string;
  /** `productName` from the app's tauri.conf.json: the name Windows lists under "Apps & features". */
  product: string;
  name: Localized;
  description: Localized;
  category?: Localized;
  /** https image (PNG or SVG) shown as the app's tile. A letter tile is drawn when it is missing. */
  icon?: string;
  /** Hidden apps stay in the catalog but are not listed (for example while they are in testing). */
  hidden?: boolean;
}

/** Where the shared catalog lives. The .github repository is public, so no token is needed. */
export const CATALOG_URL = "https://raw.githubusercontent.com/UniToolApp/.github/main/launcher/catalog.json";

const raw = (repo: string, path: string) => `https://raw.githubusercontent.com/${repo}/HEAD/${path}`;

export const BUILTIN_CATALOG: CatalogApp[] = [
  {
    id: "uniarchive",
    repo: "UniToolApp/UniArchive",
    product: "UniArchive",
    name: { ar: "الأرشيف الجامعي", en: "UniArchive" },
    description: {
      ar: "أرشيف رقمي للكتب الواردة والصادرة والأوامر الجامعية والتعاميم مع مسحها الضوئي والبحث داخل النص.",
      en: "The university's digital archive of letters, orders and circulars with their scans, searchable even inside the scanned page.",
    },
    category: { ar: "الأرشفة", en: "Records" },
    icon: raw("UniToolApp/UniArchive", "src-tauri/icons/128x128.png"),
  },
  {
    id: "uniomr",
    repo: "UniToolApp/UniOMR",
    product: "UniOMR",
    name: { ar: "التصحيح الآلي", en: "UniOMR" },
    description: {
      ar: "صمّم ورقة الإجابة واطبعها وامسح أوراق الطلبة واحصل على الدرجات والإحصاءات والتقارير خلال دقائق.",
      en: "Design, print, scan and grade bubble sheets, with marks, statistics and reports in minutes. Works offline.",
    },
    category: { ar: "الامتحانات", en: "Exams" },
    icon: raw("UniToolApp/UniOMR", "app/src-tauri/icons/128x128.png"),
  },
  {
    id: "unistaff",
    repo: "UniToolApp/Unistaff",
    product: "UniStaff",
    name: { ar: "شؤون الموظفين", en: "UniStaff" },
    description: {
      ar: "إدارة القسم: ملفات الموظفين والكتب الرسمية والإجازات والرواتب والتقارير على حاسوب واحد.",
      en: "Department administration: employees, official documents, leave, payroll and reports on one computer.",
    },
    category: { ar: "الموارد البشرية", en: "Staff" },
    icon: raw("UniToolApp/Unistaff", "app/src-tauri/icons/128x128.png"),
  },
];

const ID = /^[A-Za-z0-9_-]{1,64}$/;
const REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

function localized(v: unknown): Localized | null {
  if (typeof v === "string" && v.trim()) return { ar: v, en: v };
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    const ar = typeof o.ar === "string" ? o.ar : "";
    const en = typeof o.en === "string" ? o.en : "";
    if (ar || en) return { ar: ar || en, en: en || ar };
  }
  return null;
}

/** Read one entry of a remote catalog. Anything malformed is dropped rather than trusted. */
export function parseEntry(v: unknown): CatalogApp | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (typeof o.id !== "string" || !ID.test(o.id)) return null;
  if (typeof o.repo !== "string" || !REPO.test(o.repo) || o.repo.includes("..")) return null;
  if (typeof o.product !== "string" || !o.product.trim()) return null;
  const name = localized(o.name) ?? { ar: o.product, en: o.product };
  const icon = typeof o.icon === "string" && o.icon.startsWith("https://raw.githubusercontent.com/") ? o.icon : undefined;
  return {
    id: o.id,
    repo: o.repo,
    product: o.product.trim(),
    name,
    description: localized(o.description) ?? { ar: "", en: "" },
    category: localized(o.category) ?? undefined,
    icon,
    hidden: o.hidden === true,
  };
}

/** Parse catalog JSON: either an array of apps or `{ "apps": [...] }`. */
export function parseCatalog(text: string): CatalogApp[] {
  const data = JSON.parse(text) as unknown;
  const list = Array.isArray(data) ? data : (data as { apps?: unknown })?.apps;
  if (!Array.isArray(list)) throw new Error("catalog: no app list");
  return list.map(parseEntry).filter((x): x is CatalogApp => x !== null);
}

/** Remote entries replace built-in ones with the same id; new ids are added; order follows the remote list. */
export function mergeCatalog(builtin: CatalogApp[], remote: CatalogApp[]): CatalogApp[] {
  const byId = new Map(builtin.map((a) => [a.id, a]));
  const out: CatalogApp[] = [];
  for (const r of remote) {
    out.push({ ...byId.get(r.id), ...r, icon: r.icon ?? byId.get(r.id)?.icon });
    byId.delete(r.id);
  }
  return [...out, ...byId.values()].filter((a) => !a.hidden);
}

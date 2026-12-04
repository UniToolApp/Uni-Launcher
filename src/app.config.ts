// The ONLY place an app states its identity. Import this file first in main.tsx.
import { configureKit } from "@blueprint/shared/config";
import pkg from "../package.json" with { type: "json" };
import "./messages";

configureKit({
  appName: { ar: "مشغّل التطبيقات", en: "Uni Launcher" },
  appVersion: pkg.version,
  storagePrefix: "unilauncher.", // unique per app, so two apps on one machine never share settings
  repo: "UniToolApp/Uni-Launcher", // the launcher updates itself from here (the repository must be public)
  exportFolder: "UniLauncher",
  autoUpdateCheck: true,
});

import "./app.config";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { applyCurrent } from "@blueprint/settings/prefs";
import { hideSplash } from "@blueprint/shared/lifecycle";
import { scheduleAutoCheck } from "@blueprint/updater/updater";
import { App } from "./App";

applyCurrent(false);
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
hideSplash();
scheduleAutoCheck();

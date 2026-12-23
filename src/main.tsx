import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { App } from "./App";
import { Mini } from "./Mini";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {getCurrentWebviewWindow().label === "mini" ? <Mini /> : <App />}
  </StrictMode>,
);

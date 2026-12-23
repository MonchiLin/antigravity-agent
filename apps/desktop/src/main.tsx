import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { App } from "./App";
import { Mini } from "./Mini";
import { Panel } from "./Panel";
import "./styles.css";

const { label } = getCurrentWebviewWindow();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {label === "mini" ? <Mini /> : label === "panel" ? <Panel /> : <App />}
  </StrictMode>,
);

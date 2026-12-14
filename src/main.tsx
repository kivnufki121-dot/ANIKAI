import React, { useEffect } from "react";
import { createRoot } from "react-dom/client";
import Hls from "hls.js";
import dashScript from "../node_modules/dashjs/dist/modern/umd/dash.all.min.js?url";
import layout from "./layout.html?raw";
import { mountController } from "./controller.js";
import "./style.css";

declare global {
  interface Window {
    Hls: typeof Hls;
    __anikaiDashURL?: string;
    anikai?: { load: () => Promise<Record<string, unknown>> };
    __anikaiData?: Record<string, unknown>;
  }
}

window.Hls = Hls;
window.__anikaiDashURL = dashScript;
function App() {
  useEffect(() => {
    let active = true;
    async function boot() {
      try {
        window.__anikaiData = await window.anikai?.load();
      } catch (e) {
        console.warn("Хранилище недоступно", e);
      }
      if (active) mountController();
    }
    void boot();
    return () => {
      active = false;
    };
  }, []);
  return <div dangerouslySetInnerHTML={{ __html: layout }} />;
}
createRoot(document.getElementById("root")!).render(<App />);

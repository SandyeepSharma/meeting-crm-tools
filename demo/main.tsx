import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../src/index.css";
import App from "./App.tsx";

// Wispr CRM: AI actions return scripted results in the demo (see wispr/ai/demoAi.ts).
(window as any).__WISPR_DEMO__ = true;

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

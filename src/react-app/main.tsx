import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import { DashboardPreview } from "./design/DashboardPreview.tsx";
import "./index.css";

const isDashboardPreview =
  typeof window !== "undefined" &&
  (window.location.pathname === "/preview" ||
    new URLSearchParams(window.location.search).get("preview") === "dashboard");

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {isDashboardPreview ? <DashboardPreview /> : <App />}
  </StrictMode>,
);

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./design/base.css";
import { Empty } from "./design/Surface.tsx";

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <main>
      <h1>Sweetroll</h1>
      <Empty title="Nothing to see yet" />
    </main>
  </StrictMode>,
);

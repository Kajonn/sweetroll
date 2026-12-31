import { App } from "./shell/App.tsx";
import { loadScreen } from "./shell/screens.ts";
import { start } from "./start.tsx";

// A screen that is there when the first one is drawn needs no "loading" before it.
void loadScreen(location.pathname).then(() => start(<App />));

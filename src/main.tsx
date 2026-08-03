import { createRoot } from "react-dom/client";
import { ConvexProvider, ConvexReactClient } from "convex/react";
import { App } from "./App";
import "./styles.css";

const root = createRoot(document.getElementById("root")!);
const convexUrl = import.meta.env.VITE_CONVEX_URL;

if (!convexUrl) {
  root.render(
    <main className="setup-screen">
      <p className="eyebrow">Backend setup needed</p>
      <h1>Mosslight Terrace</h1>
      <p>
        Run <code>bun run dev</code> to provision the local Convex backend and start the game.
      </p>
    </main>,
  );
} else {
  const convex = new ConvexReactClient(convexUrl);
  root.render(
    <ConvexProvider client={convex}>
      <App />
    </ConvexProvider>,
  );
}

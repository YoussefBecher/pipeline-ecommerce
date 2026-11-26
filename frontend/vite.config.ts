import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// En developpement local (npm run dev), les appels /api sont envoyes a l'API Docker.
export default defineConfig({
  plugins: [react()],
  server: { proxy: { "/api": "http://localhost:8001" } },
});

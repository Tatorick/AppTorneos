import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      manifest: {
        name: "Cancha — Torneos de Voleibol",
        short_name: "Cancha",
        description: "Organización, programación y mesa de control de torneos de voleibol.",
        theme_color: "#1a4035",
        background_color: "#f3f5f2",
        display: "standalone",
        lang: "es",
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,ico,png,svg}"],
      },
    }),
  ],
});

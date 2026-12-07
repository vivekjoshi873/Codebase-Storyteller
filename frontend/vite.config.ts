import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  server: {
    watch: {
      // Docker on Windows does not emit native file events into the container.
      usePolling: true,
      interval: 300,
    },
    proxy: {
      "/api": {
        target:
          process.env.VITE_API_URL ??
          process.env.VITE_PROXY_TARGET ??
          "http://localhost:8000",
        changeOrigin: true,
      },
    },
  },
});

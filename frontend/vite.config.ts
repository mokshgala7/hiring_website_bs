import { defineConfig } from "vite";
export default defineConfig({
  server: {
    host: "localhost",
    port: Number(process.env.HIRING_UI_PORT || 5174),
    strictPort: true,
    proxy: { "/api": process.env.HIRING_API_ORIGIN || "http://127.0.0.1:8174" },
    headers: { "Referrer-Policy": "no-referrer", "Cache-Control": "no-store" },
  },
});

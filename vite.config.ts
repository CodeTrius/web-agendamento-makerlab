import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// O plugin da Cloudflare sobe o Worker no Miniflare durante o `vite dev`, com
// um D1 local de verdade. Isso importa: o motor de agendamento depende de
// semantica de SQL (INSERT ... WHERE NOT EXISTS) que um mock nao reproduz.
export default defineConfig({
  plugins: [react(), cloudflare()],
});

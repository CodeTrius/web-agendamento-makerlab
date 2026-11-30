import { handleApiRequest } from "../server/api.ts";

/**
 * Entrada do Worker.
 *
 * Só a API passa por aqui: o `run_worker_first: ["/api/*"]` do wrangler.jsonc
 * garante isso. Sem essa configuração, o `not_found_handling` de SPA responderia
 * `index.html` para qualquer caminho — inclusive `/api/...` — e a API nunca
 * seria alcançada.
 */
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname.startsWith("/api/")) {
      return handleApiRequest(request, env);
    }

    // Fora de `/api/*` o roteamento de assets deveria ter atendido antes de
    // chegar aqui. Responder explicitamente evita um erro silencioso caso a
    // configuração de assets mude.
    return new Response("Not found", {
      status: 404,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  },
};

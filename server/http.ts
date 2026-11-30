/** Utilitários de requisição e resposta, e o roteador mínimo da API. */

const MAX_BODY_BYTES = 64 * 1024;

export function json(payload: unknown, status = 200, headers: HeadersInit = {}) {
  return Response.json(payload, {
    status,
    headers: { "Cache-Control": "no-store", ...headers },
  });
}

/** Erro com `code` estável para o cliente decidir o que fazer. */
export function fail(code: string, message: string, status = 400) {
  return json({ error: message, code }, status);
}

/**
 * Os campos são declarados e atribuídos explicitamente, sem `readonly` no
 * parâmetro: o Node executa TypeScript apagando tipos, sem transformar código,
 * e propriedade de parâmetro exigiria transformação — os testes não rodariam.
 */
export class HttpError extends Error {
  code: string;
  status: number;

  constructor(code: string, message: string, status = 400) {
    super(message);
    this.name = "HttpError";
    this.code = code;
    this.status = status;
  }
}

/**
 * Corpo JSON com teto de tamanho. O limite é conferido antes e depois de ler:
 * `content-length` pode vir ausente ou mentindo, então ele serve para recusar
 * cedo o caso honesto, e a medição real é que garante o teto.
 */
export async function readJson<T>(request: Request): Promise<T> {
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > MAX_BODY_BYTES) {
    throw new HttpError("payload-too-large", "Requisição muito grande.", 413);
  }
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES) {
    throw new HttpError("payload-too-large", "Requisição muito grande.", 413);
  }
  try {
    return JSON.parse(text || "{}") as T;
  } catch {
    throw new HttpError("invalid-json", "Corpo da requisição inválido.");
  }
}

/**
 * Recusa escrita vinda de outra origem. Combinado com o cookie `SameSite=Lax`,
 * cobre CSRF sem precisar de token: o Lax já impede o navegador de enviar o
 * cookie num POST cross-site, e esta checagem barra o resto.
 */
export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true; // Cliente não-navegador; o cookie não é enviado por engano.
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

/* ------------------------------ validação ------------------------------ */

export function requireString(
  value: unknown,
  field: string,
  options: { min?: number; max: number; trim?: boolean } = { max: 200 },
): string {
  if (typeof value !== "string") {
    throw new HttpError("invalid-field", `O campo ${field} é obrigatório.`);
  }
  const text = options.trim === false ? value : value.trim();
  const min = options.min ?? 1;
  if (text.length < min) {
    throw new HttpError("invalid-field", `Informe ${field}.`);
  }
  if (text.length > options.max) {
    throw new HttpError(
      "invalid-field",
      `O campo ${field} passa de ${options.max} caracteres.`,
    );
  }
  return text;
}

export function optionalString(
  value: unknown,
  field: string,
  max: number,
): string | null {
  if (value === null || value === undefined || value === "") return null;
  return requireString(value, field, { max });
}

export function requireInteger(
  value: unknown,
  field: string,
  options: { min: number; max: number },
): number {
  const parsed = typeof value === "string" ? Number(value) : value;
  if (typeof parsed !== "number" || !Number.isInteger(parsed)) {
    throw new HttpError("invalid-field", `O campo ${field} precisa ser um número inteiro.`);
  }
  if (parsed < options.min || parsed > options.max) {
    throw new HttpError(
      "invalid-field",
      `O campo ${field} precisa estar entre ${options.min} e ${options.max}.`,
    );
  }
  return parsed;
}

export function requireEnum<T extends string>(
  value: unknown,
  field: string,
  allowed: readonly T[],
): T {
  if (typeof value !== "string" || !allowed.includes(value as T)) {
    throw new HttpError(
      "invalid-field",
      `O campo ${field} aceita apenas: ${allowed.join(", ")}.`,
    );
  }
  return value as T;
}

/* ------------------------------- roteador ------------------------------- */

export type RouteMatch = {
  params: Record<string, string>;
};

/**
 * Casa um caminho contra um padrão com segmentos `:nome`. Roteador de dez
 * linhas em vez de uma dependência: a API tem poucas rotas e nenhuma delas
 * precisa de curinga ou regex.
 */
export function matchRoute(pattern: string, pathname: string): RouteMatch | null {
  const patternParts = pattern.split("/").filter(Boolean);
  const pathParts = pathname.split("/").filter(Boolean);
  if (patternParts.length !== pathParts.length) return null;

  const params: Record<string, string> = {};
  for (let index = 0; index < patternParts.length; index += 1) {
    const expected = patternParts[index];
    const actual = pathParts[index];
    if (expected.startsWith(":")) {
      if (!actual) return null;
      params[expected.slice(1)] = decodeURIComponent(actual);
      continue;
    }
    if (expected !== actual) return null;
  }
  return { params };
}

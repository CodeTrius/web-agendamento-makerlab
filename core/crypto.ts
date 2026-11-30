/**
 * Senha, token de sessão e identificadores. Usa só WebCrypto, que existe tanto
 * no Worker quanto no Node — é por isso que os testes conseguem exercitar o
 * mesmo código de hash que roda em produção, sem stub.
 */

/**
 * Iterações do PBKDF2. O número fica gravado dentro do hash, então aumentá-lo
 * depois não invalida as senhas já cadastradas: cada verificação usa o valor
 * com que aquela senha foi gravada.
 *
 * 100 mil é um meio-termo consciente. O plano gratuito da Cloudflare corta o
 * Worker em 10 ms de CPU, e este custo fica na faixa de 10–20 ms — se o login
 * começar a estourar limite, baixe via `PBKDF2_ITERATIONS` ou use o plano pago.
 */
export const DEFAULT_PBKDF2_ITERATIONS = 100_000;

const SALT_BYTES = 16;
const KEY_BITS = 256;

const encoder = new TextEncoder();

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

async function deriveBits(
  password: string,
  salt: Uint8Array,
  iterations: number,
): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: salt as unknown as BufferSource,
      iterations,
      hash: "SHA-256",
    },
    key,
    KEY_BITS,
  );
  return new Uint8Array(bits);
}

/**
 * Comparação em tempo constante. Um `===` vazaria, pelo tempo de resposta,
 * quantos bytes iniciais o atacante já acertou.
 */
function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let index = 0; index < a.length; index += 1) diff |= a[index] ^ b[index];
  return diff === 0;
}

/** Devolve `pbkdf2$sha256$<iterações>$<salt b64>$<hash b64>`. */
export async function hashPassword(
  password: string,
  iterations: number = DEFAULT_PBKDF2_ITERATIONS,
): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const derived = await deriveBits(password, salt, iterations);
  return `pbkdf2$sha256$${iterations}$${toBase64(salt)}$${toBase64(derived)}`;
}

export async function verifyPassword(
  password: string,
  stored: string,
): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 5) return false;
  const [scheme, hash, iterationsRaw, saltRaw, expectedRaw] = parts;
  if (scheme !== "pbkdf2" || hash !== "sha256") return false;

  const iterations = Number(iterationsRaw);
  if (!Number.isInteger(iterations) || iterations < 1) return false;

  try {
    const derived = await deriveBits(password, fromBase64(saltRaw), iterations);
    return timingSafeEqual(derived, fromBase64(expectedRaw));
  } catch {
    // Hash malformado no banco não deve derrubar o login com exceção.
    return false;
  }
}

/** Token de sessão opaco. Vai para o cookie; só o hash é gravado. */
export function createSessionToken(): string {
  return toBase64(crypto.getRandomValues(new Uint8Array(32)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export function newId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "")}`;
}

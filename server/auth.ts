import {
  createSessionToken,
  hashPassword,
  sha256Hex,
  verifyPassword,
} from "../core/crypto.ts";
import type { SqlDatabase } from "../core/sql.ts";
import { HttpError } from "./http.ts";
import {
  createSession,
  createUser,
  deleteSession,
  findSessionUser,
  findUserByEmail,
  countLabUsers,
  touchLastLogin,
  type LabRecord,
  type UserRecord,
} from "./repository/accounts.ts";

/** Sessão por cookie, cadastro e login. */

export const SESSION_COOKIE = "makerlab_session";
const SESSION_DAYS = 30;
const SESSION_MS = SESSION_DAYS * 24 * 60 * 60 * 1000;

const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 128;

function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0) continue;
    if (part.slice(0, separator).trim() === name) {
      return decodeURIComponent(part.slice(separator + 1).trim());
    }
  }
  return null;
}

/**
 * `Secure` só entra em HTTPS: com ele ligado o navegador descarta o cookie em
 * `http://localhost`, e o desenvolvimento local ficaria sem login nenhum.
 */
function cookieAttributes(request: Request): string {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `Path=/; HttpOnly; SameSite=Lax${secure}`;
}

export function sessionCookieHeader(request: Request, token: string): string {
  const maxAge = Math.floor(SESSION_MS / 1000);
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; ${cookieAttributes(request)}; Max-Age=${maxAge}`;
}

export function clearSessionCookieHeader(request: Request): string {
  return `${SESSION_COOKIE}=; ${cookieAttributes(request)}; Max-Age=0`;
}

export async function resolveSessionUser(
  database: SqlDatabase,
  request: Request,
  now: number,
): Promise<UserRecord | null> {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token) return null;
  return findSessionUser(database, await sha256Hex(token), now);
}

export async function startSession(
  database: SqlDatabase,
  input: { userId: string; now: number },
): Promise<string> {
  const token = createSessionToken();
  await createSession(database, {
    userId: input.userId,
    tokenHash: await sha256Hex(token),
    expiresAt: input.now + SESSION_MS,
    now: input.now,
  });
  return token;
}

export async function endSession(
  database: SqlDatabase,
  request: Request,
): Promise<void> {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token) return;
  await deleteSession(database, await sha256Hex(token));
}

/* ------------------------- cadastro e validação ------------------------- */

const EMAIL_PATTERN = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

/**
 * Valida o e-mail contra os domínios do laboratório. Ele é a única barreira de
 * quem entra, então a lista vazia (que libera qualquer domínio) precisa ser uma
 * escolha explícita do administrador, e não o padrão da semente.
 */
export function assertAllowedEmail(email: string, lab: LabRecord): void {
  if (!EMAIL_PATTERN.test(email)) {
    throw new HttpError("invalid-email", "Informe um e-mail válido.");
  }
  if (lab.allowedEmailDomains.length === 0) return;

  const domain = email.slice(email.lastIndexOf("@") + 1);
  const allowed = lab.allowedEmailDomains.some(
    // Aceita subdomínio: `aluno.ifsc.edu.br` passa por `ifsc.edu.br`.
    (candidate) => domain === candidate || domain.endsWith(`.${candidate}`),
  );
  if (!allowed) {
    throw new HttpError(
      "email-domain",
      `Use o e-mail institucional (${lab.allowedEmailDomains.join(", ")}).`,
    );
  }
}

export function assertPasswordStrength(password: string): void {
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new HttpError(
      "weak-password",
      `A senha precisa ter pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`,
    );
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    throw new HttpError("weak-password", "A senha é longa demais.");
  }
  // Um dígito e uma letra barram "12345678" e "senhasenha" sem exigir um
  // símbolo que o aluno esquece na semana seguinte.
  if (!/[0-9]/.test(password) || !/[a-zA-Z]/.test(password)) {
    throw new HttpError(
      "weak-password",
      "A senha precisa misturar letras e números.",
    );
  }
}

export type RegisterInput = {
  lab: LabRecord;
  email: string;
  name: string;
  enrollment: string | null;
  password: string;
  bootstrapAdminEmail: string | null;
  iterations: number;
  now: number;
};

/**
 * Cadastro do aluno.
 *
 * O primeiro acesso do e-mail configurado em `BOOTSTRAP_ADMIN_EMAIL` sai como
 * admin. É o que resolve o problema do ovo e da galinha sem deixar uma senha
 * padrão no código: se ninguém configurar a variável, ninguém vira admin por
 * acidente.
 */
export async function registerUser(
  database: SqlDatabase,
  input: RegisterInput,
): Promise<{ status: "ok"; user: UserRecord } | { status: "email-taken" }> {
  const email = normalizeEmail(input.email);
  assertAllowedEmail(email, input.lab);
  assertPasswordStrength(input.password);

  const bootstrap = input.bootstrapAdminEmail
    ? normalizeEmail(input.bootstrapAdminEmail)
    : null;
  // A promoção só vale enquanto o laboratório não tem ninguém: depois disso o
  // papel se muda pelo painel, e a variável de ambiente deixa de ter efeito.
  const isFirstUser = (await countLabUsers(database, input.lab.id)) === 0;
  const role = bootstrap && email === bootstrap && isFirstUser ? "admin" : "student";

  return createUser(database, {
    labId: input.lab.id,
    email,
    name: input.name,
    enrollment: input.enrollment,
    passwordHash: await hashPassword(input.password, input.iterations),
    role,
    now: input.now,
  });
}

export type LoginOutcome =
  | { status: "ok"; user: UserRecord; token: string }
  | { status: "invalid" }
  | { status: "suspended" };

/**
 * Login.
 *
 * Senha errada e e-mail inexistente devolvem o mesmo `invalid`, de propósito:
 * distinguir os dois transformaria a tela de login num verificador de quais
 * e-mails têm conta no sistema.
 */
export async function login(
  database: SqlDatabase,
  input: { email: string; password: string; now: number },
): Promise<LoginOutcome> {
  const user = await findUserByEmail(database, normalizeEmail(input.email));
  if (!user) return { status: "invalid" };

  const matches = await verifyPassword(input.password, user.passwordHash);
  if (!matches) return { status: "invalid" };
  if (user.status !== "active") return { status: "suspended" };

  const token = await startSession(database, { userId: user.id, now: input.now });
  await touchLastLogin(database, user.id, input.now);
  return { status: "ok", user, token };
}

/** Papéis com acesso à operação do laboratório (agenda de todos, check-in). */
export function isStaff(user: UserRecord): boolean {
  return user.role === "operator" || user.role === "admin";
}

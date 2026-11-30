import { newId } from "../../core/crypto.ts";
import { selectOne, type SqlDatabase } from "../../core/sql.ts";
import type { LabInfo, SessionUser, UserRole, UserStatus } from "../../core/types.ts";

/**
 * Laboratórios, contas, sessões e capacitações. Escrito em SQL cru sobre
 * `SqlDatabase` para que os testes rodem no `node:sqlite` com o mesmo DDL que
 * o D1 recebe.
 */

type LabRowShape = {
  id: string;
  name: string;
  timezone: string;
  allowed_email_domains: string;
};

type UserRowShape = {
  id: string;
  lab_id: string;
  email: string;
  name: string;
  enrollment: string | null;
  password_hash: string;
  role: UserRole;
  status: UserStatus;
};

export type LabRecord = LabInfo & {
  allowedEmailDomains: string[];
};

export type UserRecord = SessionUser & {
  passwordHash: string;
};

function toLab(row: LabRowShape): LabRecord {
  return {
    id: row.id,
    name: row.name,
    timezone: row.timezone,
    allowedEmailDomains: row.allowed_email_domains
      .split(",")
      .map((domain) => domain.trim().toLowerCase())
      .filter(Boolean),
  };
}

function toUser(row: UserRowShape): UserRecord {
  return {
    id: row.id,
    labId: row.lab_id,
    email: row.email,
    name: row.name,
    enrollment: row.enrollment,
    role: row.role,
    status: row.status,
    passwordHash: row.password_hash,
  };
}

/**
 * Recorta o registro para o que pode sair na resposta. Monta o objeto campo a
 * campo em vez de remover o hash por espalhamento: assim, um campo sensível
 * acrescentado a `UserRecord` no futuro não vaza por esquecimento — ele
 * simplesmente não aparece aqui.
 */
export function publicUser(user: UserRecord): SessionUser {
  return {
    id: user.id,
    labId: user.labId,
    email: user.email,
    name: user.name,
    enrollment: user.enrollment,
    role: user.role,
    status: user.status,
  };
}

const LAB_COLUMNS = "id, name, timezone, allowed_email_domains";
const USER_COLUMNS =
  "id, lab_id, email, name, enrollment, password_hash, role, status";

/**
 * O laboratório corrente. A instalação tem um só, criado pela semente; a
 * consulta ordena por `created_at` para o resultado ser estável caso um segundo
 * seja cadastrado depois.
 */
export async function getPrimaryLab(
  database: SqlDatabase,
): Promise<LabRecord | null> {
  const row = await selectOne<LabRowShape>(database, {
    sql: `SELECT ${LAB_COLUMNS} FROM labs ORDER BY created_at ASC LIMIT 1`,
    params: [],
  });
  return row ? toLab(row) : null;
}

export async function findUserByEmail(
  database: SqlDatabase,
  email: string,
): Promise<UserRecord | null> {
  const row = await selectOne<UserRowShape>(database, {
    sql: `SELECT ${USER_COLUMNS} FROM users WHERE email = ? LIMIT 1`,
    params: [email.trim().toLowerCase()],
  });
  return row ? toUser(row) : null;
}

export async function getUserById(
  database: SqlDatabase,
  id: string,
): Promise<UserRecord | null> {
  const row = await selectOne<UserRowShape>(database, {
    sql: `SELECT ${USER_COLUMNS} FROM users WHERE id = ? LIMIT 1`,
    params: [id],
  });
  return row ? toUser(row) : null;
}

export async function countLabUsers(
  database: SqlDatabase,
  labId: string,
): Promise<number> {
  const row = await selectOne<{ total: number }>(database, {
    sql: `SELECT COUNT(*) AS total FROM users WHERE lab_id = ?`,
    params: [labId],
  });
  return row?.total ?? 0;
}

export type CreateUserInput = {
  labId: string;
  email: string;
  name: string;
  enrollment: string | null;
  passwordHash: string;
  role: UserRole;
  now: number;
};

/**
 * Cadastro. O `WHERE NOT EXISTS` faz o teste de e-mail duplicado dentro do
 * próprio INSERT: dois cadastros simultâneos com o mesmo e-mail não podem
 * ambos passar por uma consulta prévia e depois gravar.
 */
export async function createUser(
  database: SqlDatabase,
  input: CreateUserInput,
): Promise<{ status: "ok"; user: UserRecord } | { status: "email-taken" }> {
  const email = input.email.trim().toLowerCase();
  const id = newId("usr");

  const [result] = await database.batch([
    {
      sql: `
        INSERT INTO users (
          id, lab_id, email, name, enrollment, password_hash,
          role, status, created_at, updated_at, last_login_at
        )
        SELECT ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, NULL
        WHERE NOT EXISTS (SELECT 1 FROM users WHERE email = ?)
      `,
      params: [
        id,
        input.labId,
        email,
        input.name.trim(),
        input.enrollment?.trim() || null,
        input.passwordHash,
        input.role,
        input.now,
        input.now,
        email,
      ],
    },
  ]);

  if (result.rowsAffected === 0) return { status: "email-taken" };

  const user = await getUserById(database, id);
  if (!user) throw new Error("Usuário recém-criado não foi encontrado.");
  return { status: "ok", user };
}

export async function listLabUsers(
  database: SqlDatabase,
  labId: string,
): Promise<(SessionUser & { createdAt: number; lastLoginAt: number | null })[]> {
  const rows = await database.select<
    UserRowShape & { created_at: number; last_login_at: number | null }
  >({
    sql: `
      SELECT ${USER_COLUMNS}, created_at, last_login_at
      FROM users WHERE lab_id = ?
      ORDER BY name COLLATE NOCASE ASC
    `,
    params: [labId],
  });
  return rows.map((row) => ({
    ...publicUser(toUser(row)),
    createdAt: row.created_at,
    lastLoginAt: row.last_login_at,
  }));
}

export async function updateUserAccess(
  database: SqlDatabase,
  input: { userId: string; labId: string; role: UserRole; status: UserStatus; now: number },
): Promise<boolean> {
  const [result] = await database.batch([
    {
      sql: `
        UPDATE users SET role = ?, status = ?, updated_at = ?
        WHERE id = ? AND lab_id = ?
      `,
      params: [input.role, input.status, input.now, input.userId, input.labId],
    },
  ]);
  return result.rowsAffected > 0;
}

/* ------------------------------- sessões -------------------------------- */

export async function createSession(
  database: SqlDatabase,
  input: { userId: string; tokenHash: string; expiresAt: number; now: number },
): Promise<void> {
  await database.batch([
    {
      sql: `
        INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at)
        VALUES (?, ?, ?, ?, ?)
      `,
      params: [
        newId("ses"),
        input.userId,
        input.tokenHash,
        input.expiresAt,
        input.now,
      ],
    },
    // Aproveita a escrita para podar sessões vencidas. Sem isso a tabela só
    // cresce, já que logout não é o caminho mais comum de saída.
    { sql: `DELETE FROM sessions WHERE expires_at < ?`, params: [input.now] },
  ]);
}

/**
 * Resolve o cookie para o usuário. A expiração é conferida na consulta, e não
 * só na poda: uma sessão vencida nunca deve autenticar, mesmo que a linha
 * ainda exista.
 */
export async function findSessionUser(
  database: SqlDatabase,
  tokenHash: string,
  now: number,
): Promise<UserRecord | null> {
  const row = await selectOne<UserRowShape>(database, {
    sql: `
      SELECT ${USER_COLUMNS.split(", ").map((column) => `u.${column}`).join(", ")}
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ? AND s.expires_at > ?
      LIMIT 1
    `,
    params: [tokenHash, now],
  });
  if (!row) return null;
  const user = toUser(row);
  // Conta suspensa perde o acesso na hora, sem esperar a sessão vencer.
  return user.status === "active" ? user : null;
}

export async function deleteSession(
  database: SqlDatabase,
  tokenHash: string,
): Promise<void> {
  await database.batch([
    { sql: `DELETE FROM sessions WHERE token_hash = ?`, params: [tokenHash] },
  ]);
}

export async function touchLastLogin(
  database: SqlDatabase,
  userId: string,
  now: number,
): Promise<void> {
  await database.batch([
    {
      sql: `UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?`,
      params: [now, now, userId],
    },
  ]);
}

/* ----------------------------- capacitações ----------------------------- */

export async function hasActiveTraining(
  database: SqlDatabase,
  input: { equipmentId: string; userId: string; now: number },
): Promise<boolean> {
  const row = await selectOne<{ total: number }>(database, {
    sql: `
      SELECT COUNT(*) AS total FROM trainings
      WHERE equipment_id = ? AND user_id = ?
        AND revoked_at IS NULL
        AND (expires_at IS NULL OR expires_at > ?)
    `,
    params: [input.equipmentId, input.userId, input.now],
  });
  return (row?.total ?? 0) > 0;
}

/**
 * Máquinas em que o usuário está liberado. Devolve o conjunto de uma vez para a
 * listagem de equipamentos não fazer uma consulta por linha.
 */
export async function listActiveTrainingIds(
  database: SqlDatabase,
  input: { userId: string; now: number },
): Promise<Set<string>> {
  const rows = await database.select<{ equipment_id: string }>({
    sql: `
      SELECT equipment_id FROM trainings
      WHERE user_id = ? AND revoked_at IS NULL
        AND (expires_at IS NULL OR expires_at > ?)
    `,
    params: [input.userId, input.now],
  });
  return new Set(rows.map((row) => row.equipment_id));
}

export type TrainingRecord = {
  equipmentId: string;
  userId: string;
  userName: string;
  userEnrollment: string | null;
  grantedAt: number;
  expiresAt: number | null;
  revokedAt: number | null;
};

export async function listTrainings(
  database: SqlDatabase,
  input: { labId: string; equipmentId?: string },
): Promise<TrainingRecord[]> {
  const filterEquipment = input.equipmentId ? `AND t.equipment_id = ?` : "";
  const rows = await database.select<{
    equipment_id: string;
    user_id: string;
    user_name: string;
    user_enrollment: string | null;
    granted_at: number;
    expires_at: number | null;
    revoked_at: number | null;
  }>({
    sql: `
      SELECT t.equipment_id, t.user_id, u.name AS user_name,
             u.enrollment AS user_enrollment,
             t.granted_at, t.expires_at, t.revoked_at
      FROM trainings t
      JOIN users u ON u.id = t.user_id
      WHERE u.lab_id = ? ${filterEquipment}
      ORDER BY u.name COLLATE NOCASE ASC
    `,
    params: input.equipmentId ? [input.labId, input.equipmentId] : [input.labId],
  });
  return rows.map((row) => ({
    equipmentId: row.equipment_id,
    userId: row.user_id,
    userName: row.user_name,
    userEnrollment: row.user_enrollment,
    grantedAt: row.granted_at,
    expiresAt: row.expires_at,
    revokedAt: row.revoked_at,
  }));
}

/**
 * Concede ou reativa a capacitação. O `ON CONFLICT` existe porque revogar não
 * apaga a linha: reconceder precisa limpar `revoked_at` da linha que já está lá.
 */
export async function grantTraining(
  database: SqlDatabase,
  input: {
    equipmentId: string;
    userId: string;
    grantedBy: string;
    expiresAt: number | null;
    now: number;
  },
): Promise<void> {
  await database.batch([
    {
      sql: `
        INSERT INTO trainings (equipment_id, user_id, granted_by, granted_at, expires_at, revoked_at)
        VALUES (?, ?, ?, ?, ?, NULL)
        ON CONFLICT (equipment_id, user_id) DO UPDATE SET
          granted_by = excluded.granted_by,
          granted_at = excluded.granted_at,
          expires_at = excluded.expires_at,
          revoked_at = NULL
      `,
      params: [
        input.equipmentId,
        input.userId,
        input.grantedBy,
        input.now,
        input.expiresAt,
      ],
    },
  ]);
}

export async function revokeTraining(
  database: SqlDatabase,
  input: { equipmentId: string; userId: string; now: number },
): Promise<boolean> {
  const [result] = await database.batch([
    {
      sql: `
        UPDATE trainings SET revoked_at = ?
        WHERE equipment_id = ? AND user_id = ? AND revoked_at IS NULL
      `,
      params: [input.now, input.equipmentId, input.userId],
    },
  ]);
  return result.rowsAffected > 0;
}

import { newId } from "../../core/crypto.ts";
import { MINUTE_MS } from "../../core/time.ts";
import { selectOne, type SqlDatabase } from "../../core/sql.ts";
import type {
  EquipmentStats,
  StatsReport,
  UsageView,
  UserStats,
} from "../../core/types.ts";

/**
 * Uso real da máquina e os números que saem dele.
 *
 * A contagem que o laboratório quer ("quantas vezes o laser foi usado") sai
 * daqui, e não da tabela de reservas: reserva é intenção. Quem reservou e não
 * apareceu não pode entrar na conta de uso — mas precisa aparecer como falta,
 * que é o outro número útil para gerir a agenda.
 */

type UsageRowShape = {
  id: string;
  equipment_id: string;
  equipment_name: string;
  user_id: string;
  user_name: string;
  booking_id: string | null;
  checked_in_at: number;
  checked_out_at: number | null;
  duration_minutes: number | null;
  notes: string;
};

const USAGE_VIEW_SQL = `
  SELECT s.id, s.equipment_id, e.name AS equipment_name, s.user_id,
         u.name AS user_name, s.booking_id, s.checked_in_at, s.checked_out_at,
         s.duration_minutes, s.notes
  FROM usage_sessions s
  JOIN equipment e ON e.id = s.equipment_id
  JOIN users u ON u.id = s.user_id
`;

function toUsageView(row: UsageRowShape): UsageView {
  return {
    id: row.id,
    equipmentId: row.equipment_id,
    equipmentName: row.equipment_name,
    userId: row.user_id,
    userName: row.user_name,
    bookingId: row.booking_id,
    checkedInAt: row.checked_in_at,
    checkedOutAt: row.checked_out_at,
    durationMinutes: row.duration_minutes,
    notes: row.notes,
  };
}

/** Sessão aberta de uma máquina. No máximo uma por vez, por definição física. */
export async function findOpenSessionForEquipment(
  database: SqlDatabase,
  equipmentId: string,
): Promise<UsageView | null> {
  const row = await selectOne<UsageRowShape>(database, {
    sql: `${USAGE_VIEW_SQL} WHERE s.equipment_id = ? AND s.checked_out_at IS NULL LIMIT 1`,
    params: [equipmentId],
  });
  return row ? toUsageView(row) : null;
}

export async function findOpenSessionForUser(
  database: SqlDatabase,
  userId: string,
): Promise<UsageView | null> {
  const row = await selectOne<UsageRowShape>(database, {
    sql: `${USAGE_VIEW_SQL} WHERE s.user_id = ? AND s.checked_out_at IS NULL LIMIT 1`,
    params: [userId],
  });
  return row ? toUsageView(row) : null;
}

export async function findSessionByBooking(
  database: SqlDatabase,
  bookingId: string,
): Promise<UsageView | null> {
  const row = await selectOne<UsageRowShape>(database, {
    sql: `${USAGE_VIEW_SQL} WHERE s.booking_id = ? LIMIT 1`,
    params: [bookingId],
  });
  return row ? toUsageView(row) : null;
}

export type CheckInOutcome =
  | { status: "ok"; sessionId: string }
  | { status: "equipment-busy" }
  | { status: "user-busy" }
  | { status: "already-used" };

/**
 * Abre a sessão de uso.
 *
 * As três exclusões vivem dentro do INSERT porque duas pessoas podem apertar
 * "cheguei" no mesmo segundo: um SELECT anterior deixaria as duas passarem e a
 * máquina apareceria em uso por dois alunos ao mesmo tempo.
 *
 * A terceira condição impede uma reserva de gerar duas sessões — o que
 * duplicaria a contagem de uso daquele horário.
 */
export async function checkIn(
  database: SqlDatabase,
  input: {
    labId: string;
    equipmentId: string;
    userId: string;
    bookingId: string | null;
    now: number;
  },
): Promise<CheckInOutcome> {
  const id = newId("use");
  const [result] = await database.batch([
    {
      sql: `
        INSERT INTO usage_sessions (
          id, lab_id, equipment_id, user_id, booking_id,
          checked_in_at, checked_out_at, duration_minutes, notes, created_at
        )
        SELECT ?, ?, ?, ?, ?, ?, NULL, NULL, '', ?
        WHERE NOT EXISTS (
          SELECT 1 FROM usage_sessions
          WHERE equipment_id = ? AND checked_out_at IS NULL
        )
        AND NOT EXISTS (
          SELECT 1 FROM usage_sessions
          WHERE user_id = ? AND checked_out_at IS NULL
        )
        AND NOT EXISTS (
          SELECT 1 FROM usage_sessions WHERE booking_id IS NOT NULL AND booking_id = ?
        )
      `,
      params: [
        id,
        input.labId,
        input.equipmentId,
        input.userId,
        input.bookingId,
        input.now,
        input.now,
        input.equipmentId,
        input.userId,
        input.bookingId,
      ],
    },
  ]);

  if (result.rowsAffected > 0) return { status: "ok", sessionId: id };

  // O INSERT não diz qual condição barrou; a leitura seguinte existe só para a
  // mensagem ficar útil ("o laser está em uso por X") em vez de genérica.
  const equipmentBusy = await findOpenSessionForEquipment(
    database,
    input.equipmentId,
  );
  if (equipmentBusy) return { status: "equipment-busy" };

  const userBusy = await findOpenSessionForUser(database, input.userId);
  if (userBusy) return { status: "user-busy" };

  return { status: "already-used" };
}

/**
 * Fecha a sessão e materializa a duração.
 *
 * A duração é calculada no SQL, a partir do `checked_in_at` já gravado, e não
 * enviada pelo cliente: o navegador do aluno não é fonte confiável para o
 * número que vai virar hora de máquina no relatório.
 */
export async function checkOut(
  database: SqlDatabase,
  input: {
    sessionId: string;
    labId: string;
    notes: string;
    restrictToUserId?: string;
    now: number;
  },
): Promise<boolean> {
  const guard = input.restrictToUserId ? `AND user_id = ?` : "";
  const params: unknown[] = [input.now, input.now, input.notes, input.sessionId, input.labId];
  if (input.restrictToUserId) params.push(input.restrictToUserId);

  const [closed] = await database.batch([
    {
      sql: `
        UPDATE usage_sessions SET
          checked_out_at = ?,
          duration_minutes = CAST((? - checked_in_at) / 60000.0 + 0.5 AS INTEGER),
          notes = ?
        WHERE id = ? AND lab_id = ? AND checked_out_at IS NULL ${guard}
      `,
      params,
    },
    // A reserva vinculada passa a "concluída". Roda no mesmo batch para não
    // existir estado em que a sessão fechou e a reserva ficou pendurada.
    {
      sql: `
        UPDATE bookings SET status = 'completed', updated_at = ?
        WHERE status = 'confirmed'
          AND id = (SELECT booking_id FROM usage_sessions WHERE id = ?)
      `,
      params: [input.now, input.sessionId],
    },
  ]);
  return closed.rowsAffected > 0;
}

export async function listUsage(
  database: SqlDatabase,
  input: { labId: string; from: number; to: number; limit: number },
): Promise<UsageView[]> {
  const rows = await database.select<UsageRowShape>({
    sql: `
      ${USAGE_VIEW_SQL}
      WHERE s.lab_id = ? AND s.checked_in_at >= ? AND s.checked_in_at < ?
      ORDER BY s.checked_in_at DESC
      LIMIT ?
    `,
    params: [input.labId, input.from, input.to, input.limit],
  });
  return rows.map(toUsageView);
}

export async function listUserUsage(
  database: SqlDatabase,
  input: { userId: string; limit: number },
): Promise<UsageView[]> {
  const rows = await database.select<UsageRowShape>({
    sql: `${USAGE_VIEW_SQL} WHERE s.user_id = ? ORDER BY s.checked_in_at DESC LIMIT ?`,
    params: [input.userId, input.limit],
  });
  return rows.map(toUsageView);
}

/**
 * Relatório do período `[from, to)`.
 *
 * As faltas são derivadas, não marcadas à mão: uma reserva que já terminou, não
 * foi cancelada e não tem nenhuma sessão de uso é uma falta. Depender de alguém
 * marcar "não veio" garantiria um número sempre incompleto.
 */
export async function buildStatsReport(
  database: SqlDatabase,
  input: { labId: string; from: number; to: number; now: number },
): Promise<StatsReport> {
  const { labId, from, to, now } = input;

  const usageRows = await database.select<{
    equipment_id: string;
    equipment_name: string;
    equipment_color: string;
    sessions: number;
    open_sessions: number;
    minutes: number;
    distinct_users: number;
  }>({
    sql: `
      SELECT s.equipment_id, e.name AS equipment_name, e.color AS equipment_color,
             SUM(CASE WHEN s.checked_out_at IS NOT NULL THEN 1 ELSE 0 END) AS sessions,
             SUM(CASE WHEN s.checked_out_at IS NULL THEN 1 ELSE 0 END) AS open_sessions,
             COALESCE(SUM(s.duration_minutes), 0) AS minutes,
             COUNT(DISTINCT s.user_id) AS distinct_users
      FROM usage_sessions s
      JOIN equipment e ON e.id = s.equipment_id
      WHERE s.lab_id = ? AND s.checked_in_at >= ? AND s.checked_in_at < ?
      GROUP BY s.equipment_id
    `,
    params: [labId, from, to],
  });

  const bookingRows = await database.select<{
    equipment_id: string;
    equipment_name: string;
    equipment_color: string;
    confirmed: number;
    cancelled: number;
    no_shows: number;
  }>({
    sql: `
      SELECT b.equipment_id, e.name AS equipment_name, e.color AS equipment_color,
             SUM(CASE WHEN b.status <> 'cancelled' THEN 1 ELSE 0 END) AS confirmed,
             SUM(CASE WHEN b.status = 'cancelled' THEN 1 ELSE 0 END) AS cancelled,
             SUM(
               CASE WHEN b.status <> 'cancelled' AND b.ends_at < ?
                 AND NOT EXISTS (
                   SELECT 1 FROM usage_sessions s WHERE s.booking_id = b.id
                 )
               THEN 1 ELSE 0 END
             ) AS no_shows
      FROM bookings b
      JOIN equipment e ON e.id = b.equipment_id
      WHERE b.lab_id = ? AND b.starts_at >= ? AND b.starts_at < ?
      GROUP BY b.equipment_id
    `,
    params: [now, labId, from, to],
  });

  const byEquipment = new Map<string, EquipmentStats>();
  const ensure = (
    equipmentId: string,
    equipmentName: string,
    equipmentColor: string,
  ): EquipmentStats => {
    const existing = byEquipment.get(equipmentId);
    if (existing) return existing;
    const created: EquipmentStats = {
      equipmentId,
      equipmentName,
      equipmentColor,
      sessions: 0,
      openSessions: 0,
      minutes: 0,
      distinctUsers: 0,
      bookingsConfirmed: 0,
      bookingsCancelled: 0,
      noShows: 0,
    };
    byEquipment.set(equipmentId, created);
    return created;
  };

  for (const row of usageRows) {
    const entry = ensure(row.equipment_id, row.equipment_name, row.equipment_color);
    entry.sessions = row.sessions;
    entry.openSessions = row.open_sessions;
    entry.minutes = row.minutes;
    entry.distinctUsers = row.distinct_users;
  }
  for (const row of bookingRows) {
    const entry = ensure(row.equipment_id, row.equipment_name, row.equipment_color);
    entry.bookingsConfirmed = row.confirmed;
    entry.bookingsCancelled = row.cancelled;
    entry.noShows = row.no_shows;
  }

  const userUsageRows = await database.select<{
    user_id: string;
    user_name: string;
    user_enrollment: string | null;
    sessions: number;
    minutes: number;
  }>({
    sql: `
      SELECT s.user_id, u.name AS user_name, u.enrollment AS user_enrollment,
             SUM(CASE WHEN s.checked_out_at IS NOT NULL THEN 1 ELSE 0 END) AS sessions,
             COALESCE(SUM(s.duration_minutes), 0) AS minutes
      FROM usage_sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.lab_id = ? AND s.checked_in_at >= ? AND s.checked_in_at < ?
      GROUP BY s.user_id
    `,
    params: [labId, from, to],
  });

  const userNoShowRows = await database.select<{
    user_id: string;
    user_name: string;
    user_enrollment: string | null;
    no_shows: number;
  }>({
    sql: `
      SELECT b.user_id, u.name AS user_name, u.enrollment AS user_enrollment,
             COUNT(*) AS no_shows
      FROM bookings b
      JOIN users u ON u.id = b.user_id
      WHERE b.lab_id = ? AND b.starts_at >= ? AND b.starts_at < ?
        AND b.status <> 'cancelled' AND b.ends_at < ?
        AND NOT EXISTS (SELECT 1 FROM usage_sessions s WHERE s.booking_id = b.id)
      GROUP BY b.user_id
    `,
    params: [labId, from, to, now],
  });

  const byUser = new Map<string, UserStats>();
  const ensureUser = (
    userId: string,
    userName: string,
    userEnrollment: string | null,
  ): UserStats => {
    const existing = byUser.get(userId);
    if (existing) return existing;
    const created: UserStats = {
      userId,
      userName,
      userEnrollment,
      sessions: 0,
      minutes: 0,
      noShows: 0,
    };
    byUser.set(userId, created);
    return created;
  };

  for (const row of userUsageRows) {
    const entry = ensureUser(row.user_id, row.user_name, row.user_enrollment);
    entry.sessions = row.sessions;
    entry.minutes = row.minutes;
  }
  for (const row of userNoShowRows) {
    const entry = ensureUser(row.user_id, row.user_name, row.user_enrollment);
    entry.noShows = row.no_shows;
  }

  // O total de alunos distintos não é a soma dos distintos por máquina: quem
  // usou o laser e a impressora contaria duas vezes.
  const totalUsersRow = await selectOne<{ total: number }>(database, {
    sql: `
      SELECT COUNT(DISTINCT user_id) AS total FROM usage_sessions
      WHERE lab_id = ? AND checked_in_at >= ? AND checked_in_at < ?
    `,
    params: [labId, from, to],
  });

  const equipmentStats = [...byEquipment.values()].sort(
    (a, b) => b.minutes - a.minutes || a.equipmentName.localeCompare(b.equipmentName),
  );
  const userStats = [...byUser.values()].sort(
    (a, b) => b.minutes - a.minutes || a.userName.localeCompare(b.userName),
  );

  return {
    from,
    to,
    byEquipment: equipmentStats,
    byUser: userStats,
    totals: {
      sessions: equipmentStats.reduce((sum, item) => sum + item.sessions, 0),
      minutes: equipmentStats.reduce((sum, item) => sum + item.minutes, 0),
      distinctUsers: totalUsersRow?.total ?? 0,
      noShows: equipmentStats.reduce((sum, item) => sum + item.noShows, 0),
    },
  };
}

/**
 * Janela em que o check-in de uma reserva é aceito: de 15 minutos antes do
 * início até o fim do horário reservado. Antes disso a máquina pode estar com
 * outra pessoa; depois disso já é falta.
 */
export const CHECK_IN_GRACE_MS = 15 * MINUTE_MS;

export function isWithinCheckInWindow(
  booking: { startsAt: number; endsAt: number },
  now: number,
): boolean {
  return now >= booking.startsAt - CHECK_IN_GRACE_MS && now < booking.endsAt;
}

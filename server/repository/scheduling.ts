import { newId } from "../../core/crypto.ts";
import { selectOne, type SqlDatabase } from "../../core/sql.ts";
import type { BookedInterval, ClosedInterval } from "../../core/availability.ts";
import type {
  BookingStatus,
  BookingView,
  EquipmentCategory,
  EquipmentConfig,
  EquipmentStatus,
  Interval,
  OperatingWindow,
} from "../../core/types.ts";

/** Equipamentos, horários de funcionamento, bloqueios e reservas. */

type EquipmentRowShape = {
  id: string;
  name: string;
  slug: string;
  category: EquipmentCategory;
  description: string;
  location: string;
  slot_minutes: number;
  min_slots: number;
  max_slots: number;
  max_active_bookings_per_user: number;
  horizon_days: number;
  lead_time_minutes: number;
  requires_training: number;
  status: EquipmentStatus;
  color: string;
  sort_order: number;
};

const EQUIPMENT_COLUMNS = `
  id, name, slug, category, description, location, slot_minutes, min_slots,
  max_slots, max_active_bookings_per_user, horizon_days, lead_time_minutes,
  requires_training, status, color, sort_order
`;

function toEquipment(row: EquipmentRowShape): EquipmentConfig {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    category: row.category,
    description: row.description,
    location: row.location,
    slotMinutes: row.slot_minutes,
    minSlots: row.min_slots,
    maxSlots: row.max_slots,
    maxActiveBookingsPerUser: row.max_active_bookings_per_user,
    horizonDays: row.horizon_days,
    leadTimeMinutes: row.lead_time_minutes,
    // SQLite não tem boolean: o driver devolve 0/1 e a conversão é explícita.
    requiresTraining: row.requires_training !== 0,
    status: row.status,
    color: row.color,
    sortOrder: row.sort_order,
  };
}

export async function listEquipment(
  database: SqlDatabase,
  labId: string,
  options: { includeRetired?: boolean } = {},
): Promise<EquipmentConfig[]> {
  const filter = options.includeRetired ? "" : `AND status <> 'retired'`;
  const rows = await database.select<EquipmentRowShape>({
    sql: `
      SELECT ${EQUIPMENT_COLUMNS} FROM equipment
      WHERE lab_id = ? ${filter}
      ORDER BY sort_order ASC, name COLLATE NOCASE ASC
    `,
    params: [labId],
  });
  return rows.map(toEquipment);
}

export async function getEquipment(
  database: SqlDatabase,
  labId: string,
  equipmentId: string,
): Promise<EquipmentConfig | null> {
  const row = await selectOne<EquipmentRowShape>(database, {
    sql: `SELECT ${EQUIPMENT_COLUMNS} FROM equipment WHERE id = ? AND lab_id = ? LIMIT 1`,
    params: [equipmentId, labId],
  });
  return row ? toEquipment(row) : null;
}

export type EquipmentDraft = Omit<EquipmentConfig, "id">;

export async function createEquipment(
  database: SqlDatabase,
  input: { labId: string; draft: EquipmentDraft; now: number },
): Promise<{ status: "ok"; id: string } | { status: "slug-taken" }> {
  const id = newId("eqp");
  const { draft } = input;
  const [result] = await database.batch([
    {
      sql: `
        INSERT INTO equipment (
          id, lab_id, name, slug, category, description, location, slot_minutes,
          min_slots, max_slots, max_active_bookings_per_user, horizon_days,
          lead_time_minutes, requires_training, status, color, sort_order,
          created_at, updated_at
        )
        SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
        WHERE NOT EXISTS (
          SELECT 1 FROM equipment WHERE lab_id = ? AND slug = ?
        )
      `,
      params: [
        id,
        input.labId,
        draft.name,
        draft.slug,
        draft.category,
        draft.description,
        draft.location,
        draft.slotMinutes,
        draft.minSlots,
        draft.maxSlots,
        draft.maxActiveBookingsPerUser,
        draft.horizonDays,
        draft.leadTimeMinutes,
        draft.requiresTraining ? 1 : 0,
        draft.status,
        draft.color,
        draft.sortOrder,
        input.now,
        input.now,
        input.labId,
        draft.slug,
      ],
    },
  ]);
  return result.rowsAffected > 0 ? { status: "ok", id } : { status: "slug-taken" };
}

export async function updateEquipment(
  database: SqlDatabase,
  input: {
    labId: string;
    equipmentId: string;
    draft: EquipmentDraft;
    now: number;
  },
): Promise<boolean> {
  const { draft } = input;
  const [result] = await database.batch([
    {
      sql: `
        UPDATE equipment SET
          name = ?, slug = ?, category = ?, description = ?, location = ?,
          slot_minutes = ?, min_slots = ?, max_slots = ?,
          max_active_bookings_per_user = ?, horizon_days = ?,
          lead_time_minutes = ?, requires_training = ?, status = ?, color = ?,
          sort_order = ?, updated_at = ?
        WHERE id = ? AND lab_id = ?
      `,
      params: [
        draft.name,
        draft.slug,
        draft.category,
        draft.description,
        draft.location,
        draft.slotMinutes,
        draft.minSlots,
        draft.maxSlots,
        draft.maxActiveBookingsPerUser,
        draft.horizonDays,
        draft.leadTimeMinutes,
        draft.requiresTraining ? 1 : 0,
        draft.status,
        draft.color,
        draft.sortOrder,
        input.now,
        input.equipmentId,
        input.labId,
      ],
    },
  ]);
  return result.rowsAffected > 0;
}

/* -------------------- horários de funcionamento -------------------- */

export async function listHours(
  database: SqlDatabase,
  equipmentId: string,
): Promise<OperatingWindow[]> {
  const rows = await database.select<{
    weekday: number;
    opens_minute: number;
    closes_minute: number;
  }>({
    sql: `
      SELECT weekday, opens_minute, closes_minute FROM equipment_hours
      WHERE equipment_id = ?
      ORDER BY weekday ASC, opens_minute ASC
    `,
    params: [equipmentId],
  });
  return rows.map((row) => ({
    weekday: row.weekday,
    opensMinute: row.opens_minute,
    closesMinute: row.closes_minute,
  }));
}

/** Horários de várias máquinas de uma vez, para a listagem não fazer N+1. */
export async function listHoursForLab(
  database: SqlDatabase,
  labId: string,
): Promise<Map<string, OperatingWindow[]>> {
  const rows = await database.select<{
    equipment_id: string;
    weekday: number;
    opens_minute: number;
    closes_minute: number;
  }>({
    sql: `
      SELECT h.equipment_id, h.weekday, h.opens_minute, h.closes_minute
      FROM equipment_hours h
      JOIN equipment e ON e.id = h.equipment_id
      WHERE e.lab_id = ?
      ORDER BY h.weekday ASC, h.opens_minute ASC
    `,
    params: [labId],
  });

  const grouped = new Map<string, OperatingWindow[]>();
  for (const row of rows) {
    const list = grouped.get(row.equipment_id) ?? [];
    list.push({
      weekday: row.weekday,
      opensMinute: row.opens_minute,
      closesMinute: row.closes_minute,
    });
    grouped.set(row.equipment_id, list);
  }
  return grouped;
}

/**
 * Substitui a grade semanal inteira. Apagar e reinserir na mesma transação é
 * mais simples e mais seguro do que reconciliar linha por linha: a grade é
 * pequena e o estado final é exatamente o que o formulário mostrou.
 */
export async function replaceHours(
  database: SqlDatabase,
  input: { equipmentId: string; windows: readonly OperatingWindow[] },
): Promise<void> {
  await database.batch([
    {
      sql: `DELETE FROM equipment_hours WHERE equipment_id = ?`,
      params: [input.equipmentId],
    },
    ...input.windows.map((window) => ({
      sql: `
        INSERT INTO equipment_hours (id, equipment_id, weekday, opens_minute, closes_minute)
        VALUES (?, ?, ?, ?, ?)
      `,
      params: [
        newId("hrs"),
        input.equipmentId,
        window.weekday,
        window.opensMinute,
        window.closesMinute,
      ],
    })),
  ]);
}

/* ---------------------------- bloqueios ---------------------------- */

export type ClosureRecord = ClosedInterval & {
  id: string;
  equipmentId: string | null;
};

/**
 * Bloqueios que cruzam a faixa pedida. Inclui os do laboratório inteiro
 * (`equipment_id IS NULL`), que é o caso de feriado.
 */
export async function listClosures(
  database: SqlDatabase,
  input: {
    labId: string;
    equipmentId?: string;
    from: number;
    to: number;
  },
): Promise<ClosureRecord[]> {
  const scope = input.equipmentId
    ? `AND (equipment_id IS NULL OR equipment_id = ?)`
    : "";
  const params: unknown[] = [input.labId];
  if (input.equipmentId) params.push(input.equipmentId);
  params.push(input.to, input.from);

  const rows = await database.select<{
    id: string;
    equipment_id: string | null;
    starts_at: number;
    ends_at: number;
    reason: string;
  }>({
    sql: `
      SELECT id, equipment_id, starts_at, ends_at, reason FROM closures
      WHERE lab_id = ? ${scope}
        AND starts_at < ? AND ends_at > ?
      ORDER BY starts_at ASC
    `,
    params,
  });
  return rows.map((row) => ({
    id: row.id,
    equipmentId: row.equipment_id,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    reason: row.reason,
  }));
}

export async function createClosure(
  database: SqlDatabase,
  input: {
    labId: string;
    equipmentId: string | null;
    startsAt: number;
    endsAt: number;
    reason: string;
    createdBy: string;
    now: number;
  },
): Promise<string> {
  const id = newId("clo");
  await database.batch([
    {
      sql: `
        INSERT INTO closures (id, lab_id, equipment_id, starts_at, ends_at, reason, created_by, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `,
      params: [
        id,
        input.labId,
        input.equipmentId,
        input.startsAt,
        input.endsAt,
        input.reason,
        input.createdBy,
        input.now,
      ],
    },
  ]);
  return id;
}

export async function deleteClosure(
  database: SqlDatabase,
  input: { labId: string; closureId: string },
): Promise<boolean> {
  const [result] = await database.batch([
    {
      sql: `DELETE FROM closures WHERE id = ? AND lab_id = ?`,
      params: [input.closureId, input.labId],
    },
  ]);
  return result.rowsAffected > 0;
}

/* ----------------------------- reservas ----------------------------- */

/**
 * Reservas que ocupam a faixa, para montar a grade do dia. Cancelada não ocupa;
 * qualquer outro estado ocupa.
 */
export async function listBookedIntervals(
  database: SqlDatabase,
  input: { equipmentId: string; from: number; to: number },
): Promise<BookedInterval[]> {
  const rows = await database.select<{
    id: string;
    user_id: string;
    user_name: string;
    starts_at: number;
    ends_at: number;
  }>({
    sql: `
      SELECT b.id, b.user_id, u.name AS user_name, b.starts_at, b.ends_at
      FROM bookings b
      JOIN users u ON u.id = b.user_id
      WHERE b.equipment_id = ? AND b.status <> 'cancelled'
        AND b.starts_at < ? AND b.ends_at > ?
      ORDER BY b.starts_at ASC
    `,
    params: [input.equipmentId, input.to, input.from],
  });
  return rows.map((row) => ({
    bookingId: row.id,
    userId: row.user_id,
    userName: row.user_name,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
  }));
}

export async function countActiveBookings(
  database: SqlDatabase,
  input: { equipmentId: string; userId: string; now: number },
): Promise<number> {
  const row = await selectOne<{ total: number }>(database, {
    sql: `
      SELECT COUNT(*) AS total FROM bookings
      WHERE equipment_id = ? AND user_id = ? AND status = 'confirmed'
        AND ends_at > ?
    `,
    params: [input.equipmentId, input.userId, input.now],
  });
  return row?.total ?? 0;
}

/**
 * Grava a reserva **se e somente se** nenhuma outra ocupar a faixa.
 *
 * Este é o ponto crítico do sistema. Duas abas abertas no mesmo horário chegam
 * aqui ao mesmo tempo; a exclusão precisa acontecer dentro do próprio comando,
 * porque SQLite não oferece constraint de exclusão por intervalo e um SELECT
 * anterior ao INSERT deixaria uma janela de corrida entre os dois.
 *
 * `starts_at < novoFim AND ends_at > novoInício` é o teste de cruzamento de
 * intervalos semiabertos: encostar (uma acaba 15:00, outra começa 15:00) não é
 * conflito, e é justamente o caso comum de dois alunos em sequência.
 */
export async function createBooking(
  database: SqlDatabase,
  input: {
    labId: string;
    equipmentId: string;
    userId: string;
    startsAt: number;
    endsAt: number;
    purpose: string;
    now: number;
  },
): Promise<{ status: "ok"; id: string } | { status: "conflict" }> {
  const id = newId("bkg");
  const [result] = await database.batch([
    {
      sql: `
        INSERT INTO bookings (
          id, lab_id, equipment_id, user_id, starts_at, ends_at, status,
          purpose, created_at, updated_at, cancelled_at, cancelled_by, cancel_reason
        )
        SELECT ?, ?, ?, ?, ?, ?, 'confirmed', ?, ?, ?, NULL, NULL, NULL
        WHERE NOT EXISTS (
          SELECT 1 FROM bookings
          WHERE equipment_id = ? AND status <> 'cancelled'
            AND starts_at < ? AND ends_at > ?
        )
      `,
      params: [
        id,
        input.labId,
        input.equipmentId,
        input.userId,
        input.startsAt,
        input.endsAt,
        input.purpose,
        input.now,
        input.now,
        input.equipmentId,
        input.endsAt,
        input.startsAt,
      ],
    },
  ]);
  return result.rowsAffected > 0 ? { status: "ok", id } : { status: "conflict" };
}

const BOOKING_VIEW_SQL = `
  SELECT b.id, b.equipment_id, e.name AS equipment_name, e.color AS equipment_color,
         b.user_id, u.name AS user_name, u.enrollment AS user_enrollment,
         b.starts_at, b.ends_at, b.status, b.purpose,
         s.checked_in_at, s.checked_out_at
  FROM bookings b
  JOIN equipment e ON e.id = b.equipment_id
  JOIN users u ON u.id = b.user_id
  LEFT JOIN usage_sessions s ON s.booking_id = b.id
`;

type BookingViewRow = {
  id: string;
  equipment_id: string;
  equipment_name: string;
  equipment_color: string;
  user_id: string;
  user_name: string;
  user_enrollment: string | null;
  starts_at: number;
  ends_at: number;
  status: BookingStatus;
  purpose: string;
  checked_in_at: number | null;
  checked_out_at: number | null;
};

function toBookingView(row: BookingViewRow): BookingView {
  return {
    id: row.id,
    equipmentId: row.equipment_id,
    equipmentName: row.equipment_name,
    equipmentColor: row.equipment_color,
    userId: row.user_id,
    userName: row.user_name,
    userEnrollment: row.user_enrollment,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    status: row.status,
    purpose: row.purpose,
    checkedInAt: row.checked_in_at,
    checkedOutAt: row.checked_out_at,
  };
}

export async function getBooking(
  database: SqlDatabase,
  input: { labId: string; bookingId: string },
): Promise<BookingView | null> {
  const row = await selectOne<BookingViewRow>(database, {
    sql: `${BOOKING_VIEW_SQL} WHERE b.id = ? AND b.lab_id = ? LIMIT 1`,
    params: [input.bookingId, input.labId],
  });
  return row ? toBookingView(row) : null;
}

/**
 * As próximas reservas do aluno.
 *
 * Cancelada não entra: a lista responde "o que ainda está de pé para mim", e
 * uma reserva desmarcada aparecendo aí faria o aluno acreditar que ainda tem o
 * horário. Ela continua no histórico, marcada como cancelada.
 */
export async function listUserBookings(
  database: SqlDatabase,
  input: { userId: string; from: number },
): Promise<BookingView[]> {
  const rows = await database.select<BookingViewRow>({
    sql: `
      ${BOOKING_VIEW_SQL}
      WHERE b.user_id = ? AND b.ends_at >= ? AND b.status <> 'cancelled'
      ORDER BY b.starts_at ASC
    `,
    params: [input.userId, input.from],
  });
  return rows.map(toBookingView);
}

export async function listUserHistory(
  database: SqlDatabase,
  input: { userId: string; before: number; limit: number },
): Promise<BookingView[]> {
  const rows = await database.select<BookingViewRow>({
    sql: `
      ${BOOKING_VIEW_SQL}
      WHERE b.user_id = ? AND b.ends_at < ?
      ORDER BY b.starts_at DESC
      LIMIT ?
    `,
    params: [input.userId, input.before, input.limit],
  });
  return rows.map(toBookingView);
}

export async function listLabBookings(
  database: SqlDatabase,
  input: { labId: string; from: number; to: number },
): Promise<BookingView[]> {
  const rows = await database.select<BookingViewRow>({
    sql: `
      ${BOOKING_VIEW_SQL}
      WHERE b.lab_id = ? AND b.starts_at < ? AND b.ends_at > ?
      ORDER BY b.starts_at ASC
    `,
    params: [input.labId, input.to, input.from],
  });
  return rows.map(toBookingView);
}

/**
 * Cancela. `restrictToUserId` faz o aluno só conseguir mexer na própria
 * reserva — a autorização vira parte do WHERE em vez de um `if` antes do
 * UPDATE, então não existe caminho que grave sem passar por ela.
 *
 * `ends_at > ?` impede cancelar retroativamente uma reserva que já terminou:
 * isso apagaria a falta do histórico. Admin passa `allowPast` para corrigir
 * lançamentos errados.
 */
export async function cancelBooking(
  database: SqlDatabase,
  input: {
    labId: string;
    bookingId: string;
    cancelledBy: string;
    reason: string;
    restrictToUserId?: string;
    allowPast?: boolean;
    now: number;
  },
): Promise<boolean> {
  const guards: string[] = [];
  const params: unknown[] = [
    input.now,
    input.cancelledBy,
    input.reason,
    input.now,
    input.bookingId,
    input.labId,
  ];

  if (input.restrictToUserId) {
    guards.push(`AND user_id = ?`);
    params.push(input.restrictToUserId);
  }
  if (!input.allowPast) {
    guards.push(`AND ends_at > ?`);
    params.push(input.now);
  }

  const [result] = await database.batch([
    {
      sql: `
        UPDATE bookings SET
          status = 'cancelled', cancelled_at = ?, cancelled_by = ?,
          cancel_reason = ?, updated_at = ?
        WHERE id = ? AND lab_id = ? AND status = 'confirmed'
        ${guards.join(" ")}
      `,
      params,
    },
  ]);
  return result.rowsAffected > 0;
}

/** Faixa de tempo coberta por uma lista de intervalos, para consultas em lote. */
export function boundingRange(intervals: readonly Interval[]): Interval | null {
  if (intervals.length === 0) return null;
  let startsAt = intervals[0].startsAt;
  let endsAt = intervals[0].endsAt;
  for (const interval of intervals) {
    startsAt = Math.min(startsAt, interval.startsAt);
    endsAt = Math.max(endsAt, interval.endsAt);
  }
  return { startsAt, endsAt };
}

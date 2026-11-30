import { buildDaySlots } from "../core/availability.ts";
import { DEFAULT_PBKDF2_ITERATIONS } from "../core/crypto.ts";
import { validateBookingRequest } from "../core/rules.ts";
import type { SqlDatabase } from "../core/sql.ts";
import {
  addDays,
  dateKeyOf,
  isDateKey,
  zonedToEpoch,
  type DateKey,
} from "../core/time.ts";
import type {
  EquipmentCategory,
  EquipmentStatus,
  EquipmentSummary,
  OperatingWindow,
  UserRole,
  UserStatus,
} from "../core/types.ts";
import { d1Database } from "../db/adapters.ts";
import {
  clearSessionCookieHeader,
  endSession,
  isStaff,
  login,
  registerUser,
  resolveSessionUser,
  sessionCookieHeader,
  startSession,
} from "./auth.ts";
import {
  HttpError,
  fail,
  isSameOrigin,
  json,
  matchRoute,
  optionalString,
  readJson,
  requireEnum,
  requireInteger,
  requireString,
} from "./http.ts";
import {
  getPrimaryLab,
  getUserById,
  grantTraining,
  listActiveTrainingIds,
  listLabUsers,
  listTrainings,
  publicUser,
  revokeTraining,
  updateUserAccess,
  type LabRecord,
  type UserRecord,
} from "./repository/accounts.ts";
import {
  cancelBooking,
  countActiveBookings,
  createBooking,
  createClosure,
  createEquipment,
  deleteClosure,
  getBooking,
  getEquipment,
  listBookedIntervals,
  listClosures,
  listEquipment,
  listHours,
  listHoursForLab,
  listLabBookings,
  listUserBookings,
  listUserHistory,
  replaceHours,
  updateEquipment,
  type EquipmentDraft,
} from "./repository/scheduling.ts";
import {
  buildStatsReport,
  checkIn,
  checkOut,
  findOpenSessionForUser,
  isWithinCheckInWindow,
  listUsage,
  listUserUsage,
} from "./repository/usage.ts";

/**
 * Roteador da API. Resolve laboratório e sessão antes de despachar, então cada
 * handler já recebe o contexto pronto e cuida só da sua regra.
 */

type Access = "public" | "user" | "staff" | "admin";

type ApiContext = {
  request: Request;
  url: URL;
  params: Record<string, string>;
  database: SqlDatabase;
  lab: LabRecord;
  /** Nunca é nulo quando a rota exige `user`, `staff` ou `admin`. */
  user: UserRecord;
  now: number;
  env: Env;
};

type PublicContext = Omit<ApiContext, "user"> & { user: UserRecord | null };

type Route = {
  method: string;
  pattern: string;
  access: Access;
  handler: (context: ApiContext) => Promise<Response>;
};

type PublicRoute = {
  method: string;
  pattern: string;
  access: "public";
  handler: (context: PublicContext) => Promise<Response>;
};

const HISTORY_LIMIT = 60;
const USAGE_FEED_LIMIT = 200;

function iterationsFor(env: Env): number {
  const configured = Number(
    (env as unknown as { PBKDF2_ITERATIONS?: string }).PBKDF2_ITERATIONS,
  );
  return Number.isInteger(configured) && configured >= 10_000
    ? configured
    : DEFAULT_PBKDF2_ITERATIONS;
}

/** Lê `?date=` ou usa hoje, no fuso do laboratório. */
function readDateKey(url: URL, lab: LabRecord, now: number): DateKey {
  const raw = url.searchParams.get("date");
  if (!raw) return dateKeyOf(now, lab.timezone);
  if (!isDateKey(raw)) {
    throw new HttpError("invalid-date", "Data inválida.");
  }
  return raw;
}

/**
 * Faixa `[from, to)` a partir de `?from=`/`?to=` em datas civis. O fim é
 * exclusivo e cai na meia-noite do dia seguinte ao informado, para que "de 01
 * a 31" inclua o dia 31 inteiro.
 */
function readRange(
  url: URL,
  lab: LabRecord,
  now: number,
  defaultDays: number,
): { from: number; to: number } {
  const today = dateKeyOf(now, lab.timezone);
  const fromRaw = url.searchParams.get("from");
  const toRaw = url.searchParams.get("to");

  const fromKey = fromRaw ?? addDays(today, -defaultDays);
  const toKey = toRaw ?? today;
  if (!isDateKey(fromKey) || !isDateKey(toKey)) {
    throw new HttpError("invalid-date", "Período inválido.");
  }
  return {
    from: zonedToEpoch(fromKey, 0, lab.timezone),
    to: zonedToEpoch(addDays(toKey, 1), 0, lab.timezone),
  };
}

function parseOperatingWindows(value: unknown): OperatingWindow[] {
  if (!Array.isArray(value)) {
    throw new HttpError("invalid-field", "Informe os horários de funcionamento.");
  }
  const windows = value.map((entry) => {
    const record = entry as Record<string, unknown>;
    const weekday = requireInteger(record.weekday, "dia da semana", { min: 0, max: 6 });
    const opensMinute = requireInteger(record.opensMinute, "abertura", {
      min: 0,
      max: 24 * 60,
    });
    const closesMinute = requireInteger(record.closesMinute, "fechamento", {
      min: 0,
      max: 24 * 60,
    });
    if (closesMinute <= opensMinute) {
      throw new HttpError(
        "invalid-field",
        "O fechamento precisa ser depois da abertura.",
      );
    }
    return { weekday, opensMinute, closesMinute };
  });

  // Janelas sobrepostas no mesmo dia gerariam o mesmo slot duas vezes na grade.
  for (const day of new Set(windows.map((window) => window.weekday))) {
    const ofDay = windows
      .filter((window) => window.weekday === day)
      .sort((a, b) => a.opensMinute - b.opensMinute);
    for (let index = 1; index < ofDay.length; index += 1) {
      if (ofDay[index].opensMinute < ofDay[index - 1].closesMinute) {
        throw new HttpError(
          "invalid-field",
          "Há dois intervalos sobrepostos no mesmo dia.",
        );
      }
    }
  }
  return windows;
}

function parseEquipmentDraft(body: Record<string, unknown>): EquipmentDraft {
  const slotMinutes = requireInteger(body.slotMinutes, "duração do slot", {
    min: 5,
    max: 480,
  });
  const minSlots = requireInteger(body.minSlots, "mínimo de slots", { min: 1, max: 48 });
  const maxSlots = requireInteger(body.maxSlots, "máximo de slots", { min: 1, max: 48 });
  if (maxSlots < minSlots) {
    throw new HttpError("invalid-field", "O máximo de slots não pode ser menor que o mínimo.");
  }
  return {
    name: requireString(body.name, "nome", { max: 120 }),
    slug: requireString(body.slug, "identificador", { max: 60 }).toLowerCase(),
    category: requireEnum<EquipmentCategory>(body.category, "categoria", [
      "laser",
      "printer3d",
      "electronics",
      "drill",
      "computer",
      "other",
    ]),
    description: optionalString(body.description, "descrição", 500) ?? "",
    location: optionalString(body.location, "local", 120) ?? "",
    slotMinutes,
    minSlots,
    maxSlots,
    maxActiveBookingsPerUser: requireInteger(
      body.maxActiveBookingsPerUser,
      "limite de reservas por aluno",
      { min: 1, max: 20 },
    ),
    horizonDays: requireInteger(body.horizonDays, "antecedência máxima", {
      min: 1,
      max: 180,
    }),
    leadTimeMinutes: requireInteger(body.leadTimeMinutes, "antecedência mínima", {
      min: 0,
      max: 7 * 24 * 60,
    }),
    requiresTraining: body.requiresTraining === true,
    status: requireEnum<EquipmentStatus>(body.status, "situação", [
      "available",
      "maintenance",
      "retired",
    ]),
    color: optionalString(body.color, "cor", 20) ?? "#2563eb",
    sortOrder: requireInteger(body.sortOrder ?? 0, "ordem", { min: 0, max: 999 }),
  };
}

/* ------------------------------- handlers ------------------------------- */

const publicRoutes: PublicRoute[] = [
  {
    method: "GET",
    pattern: "/api/session",
    access: "public",
    handler: async ({ user, lab, now }) => {
      return json({
        user: user ? publicUser(user) : null,
        lab: { id: lab.id, name: lab.name, timezone: lab.timezone },
        allowedEmailDomains: lab.allowedEmailDomains,
        today: dateKeyOf(now, lab.timezone),
        serverNow: now,
      });
    },
  },
  {
    method: "POST",
    pattern: "/api/auth/register",
    access: "public",
    handler: async ({ request, database, lab, now, env }) => {
      const body = await readJson<Record<string, unknown>>(request);
      const outcome = await registerUser(database, {
        lab,
        email: requireString(body.email, "e-mail", { max: 160 }),
        name: requireString(body.name, "nome", { min: 3, max: 120 }),
        enrollment: optionalString(body.enrollment, "matrícula", 40),
        password: requireString(body.password, "senha", {
          min: 1,
          max: 200,
          trim: false,
        }),
        bootstrapAdminEmail: env.BOOTSTRAP_ADMIN_EMAIL ?? null,
        iterations: iterationsFor(env),
        now,
      });

      if (outcome.status === "email-taken") {
        return fail("email-taken", "Já existe uma conta com esse e-mail.", 409);
      }

      const token = await startSession(database, {
        userId: outcome.user.id,
        now,
      });
      return json({ user: publicUser(outcome.user) }, 201, {
        "Set-Cookie": sessionCookieHeader(request, token),
      });
    },
  },
  {
    method: "POST",
    pattern: "/api/auth/login",
    access: "public",
    handler: async ({ request, database, now }) => {
      const body = await readJson<Record<string, unknown>>(request);
      const outcome = await login(database, {
        email: requireString(body.email, "e-mail", { max: 160 }),
        password: requireString(body.password, "senha", {
          min: 1,
          max: 200,
          trim: false,
        }),
        now,
      });

      if (outcome.status === "invalid") {
        return fail("invalid-credentials", "E-mail ou senha incorretos.", 401);
      }
      if (outcome.status === "suspended") {
        return fail(
          "suspended",
          "Esta conta está suspensa. Procure a equipe do laboratório.",
          403,
        );
      }
      return json({ user: publicUser(outcome.user) }, 200, {
        "Set-Cookie": sessionCookieHeader(request, outcome.token),
      });
    },
  },
  {
    method: "POST",
    pattern: "/api/auth/logout",
    access: "public",
    handler: async ({ request, database }) => {
      await endSession(database, request);
      return json({ ok: true }, 200, {
        "Set-Cookie": clearSessionCookieHeader(request),
      });
    },
  },
];

const routes: Route[] = [
  /* ----------------------------- catálogo ----------------------------- */
  {
    method: "GET",
    pattern: "/api/equipment",
    access: "user",
    handler: async ({ database, lab, user, now }) => {
      const [machines, hoursByEquipment, trainedIds] = await Promise.all([
        listEquipment(database, lab.id),
        listHoursForLab(database, lab.id),
        listActiveTrainingIds(database, { userId: user.id, now }),
      ]);

      const summaries: EquipmentSummary[] = machines.map((machine) => {
        const hours = hoursByEquipment.get(machine.id) ?? [];
        let blockedReason: string | null = null;
        if (machine.status === "maintenance") blockedReason = "Em manutenção";
        else if (hours.length === 0) blockedReason = "Sem horário cadastrado";
        else if (machine.requiresTraining && !trainedIds.has(machine.id)) {
          blockedReason = "Capacitação pendente";
        }
        return {
          ...machine,
          hours,
          viewerCanBook: blockedReason === null,
          blockedReason,
        };
      });
      return json({ equipment: summaries });
    },
  },
  {
    method: "GET",
    pattern: "/api/equipment/:id/day",
    access: "user",
    handler: async ({ database, lab, user, params, url, now }) => {
      const machine = await getEquipment(database, lab.id, params.id);
      if (!machine) return fail("not-found", "Equipamento não encontrado.", 404);

      const dateKey = readDateKey(url, lab, now);
      const from = zonedToEpoch(dateKey, 0, lab.timezone);
      const to = zonedToEpoch(addDays(dateKey, 1), 0, lab.timezone);

      const [hours, booked, closed] = await Promise.all([
        listHours(database, machine.id),
        listBookedIntervals(database, { equipmentId: machine.id, from, to }),
        listClosures(database, { labId: lab.id, equipmentId: machine.id, from, to }),
      ]);

      const slots = buildDaySlots({
        equipment: machine,
        hours,
        bookings: booked,
        closures: closed,
        dateKey,
        timeZone: lab.timezone,
        now,
        viewerId: user.id,
        revealNames: isStaff(user),
      });

      return json({ equipment: machine, hours, dateKey, slots });
    },
  },

  /* ----------------------------- reservas ----------------------------- */
  {
    method: "GET",
    pattern: "/api/bookings",
    access: "user",
    handler: async ({ database, user, now }) => {
      const [upcoming, history, openSession] = await Promise.all([
        listUserBookings(database, { userId: user.id, from: now }),
        listUserHistory(database, {
          userId: user.id,
          before: now,
          limit: HISTORY_LIMIT,
        }),
        findOpenSessionForUser(database, user.id),
      ]);
      return json({ upcoming, history, openSession });
    },
  },
  {
    method: "POST",
    pattern: "/api/bookings",
    access: "user",
    handler: async ({ request, database, lab, user, now }) => {
      const body = await readJson<Record<string, unknown>>(request);
      const equipmentId = requireString(body.equipmentId, "equipamento", { max: 80 });
      const startsAt = requireInteger(body.startsAt, "início", {
        min: 0,
        max: Number.MAX_SAFE_INTEGER,
      });
      const endsAt = requireInteger(body.endsAt, "fim", {
        min: 0,
        max: Number.MAX_SAFE_INTEGER,
      });
      const purpose = optionalString(body.purpose, "descrição do trabalho", 280) ?? "";

      const machine = await getEquipment(database, lab.id, equipmentId);
      if (!machine) return fail("not-found", "Equipamento não encontrado.", 404);

      const [hours, closed, activeBookings, trainedIds] = await Promise.all([
        listHours(database, machine.id),
        listClosures(database, {
          labId: lab.id,
          equipmentId: machine.id,
          from: startsAt,
          to: endsAt,
        }),
        // Staff agenda para si sem cair na cota do aluno; o teto existe para
        // distribuir a máquina entre a turma, não para limitar o técnico.
        isStaff(user)
          ? Promise.resolve(0)
          : countActiveBookings(database, {
              equipmentId: machine.id,
              userId: user.id,
              now,
            }),
        listActiveTrainingIds(database, { userId: user.id, now }),
      ]);

      const failure = validateBookingRequest({
        equipment: machine,
        hours,
        closures: closed,
        startsAt,
        endsAt,
        timeZone: lab.timezone,
        now,
        activeBookings,
        // Staff não precisa de capacitação cadastrada para operar a máquina.
        hasTraining: isStaff(user) || trainedIds.has(machine.id),
      });
      if (failure) return fail(failure.code, failure.message, 422);

      const created = await createBooking(database, {
        labId: lab.id,
        equipmentId: machine.id,
        userId: user.id,
        startsAt,
        endsAt,
        purpose,
        now,
      });
      if (created.status === "conflict") {
        return fail(
          "slot-taken",
          "Esse horário acabou de ser reservado por outra pessoa. Escolha outro.",
          409,
        );
      }

      const booking = await getBooking(database, {
        labId: lab.id,
        bookingId: created.id,
      });
      return json({ booking }, 201);
    },
  },
  {
    method: "POST",
    pattern: "/api/bookings/:id/cancel",
    access: "user",
    handler: async ({ request, database, lab, user, params, now }) => {
      const body = await readJson<Record<string, unknown>>(request);
      const reason = optionalString(body.reason, "motivo", 200) ?? "";
      const staff = isStaff(user);

      const cancelled = await cancelBooking(database, {
        labId: lab.id,
        bookingId: params.id,
        cancelledBy: user.id,
        reason,
        restrictToUserId: staff ? undefined : user.id,
        allowPast: user.role === "admin",
        now,
      });
      if (!cancelled) {
        return fail(
          "cannot-cancel",
          "Não foi possível cancelar: a reserva já terminou, já foi cancelada, ou não é sua.",
          409,
        );
      }
      return json({ ok: true });
    },
  },

  /* ------------------------------- uso ------------------------------- */
  {
    method: "POST",
    pattern: "/api/bookings/:id/check-in",
    access: "user",
    handler: async ({ database, lab, user, params, now }) => {
      const booking = await getBooking(database, {
        labId: lab.id,
        bookingId: params.id,
      });
      if (!booking) return fail("not-found", "Reserva não encontrada.", 404);
      if (!isStaff(user) && booking.userId !== user.id) {
        return fail("forbidden", "Essa reserva não é sua.", 403);
      }
      if (booking.status === "cancelled") {
        return fail("cancelled", "Essa reserva foi cancelada.", 409);
      }
      if (!isWithinCheckInWindow(booking, now)) {
        return fail(
          "outside-window",
          "O check-in abre 15 minutos antes do horário e fecha no fim dele.",
          409,
        );
      }

      const outcome = await checkIn(database, {
        labId: lab.id,
        equipmentId: booking.equipmentId,
        userId: booking.userId,
        bookingId: booking.id,
        now,
      });
      return checkInResponse(outcome, booking.equipmentName);
    },
  },
  {
    method: "POST",
    pattern: "/api/usage/check-in",
    access: "user",
    handler: async ({ request, database, lab, user, now }) => {
      const body = await readJson<Record<string, unknown>>(request);
      const equipmentId = requireString(body.equipmentId, "equipamento", { max: 80 });

      // Staff pode registrar a entrada de outra pessoa no balcão; aluno, só a
      // própria — senão daria para inflar a contagem de uso de um colega.
      const targetId = optionalString(body.userId, "usuário", 80);
      const subjectId = targetId && isStaff(user) ? targetId : user.id;

      const machine = await getEquipment(database, lab.id, equipmentId);
      if (!machine) return fail("not-found", "Equipamento não encontrado.", 404);
      if (machine.status !== "available") {
        return fail("equipment-unavailable", `${machine.name} não está disponível.`, 409);
      }

      const subject =
        subjectId === user.id ? user : await getUserById(database, subjectId);
      if (!subject || subject.labId !== lab.id) {
        return fail("not-found", "Usuário não encontrado.", 404);
      }

      const trainedIds = await listActiveTrainingIds(database, {
        userId: subject.id,
        now,
      });
      const trained =
        subject.role !== "student" || !machine.requiresTraining
          ? true
          : trainedIds.has(machine.id);
      if (!trained) {
        return fail(
          "training-required",
          `${subject.name} ainda não fez a capacitação de ${machine.name}.`,
          403,
        );
      }

      // Uso sem reserva não pode atropelar quem reservou o horário corrente.
      const reserved = await listBookedIntervals(database, {
        equipmentId: machine.id,
        from: now,
        to: now + 1,
      });
      const conflicting = reserved.find((entry) => entry.userId !== subject.id);
      if (conflicting) {
        return fail(
          "slot-reserved",
          `Este horário está reservado para ${conflicting.userName}.`,
          409,
        );
      }

      const outcome = await checkIn(database, {
        labId: lab.id,
        equipmentId: machine.id,
        userId: subject.id,
        // Reserva do próprio usuário cobrindo agora: vincula, para o uso não
        // contar como avulso e a reserva não virar falta.
        bookingId: reserved[0]?.bookingId ?? null,
        now,
      });
      return checkInResponse(outcome, machine.name);
    },
  },
  {
    method: "POST",
    pattern: "/api/usage/:id/check-out",
    access: "user",
    handler: async ({ request, database, lab, user, params, now }) => {
      const body = await readJson<Record<string, unknown>>(request);
      const notes = optionalString(body.notes, "observações", 500) ?? "";
      const closed = await checkOut(database, {
        sessionId: params.id,
        labId: lab.id,
        notes,
        restrictToUserId: isStaff(user) ? undefined : user.id,
        now,
      });
      if (!closed) {
        return fail(
          "cannot-check-out",
          "Não foi possível encerrar: a sessão já foi fechada ou não é sua.",
          409,
        );
      }
      return json({ ok: true });
    },
  },
  {
    method: "GET",
    pattern: "/api/usage/mine",
    access: "user",
    handler: async ({ database, user }) => {
      const sessions = await listUserUsage(database, {
        userId: user.id,
        limit: HISTORY_LIMIT,
      });
      return json({ sessions });
    },
  },

  /* ---------------------------- operação ---------------------------- */
  {
    method: "GET",
    pattern: "/api/lab/agenda",
    access: "staff",
    handler: async ({ database, lab, url, now }) => {
      const dateKey = readDateKey(url, lab, now);
      const from = zonedToEpoch(dateKey, 0, lab.timezone);
      const to = zonedToEpoch(addDays(dateKey, 1), 0, lab.timezone);
      const bookings = await listLabBookings(database, { labId: lab.id, from, to });
      return json({ dateKey, bookings });
    },
  },
  {
    method: "GET",
    pattern: "/api/lab/usage",
    access: "staff",
    handler: async ({ database, lab, url, now }) => {
      const { from, to } = readRange(url, lab, now, 7);
      const sessions = await listUsage(database, {
        labId: lab.id,
        from,
        to,
        limit: USAGE_FEED_LIMIT,
      });
      return json({ from, to, sessions });
    },
  },
  {
    method: "GET",
    pattern: "/api/lab/report",
    access: "staff",
    handler: async ({ database, lab, url, now }) => {
      const { from, to } = readRange(url, lab, now, 30);
      const report = await buildStatsReport(database, {
        labId: lab.id,
        from,
        to,
        now,
      });
      return json(report);
    },
  },

  /* ----------------------------- pessoas ----------------------------- */
  {
    method: "GET",
    pattern: "/api/admin/users",
    access: "staff",
    handler: async ({ database, lab }) => {
      const users = await listLabUsers(database, lab.id);
      return json({ users });
    },
  },
  {
    method: "POST",
    pattern: "/api/admin/users/:id/access",
    access: "admin",
    handler: async ({ request, database, lab, user, params, now }) => {
      const body = await readJson<Record<string, unknown>>(request);
      const role = requireEnum<UserRole>(body.role, "papel", [
        "student",
        "operator",
        "admin",
      ]);
      const status = requireEnum<UserStatus>(body.status, "situação", [
        "active",
        "suspended",
      ]);

      // Um admin não pode se rebaixar nem se suspender: seria trivial ficar sem
      // nenhum administrador ativo e sem caminho de volta pela interface.
      if (params.id === user.id && (role !== "admin" || status !== "active")) {
        return fail(
          "self-demotion",
          "Você não pode alterar o próprio acesso. Peça a outro administrador.",
          409,
        );
      }

      const updated = await updateUserAccess(database, {
        userId: params.id,
        labId: lab.id,
        role,
        status,
        now,
      });
      if (!updated) return fail("not-found", "Usuário não encontrado.", 404);
      return json({ ok: true });
    },
  },

  /* -------------------------- capacitações -------------------------- */
  {
    method: "GET",
    pattern: "/api/admin/trainings",
    access: "staff",
    handler: async ({ database, lab, url }) => {
      const equipmentId = url.searchParams.get("equipmentId") ?? undefined;
      const trainings = await listTrainings(database, { labId: lab.id, equipmentId });
      return json({ trainings });
    },
  },
  {
    method: "POST",
    pattern: "/api/admin/trainings",
    access: "staff",
    handler: async ({ request, database, lab, user, now }) => {
      const body = await readJson<Record<string, unknown>>(request);
      const equipmentId = requireString(body.equipmentId, "equipamento", { max: 80 });
      const userId = requireString(body.userId, "aluno", { max: 80 });

      const [machine, subject] = await Promise.all([
        getEquipment(database, lab.id, equipmentId),
        getUserById(database, userId),
      ]);
      if (!machine) return fail("not-found", "Equipamento não encontrado.", 404);
      if (!subject || subject.labId !== lab.id) {
        return fail("not-found", "Aluno não encontrado.", 404);
      }

      const expiresRaw = optionalString(body.expiresOn, "validade", 10);
      if (expiresRaw && !isDateKey(expiresRaw)) {
        return fail("invalid-date", "Validade inválida.");
      }

      await grantTraining(database, {
        equipmentId: machine.id,
        userId: subject.id,
        grantedBy: user.id,
        expiresAt: expiresRaw
          ? zonedToEpoch(addDays(expiresRaw, 1), 0, lab.timezone)
          : null,
        now,
      });
      return json({ ok: true }, 201);
    },
  },
  {
    method: "POST",
    pattern: "/api/admin/trainings/revoke",
    access: "staff",
    handler: async ({ request, database, now }) => {
      const body = await readJson<Record<string, unknown>>(request);
      const revoked = await revokeTraining(database, {
        equipmentId: requireString(body.equipmentId, "equipamento", { max: 80 }),
        userId: requireString(body.userId, "aluno", { max: 80 }),
        now,
      });
      if (!revoked) return fail("not-found", "Capacitação não encontrada.", 404);
      return json({ ok: true });
    },
  },

  /* --------------------------- equipamentos --------------------------- */
  {
    method: "POST",
    pattern: "/api/admin/equipment",
    access: "admin",
    handler: async ({ request, database, lab, now }) => {
      const body = await readJson<Record<string, unknown>>(request);
      const draft = parseEquipmentDraft(body);
      const windows = parseOperatingWindows(body.hours ?? []);

      const created = await createEquipment(database, { labId: lab.id, draft, now });
      if (created.status === "slug-taken") {
        return fail("slug-taken", "Já existe um equipamento com esse identificador.", 409);
      }
      await replaceHours(database, { equipmentId: created.id, windows });
      return json({ id: created.id }, 201);
    },
  },
  {
    method: "PUT",
    pattern: "/api/admin/equipment/:id",
    access: "admin",
    handler: async ({ request, database, lab, params, now }) => {
      const body = await readJson<Record<string, unknown>>(request);
      const draft = parseEquipmentDraft(body);
      const windows = parseOperatingWindows(body.hours ?? []);

      const updated = await updateEquipment(database, {
        labId: lab.id,
        equipmentId: params.id,
        draft,
        now,
      });
      if (!updated) return fail("not-found", "Equipamento não encontrado.", 404);
      await replaceHours(database, { equipmentId: params.id, windows });
      return json({ ok: true });
    },
  },

  /* ----------------------------- bloqueios ----------------------------- */
  {
    method: "GET",
    pattern: "/api/admin/closures",
    access: "staff",
    handler: async ({ database, lab, url, now }) => {
      const { from, to } = readRange(url, lab, now, 0);
      // Bloqueios interessam para a frente; a janela padrão olha 90 dias adiante.
      const closures = await listClosures(database, {
        labId: lab.id,
        from,
        to: Math.max(to, from + 90 * 24 * 60 * 60 * 1000),
      });
      return json({ closures });
    },
  },
  {
    method: "POST",
    pattern: "/api/admin/closures",
    access: "staff",
    handler: async ({ request, database, lab, user, now }) => {
      const body = await readJson<Record<string, unknown>>(request);
      const startsAt = requireInteger(body.startsAt, "início", {
        min: 0,
        max: Number.MAX_SAFE_INTEGER,
      });
      const endsAt = requireInteger(body.endsAt, "fim", {
        min: 0,
        max: Number.MAX_SAFE_INTEGER,
      });
      if (endsAt <= startsAt) {
        return fail("invalid-range", "O fim precisa ser depois do início.");
      }

      const equipmentId = optionalString(body.equipmentId, "equipamento", 80);
      if (equipmentId) {
        const machine = await getEquipment(database, lab.id, equipmentId);
        if (!machine) return fail("not-found", "Equipamento não encontrado.", 404);
      }

      const id = await createClosure(database, {
        labId: lab.id,
        equipmentId,
        startsAt,
        endsAt,
        reason: requireString(body.reason, "motivo", { max: 160 }),
        createdBy: user.id,
        now,
      });
      return json({ id }, 201);
    },
  },
  {
    method: "DELETE",
    pattern: "/api/admin/closures/:id",
    access: "staff",
    handler: async ({ database, lab, params }) => {
      const removed = await deleteClosure(database, {
        labId: lab.id,
        closureId: params.id,
      });
      if (!removed) return fail("not-found", "Bloqueio não encontrado.", 404);
      return json({ ok: true });
    },
  },
];

function checkInResponse(
  outcome: Awaited<ReturnType<typeof checkIn>>,
  equipmentName: string,
): Response {
  switch (outcome.status) {
    case "ok":
      return json({ sessionId: outcome.sessionId }, 201);
    case "equipment-busy":
      return fail(
        "equipment-busy",
        `${equipmentName} está com uma sessão aberta. Encerre a anterior antes.`,
        409,
      );
    case "user-busy":
      return fail(
        "user-busy",
        "Você já tem uma sessão aberta em outra máquina. Encerre-a primeiro.",
        409,
      );
    case "already-used":
      return fail("already-used", "Essa reserva já teve check-in.", 409);
  }
}

/* -------------------------------- entrada -------------------------------- */

export async function handleApiRequest(
  request: Request,
  env: Env,
  now: number = Date.now(),
): Promise<Response> {
  const url = new URL(request.url);

  if (request.method !== "GET" && !isSameOrigin(request)) {
    return fail("bad-origin", "Origem não permitida.", 403);
  }
  if (!env.DB) {
    return fail(
      "no-database",
      "Banco D1 não configurado. Rode as migrações antes de usar a API.",
      503,
    );
  }

  const database = d1Database(env.DB);

  try {
    const lab = await getPrimaryLab(database);
    if (!lab) {
      return fail(
        "not-seeded",
        "Nenhum laboratório cadastrado. Rode `npm run db:seed:local` (ou :remote).",
        503,
      );
    }

    const user = await resolveSessionUser(database, request, now);

    for (const route of publicRoutes) {
      if (route.method !== request.method) continue;
      const match = matchRoute(route.pattern, url.pathname);
      if (!match) continue;
      return await route.handler({
        request,
        url,
        params: match.params,
        database,
        lab,
        user,
        now,
        env,
      });
    }

    for (const route of routes) {
      if (route.method !== request.method) continue;
      const match = matchRoute(route.pattern, url.pathname);
      if (!match) continue;

      if (!user) {
        return fail("unauthenticated", "Entre na sua conta para continuar.", 401);
      }
      if (route.access === "staff" && !isStaff(user)) {
        return fail("forbidden", "Acesso restrito à equipe do laboratório.", 403);
      }
      if (route.access === "admin" && user.role !== "admin") {
        return fail("forbidden", "Acesso restrito a administradores.", 403);
      }

      return await route.handler({
        request,
        url,
        params: match.params,
        database,
        lab,
        user,
        now,
        env,
      });
    }

    return fail("not-found", "Rota não encontrada.", 404);
  } catch (error) {
    if (error instanceof HttpError) {
      return fail(error.code, error.message, error.status);
    }
    // O detalhe vai para o log da Cloudflare; o cliente recebe só o genérico,
    // para uma mensagem de erro do SQLite não virar pista de ataque.
    console.error("Falha na API", error);
    return fail("internal", "Erro interno. Tente novamente.", 500);
  }
}

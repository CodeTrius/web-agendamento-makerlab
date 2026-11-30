import type {
  BookingView,
  EquipmentConfig,
  EquipmentSummary,
  OperatingWindow,
  SessionUser,
  Slot,
  StatsReport,
  UsageView,
  UserRole,
  UserStatus,
} from "../core/types.ts";

/** Cliente da API. Todo erro do servidor vira `ApiError` com o `code` original. */

export class ApiError extends Error {
  code: string;
  status: number;

  constructor(code: string, message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
  });

  if (!response.ok) {
    let code = "http-error";
    let message = `Falha na comunicação (${response.status}).`;
    try {
      const body = (await response.json()) as { code?: string; error?: string };
      code = body.code ?? code;
      message = body.error ?? message;
    } catch {
      // Resposta sem JSON: fica a mensagem genérica.
    }
    throw new ApiError(code, message, response.status);
  }

  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

function post<T>(path: string, body?: unknown): Promise<T> {
  return request<T>(path, {
    method: "POST",
    body: JSON.stringify(body ?? {}),
  });
}

export type SessionResponse = {
  user: SessionUser | null;
  lab: { id: string; name: string; timezone: string };
  allowedEmailDomains: string[];
  today: string;
  serverNow: number;
};

export type DayResponse = {
  equipment: EquipmentConfig;
  hours: OperatingWindow[];
  dateKey: string;
  slots: Slot[];
};

export type BookingsResponse = {
  upcoming: BookingView[];
  history: BookingView[];
  openSession: UsageView | null;
};

export type LabUser = SessionUser & {
  createdAt: number;
  lastLoginAt: number | null;
};

export type TrainingRecord = {
  equipmentId: string;
  userId: string;
  userName: string;
  userEnrollment: string | null;
  grantedAt: number;
  expiresAt: number | null;
  revokedAt: number | null;
};

export type ClosureRecord = {
  id: string;
  equipmentId: string | null;
  startsAt: number;
  endsAt: number;
  reason: string;
};

export const api = {
  session: () => request<SessionResponse>("/api/session"),

  register: (input: {
    name: string;
    email: string;
    enrollment: string | null;
    password: string;
  }) => post<{ user: SessionUser }>("/api/auth/register", input),

  login: (input: { email: string; password: string }) =>
    post<{ user: SessionUser }>("/api/auth/login", input),

  logout: () => post<{ ok: true }>("/api/auth/logout"),

  equipment: () => request<{ equipment: EquipmentSummary[] }>("/api/equipment"),

  day: (equipmentId: string, dateKey: string) =>
    request<DayResponse>(
      `/api/equipment/${encodeURIComponent(equipmentId)}/day?date=${dateKey}`,
    ),

  bookings: () => request<BookingsResponse>("/api/bookings"),

  createBooking: (input: {
    equipmentId: string;
    startsAt: number;
    endsAt: number;
    purpose: string;
  }) => post<{ booking: BookingView }>("/api/bookings", input),

  cancelBooking: (bookingId: string, reason: string) =>
    post<{ ok: true }>(
      `/api/bookings/${encodeURIComponent(bookingId)}/cancel`,
      { reason },
    ),

  checkInBooking: (bookingId: string) =>
    post<{ sessionId: string }>(
      `/api/bookings/${encodeURIComponent(bookingId)}/check-in`,
    ),

  checkInWalkIn: (input: { equipmentId: string; userId?: string }) =>
    post<{ sessionId: string }>("/api/usage/check-in", input),

  checkOut: (sessionId: string, notes: string) =>
    post<{ ok: true }>(
      `/api/usage/${encodeURIComponent(sessionId)}/check-out`,
      { notes },
    ),

  myUsage: () => request<{ sessions: UsageView[] }>("/api/usage/mine"),

  agenda: (dateKey: string) =>
    request<{ dateKey: string; bookings: BookingView[] }>(
      `/api/lab/agenda?date=${dateKey}`,
    ),

  labUsage: (from: string, to: string) =>
    request<{ from: number; to: number; sessions: UsageView[] }>(
      `/api/lab/usage?from=${from}&to=${to}`,
    ),

  report: (from: string, to: string) =>
    request<StatsReport>(`/api/lab/report?from=${from}&to=${to}`),

  users: () => request<{ users: LabUser[] }>("/api/admin/users"),

  setUserAccess: (userId: string, role: UserRole, status: UserStatus) =>
    post<{ ok: true }>(`/api/admin/users/${encodeURIComponent(userId)}/access`, {
      role,
      status,
    }),

  trainings: (equipmentId?: string) =>
    request<{ trainings: TrainingRecord[] }>(
      `/api/admin/trainings${equipmentId ? `?equipmentId=${encodeURIComponent(equipmentId)}` : ""}`,
    ),

  grantTraining: (input: {
    equipmentId: string;
    userId: string;
    expiresOn?: string | null;
  }) => post<{ ok: true }>("/api/admin/trainings", input),

  revokeTraining: (input: { equipmentId: string; userId: string }) =>
    post<{ ok: true }>("/api/admin/trainings/revoke", input),

  closures: () => request<{ closures: ClosureRecord[] }>("/api/admin/closures"),

  createClosure: (input: {
    equipmentId: string | null;
    startsAt: number;
    endsAt: number;
    reason: string;
  }) => post<{ id: string }>("/api/admin/closures", input),

  deleteClosure: (closureId: string) =>
    request<{ ok: true }>(
      `/api/admin/closures/${encodeURIComponent(closureId)}`,
      { method: "DELETE" },
    ),
};

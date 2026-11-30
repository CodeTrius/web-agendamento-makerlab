/**
 * Tipos compartilhados entre o Worker e o front-end. Ficam num módulo só para
 * que uma mudança no formato da API quebre a compilação do cliente na hora, em
 * vez de virar um `undefined` em produção.
 */

export type UserRole = "student" | "operator" | "admin";
export type UserStatus = "active" | "suspended";

export type EquipmentCategory =
  | "laser"
  | "printer3d"
  | "electronics"
  | "drill"
  | "computer"
  | "other";

export type EquipmentStatus = "available" | "maintenance" | "retired";

export type BookingStatus = "confirmed" | "cancelled" | "completed" | "no_show";

export type SessionUser = {
  id: string;
  labId: string;
  email: string;
  name: string;
  enrollment: string | null;
  role: UserRole;
  status: UserStatus;
};

export type LabInfo = {
  id: string;
  name: string;
  timezone: string;
};

export type OperatingWindow = {
  weekday: number;
  opensMinute: number;
  closesMinute: number;
};

export type Interval = {
  startsAt: number;
  endsAt: number;
};

export type EquipmentConfig = {
  id: string;
  name: string;
  slug: string;
  category: EquipmentCategory;
  description: string;
  location: string;
  slotMinutes: number;
  minSlots: number;
  maxSlots: number;
  maxActiveBookingsPerUser: number;
  horizonDays: number;
  leadTimeMinutes: number;
  requiresTraining: boolean;
  status: EquipmentStatus;
  color: string;
  sortOrder: number;
};

export type EquipmentSummary = EquipmentConfig & {
  hours: OperatingWindow[];
  /** O usuário logado está liberado para agendar esta máquina. */
  viewerCanBook: boolean;
  /** Motivo do bloqueio, quando `viewerCanBook` é falso. */
  blockedReason: string | null;
};

/**
 * Estado de um slot na grade do dia.
 * - `free`: livre para reservar
 * - `mine`: reserva do próprio usuário
 * - `booked`: reservado por outra pessoa
 * - `closed`: manutenção, bloqueio ou máquina indisponível
 * - `past`: já passou, ou está dentro da antecedência mínima
 */
export type SlotState = "free" | "mine" | "booked" | "closed" | "past";

export type Slot = {
  startsAt: number;
  endsAt: number;
  startMinute: number;
  endMinute: number;
  state: SlotState;
  bookingId: string | null;
  /** Nome de quem reservou. Só é preenchido para operador e admin. */
  bookedBy: string | null;
  /** Motivo do fechamento, quando `state` é `closed`. */
  note: string | null;
};

export type BookingView = {
  id: string;
  equipmentId: string;
  equipmentName: string;
  equipmentColor: string;
  userId: string;
  userName: string;
  userEnrollment: string | null;
  startsAt: number;
  endsAt: number;
  status: BookingStatus;
  purpose: string;
  /** Sessão de uso vinculada, quando já houve check-in. */
  checkedInAt: number | null;
  checkedOutAt: number | null;
};

export type UsageView = {
  id: string;
  equipmentId: string;
  equipmentName: string;
  userId: string;
  userName: string;
  bookingId: string | null;
  checkedInAt: number;
  checkedOutAt: number | null;
  durationMinutes: number | null;
  notes: string;
};

export type EquipmentStats = {
  equipmentId: string;
  equipmentName: string;
  equipmentColor: string;
  /** Sessões concluídas (check-out feito). */
  sessions: number;
  /** Sessões ainda abertas no período. */
  openSessions: number;
  /** Minutos de máquina somados das sessões concluídas. */
  minutes: number;
  /** Alunos distintos que usaram a máquina no período. */
  distinctUsers: number;
  bookingsConfirmed: number;
  bookingsCancelled: number;
  /** Reservas cujo horário passou sem nenhum check-in. */
  noShows: number;
};

export type UserStats = {
  userId: string;
  userName: string;
  userEnrollment: string | null;
  sessions: number;
  minutes: number;
  noShows: number;
};

export type StatsReport = {
  from: number;
  to: number;
  byEquipment: EquipmentStats[];
  byUser: UserStats[];
  totals: {
    sessions: number;
    minutes: number;
    distinctUsers: number;
    noShows: number;
  };
};

/** Envelope de erro da API. `code` é estável; `message` é para o usuário. */
export type ApiError = {
  error: string;
  code: string;
};

import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

/**
 * Todos os instantes são epoch em milissegundos (INTEGER). Horário de parede
 * ("das 14h às 15h") nunca é gravado como texto: o fuso do laboratório mora em
 * `labs.timezone` e a conversão acontece em `core/time.ts`. Guardar epoch é o
 * que permite testar sobreposição de reservas com um simples `<` e `>`.
 */

/**
 * O laboratório. A tabela existe mesmo havendo um só makerspace porque a regra
 * de cadastro (domínio de e-mail aceito) e o fuso são propriedades dele, não do
 * processo — e porque abrir o segundo lab não deve exigir migração.
 */
export const labs = sqliteTable("labs", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull(),
  timezone: text("timezone").notNull(),
  /**
   * Domínios de e-mail aceitos no cadastro, separados por vírgula
   * (ex.: "aluno.ifsc.edu.br,ifsc.edu.br"). Vazio libera qualquer domínio.
   */
  allowedEmailDomains: text("allowed_email_domains").notNull(),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

/**
 * Contas. O e-mail é único no sistema inteiro, e não por laboratório: o login
 * acontece antes de saber qual lab é o do usuário, então o mesmo e-mail em dois
 * labs tornaria a autenticação ambígua.
 */
export const users = sqliteTable(
  "users",
  {
    id: text("id").primaryKey(),
    labId: text("lab_id").notNull(),
    email: text("email").notNull(),
    name: text("name").notNull(),
    /** Matrícula. Opcional porque técnicos e professores nem sempre têm uma. */
    enrollment: text("enrollment"),
    /** Formato pbkdf2$sha256$<iterações>$<salt b64>$<hash b64>. */
    passwordHash: text("password_hash").notNull(),
    role: text("role", { enum: ["student", "operator", "admin"] }).notNull(),
    status: text("status", { enum: ["active", "suspended"] }).notNull(),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
    lastLoginAt: integer("last_login_at"),
  },
  (table) => [
    uniqueIndex("users_email_idx").on(table.email),
    index("users_lab_idx").on(table.labId, table.status),
  ],
);

/**
 * Sessões. Guardamos o SHA-256 do token, nunca o token: um vazamento do banco
 * não pode ser transformado em cookie válido. A linha some no logout, e a
 * expiração é conferida na leitura para o caso de a limpeza não ter rodado.
 */
export const sessions = sqliteTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    tokenHash: text("token_hash").notNull(),
    expiresAt: integer("expires_at").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    uniqueIndex("sessions_token_idx").on(table.tokenHash),
    index("sessions_user_idx").on(table.userId, table.expiresAt),
  ],
);

/**
 * Cada máquina agendável. Uma unidade física por linha: dois cortes a laser são
 * duas linhas, porque a agenda de um não bloqueia a do outro.
 */
export const equipment = sqliteTable(
  "equipment",
  {
    id: text("id").primaryKey(),
    labId: text("lab_id").notNull(),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    category: text("category", {
      enum: ["laser", "printer3d", "electronics", "drill", "computer", "other"],
    }).notNull(),
    description: text("description").notNull(),
    location: text("location").notNull(),
    /** Granularidade da grade. Toda reserva é um múltiplo disto. */
    slotMinutes: integer("slot_minutes").notNull(),
    minSlots: integer("min_slots").notNull(),
    maxSlots: integer("max_slots").notNull(),
    /** Teto de reservas futuras por aluno, para uma turma não travar a agenda. */
    maxActiveBookingsPerUser: integer("max_active_bookings_per_user").notNull(),
    /** Até quantos dias à frente a agenda fica aberta. */
    horizonDays: integer("horizon_days").notNull(),
    /** Antecedência mínima em minutos; 0 permite reservar o slot que começa agora. */
    leadTimeMinutes: integer("lead_time_minutes").notNull(),
    requiresTraining: integer("requires_training", { mode: "boolean" }).notNull(),
    status: text("status", {
      enum: ["available", "maintenance", "retired"],
    }).notNull(),
    /** Cor de destaque na interface, em hex. */
    color: text("color").notNull(),
    sortOrder: integer("sort_order").notNull(),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("equipment_slug_idx").on(table.labId, table.slug),
    index("equipment_lab_idx").on(table.labId, table.status),
  ],
);

/**
 * Janelas de funcionamento por dia da semana (0 = domingo). Vários intervalos
 * no mesmo dia são várias linhas — é assim que se fecha para o almoço sem
 * inventar um campo "pausa".
 */
export const equipmentHours = sqliteTable(
  "equipment_hours",
  {
    id: text("id").primaryKey(),
    equipmentId: text("equipment_id").notNull(),
    weekday: integer("weekday").notNull(),
    /** Minutos desde a meia-noite, no fuso do laboratório. */
    opensMinute: integer("opens_minute").notNull(),
    closesMinute: integer("closes_minute").notNull(),
  },
  (table) => [index("equipment_hours_idx").on(table.equipmentId, table.weekday)],
);

/**
 * Bloqueios: manutenção, feriado, aula fechada. `equipmentId` nulo bloqueia o
 * laboratório inteiro, o que evita recadastrar o mesmo feriado em cada máquina.
 */
export const closures = sqliteTable(
  "closures",
  {
    id: text("id").primaryKey(),
    labId: text("lab_id").notNull(),
    equipmentId: text("equipment_id"),
    startsAt: integer("starts_at").notNull(),
    endsAt: integer("ends_at").notNull(),
    reason: text("reason").notNull(),
    createdBy: text("created_by").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    index("closures_lab_idx").on(table.labId, table.startsAt),
    index("closures_equipment_idx").on(table.equipmentId, table.startsAt),
  ],
);

/**
 * Capacitação do aluno numa máquina. Só vira exigência quando
 * `equipment.requiresTraining` está ligado — é o caso do corte a laser. A linha
 * nunca é apagada: revogar preenche `revokedAt`, para o histórico continuar
 * mostrando que a pessoa já foi treinada um dia.
 */
export const trainings = sqliteTable(
  "trainings",
  {
    equipmentId: text("equipment_id").notNull(),
    userId: text("user_id").notNull(),
    grantedBy: text("granted_by").notNull(),
    grantedAt: integer("granted_at").notNull(),
    expiresAt: integer("expires_at"),
    revokedAt: integer("revoked_at"),
  },
  (table) => [
    primaryKey({ columns: [table.equipmentId, table.userId] }),
    index("trainings_user_idx").on(table.userId, table.revokedAt),
  ],
);

/**
 * A reserva. Cancelar não apaga a linha: o histórico precisa distinguir "nunca
 * reservou" de "reservou e desmarcou", e a taxa de cancelamento é justamente um
 * dos números que o laboratório quer olhar.
 *
 * SQLite não tem constraint de exclusão por intervalo, então a garantia de não
 * sobreposição não está aqui — está no INSERT condicional de
 * `server/repository.ts`, que só grava se nenhuma reserva ativa cruzar a faixa.
 */
export const bookings = sqliteTable(
  "bookings",
  {
    id: text("id").primaryKey(),
    labId: text("lab_id").notNull(),
    equipmentId: text("equipment_id").notNull(),
    userId: text("user_id").notNull(),
    startsAt: integer("starts_at").notNull(),
    endsAt: integer("ends_at").notNull(),
    status: text("status", {
      enum: ["confirmed", "cancelled", "completed", "no_show"],
    }).notNull(),
    /** O que o aluno vai fazer. Ajuda o técnico a preparar material e a triar filas. */
    purpose: text("purpose").notNull(),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
    cancelledAt: integer("cancelled_at"),
    cancelledBy: text("cancelled_by"),
    cancelReason: text("cancel_reason"),
  },
  (table) => [
    // Índice que sustenta a consulta de disponibilidade e o teste de sobreposição.
    index("bookings_equipment_window_idx").on(
      table.equipmentId,
      table.startsAt,
      table.endsAt,
    ),
    index("bookings_user_idx").on(table.userId, table.startsAt),
    index("bookings_lab_idx").on(table.labId, table.startsAt),
  ],
);

/**
 * Uso real da máquina, medido por check-in/check-out. Fica separado de
 * `bookings` de propósito: reserva é intenção, sessão é o que de fato ocorreu.
 * Misturar as duas é o que faz um painel contar como "uso" quem não apareceu.
 *
 * `bookingId` nulo representa uso sem reserva (o aluno chegou e a máquina
 * estava livre), que também precisa entrar na conta de horas do equipamento.
 */
export const usageSessions = sqliteTable(
  "usage_sessions",
  {
    id: text("id").primaryKey(),
    labId: text("lab_id").notNull(),
    equipmentId: text("equipment_id").notNull(),
    userId: text("user_id").notNull(),
    bookingId: text("booking_id"),
    checkedInAt: integer("checked_in_at").notNull(),
    checkedOutAt: integer("checked_out_at"),
    /**
     * Duração materializada no check-out. Redundante em relação aos dois
     * instantes, e proposital: os relatórios somam horas de máquina sem
     * recalcular data linha a linha.
     */
    durationMinutes: integer("duration_minutes"),
    notes: text("notes").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    index("usage_equipment_idx").on(table.equipmentId, table.checkedInAt),
    index("usage_user_idx").on(table.userId, table.checkedInAt),
    index("usage_lab_idx").on(table.labId, table.checkedInAt),
    // Sustenta a busca pela sessão ainda aberta de um equipamento.
    index("usage_open_idx").on(table.equipmentId, table.checkedOutAt),
  ],
);

export type LabRow = typeof labs.$inferSelect;
export type UserRow = typeof users.$inferSelect;
export type EquipmentRow = typeof equipment.$inferSelect;
export type BookingRow = typeof bookings.$inferSelect;
export type UsageSessionRow = typeof usageSessions.$inferSelect;

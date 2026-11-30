import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

import { nodeSqliteDatabase } from "../db/adapters.ts";
import { hashPassword } from "../core/crypto.ts";
import { zonedToEpoch } from "../core/time.ts";

/**
 * O DDL vem dos arquivos gerados pelo drizzle-kit, não de uma cópia escrita à
 * mão: o teste exercita exatamente o esquema que o D1 vai receber. Se alguém
 * mudar `db/schema.ts` e esquecer de gerar a migração, os testes quebram.
 */
export function createDatabase() {
  const directory = new URL("../drizzle/", import.meta.url);
  const migrations = readdirSync(directory)
    .filter((name) => name.endsWith(".sql"))
    .sort();
  assert.ok(migrations.length > 0, "nenhuma migração gerada em drizzle/");

  const sqlite = new DatabaseSync(":memory:");
  for (const migration of migrations) {
    const sql = readFileSync(new URL(migration, directory), "utf-8");
    for (const statement of sql.split("--> statement-breakpoint")) {
      const trimmed = statement.trim();
      if (trimmed) sqlite.exec(trimmed);
    }
  }
  return nodeSqliteDatabase(sqlite);
}

export const TIMEZONE = "America/Sao_Paulo";
export const LAB_ID = "lab_test";

/** Segunda-feira, para os testes caírem sempre em dia útil. */
export const MONDAY = "2026-08-24";

export function at(dateKey, minuteOfDay) {
  return zonedToEpoch(dateKey, minuteOfDay, TIMEZONE);
}

export function hours(hour, minute = 0) {
  return hour * 60 + minute;
}

export async function seedLab(database, overrides = {}) {
  const now = at(MONDAY, hours(7));
  await database.batch([
    {
      sql: `
        INSERT INTO labs (id, name, slug, timezone, allowed_email_domains, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `,
      params: [
        LAB_ID,
        "MAKER LAB",
        "maker-lab",
        TIMEZONE,
        overrides.allowedEmailDomains ?? "instituicao.edu.br",
        now,
        now,
      ],
    },
  ]);
  return { id: LAB_ID, name: "MAKER LAB", timezone: TIMEZONE };
}

/**
 * Corte a laser com os mesmos números da semente de produção: slots de 30 min,
 * até 2 h por reserva, 2 reservas futuras por aluno, seg–sex 08:00–12:00 e
 * 13:30–18:00.
 */
export async function seedLaser(database, overrides = {}) {
  const now = at(MONDAY, hours(7));
  const config = {
    id: "eqp_laser",
    slotMinutes: 30,
    minSlots: 1,
    maxSlots: 4,
    maxActiveBookingsPerUser: 2,
    horizonDays: 14,
    leadTimeMinutes: 0,
    requiresTraining: 1,
    status: "available",
    ...overrides,
  };

  await database.batch([
    {
      sql: `
        INSERT INTO equipment (
          id, lab_id, name, slug, category, description, location,
          slot_minutes, min_slots, max_slots, max_active_bookings_per_user,
          horizon_days, lead_time_minutes, requires_training, status, color,
          sort_order, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      params: [
        config.id,
        LAB_ID,
        "Corte a laser",
        config.id === "eqp_laser" ? "corte-a-laser" : config.id,
        "laser",
        "",
        "MAKER LAB",
        config.slotMinutes,
        config.minSlots,
        config.maxSlots,
        config.maxActiveBookingsPerUser,
        config.horizonDays,
        config.leadTimeMinutes,
        config.requiresTraining,
        config.status,
        "#e11d48",
        10,
        now,
        now,
      ],
    },
  ]);

  const windows = [];
  for (let weekday = 1; weekday <= 5; weekday += 1) {
    windows.push([weekday, hours(8), hours(12)]);
    windows.push([weekday, hours(13, 30), hours(18)]);
  }
  await database.batch(
    windows.map(([weekday, opens, closes], index) => ({
      sql: `
        INSERT INTO equipment_hours (id, equipment_id, weekday, opens_minute, closes_minute)
        VALUES (?, ?, ?, ?, ?)
      `,
      params: [`hrs_${config.id}_${index}`, config.id, weekday, opens, closes],
    })),
  );

  return config;
}

export async function seedUser(database, overrides = {}) {
  const now = at(MONDAY, hours(7));
  const id = overrides.id ?? "usr_aluno";
  await database.batch([
    {
      sql: `
        INSERT INTO users (
          id, lab_id, email, name, enrollment, password_hash,
          role, status, created_at, updated_at, last_login_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
      `,
      params: [
        id,
        LAB_ID,
        overrides.email ?? `${id}@instituicao.edu.br`,
        overrides.name ?? "Aluno de Teste",
        overrides.enrollment ?? "2026001",
        overrides.passwordHash ?? (await hashPassword("senha1234", 1000)),
        overrides.role ?? "student",
        overrides.status ?? "active",
        now,
        now,
      ],
    },
  ]);
  return { id, labId: LAB_ID, role: overrides.role ?? "student" };
}

export async function grantLaserTraining(database, userId, equipmentId = "eqp_laser") {
  const now = at(MONDAY, hours(7));
  await database.batch([
    {
      sql: `
        INSERT INTO trainings (equipment_id, user_id, granted_by, granted_at, expires_at, revoked_at)
        VALUES (?, ?, ?, ?, NULL, NULL)
      `,
      params: [equipmentId, userId, "usr_admin", now],
    },
  ]);
}

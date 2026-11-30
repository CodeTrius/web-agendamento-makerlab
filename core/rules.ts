import {
  MINUTE_MS,
  daysBetween,
  epochToZoned,
  formatMinute,
  intervalsOverlap,
  zonedToEpoch,
} from "./time.ts";
import type { EquipmentConfig, Interval, OperatingWindow } from "./types.ts";

/**
 * Regras de uma solicitação de reserva. Tudo aqui é decidível com o que já foi
 * lido do banco — e, de propósito, a colisão com outra reserva NÃO está aqui.
 *
 * O motivo é concorrência: entre "conferi que está livre" e "gravei", outro
 * aluno pode ter gravado. Verificar colisão em memória daria uma resposta
 * bonita e errada. Quem garante a exclusão é o INSERT condicional do
 * repositório, que é atômico. Estas regras cuidam do resto, que não depende de
 * quem chegou primeiro.
 */

export type RuleFailure = {
  code: string;
  message: string;
};

export type BookingRequest = {
  equipment: EquipmentConfig;
  hours: readonly OperatingWindow[];
  closures: readonly Interval[];
  startsAt: number;
  endsAt: number;
  timeZone: string;
  now: number;
  /** Reservas futuras que o aluno já tem nesta máquina. */
  activeBookings: number;
  /** Resultado da checagem de capacitação, já resolvida pelo repositório. */
  hasTraining: boolean;
};

function fail(code: string, message: string): RuleFailure {
  return { code, message };
}

/** Devolve a primeira regra violada, ou `null` quando a reserva é válida. */
export function validateBookingRequest(
  request: BookingRequest,
): RuleFailure | null {
  const {
    equipment,
    hours,
    closures,
    startsAt,
    endsAt,
    timeZone,
    now,
    activeBookings,
    hasTraining,
  } = request;

  if (!Number.isFinite(startsAt) || !Number.isFinite(endsAt)) {
    return fail("invalid-range", "Horário inválido.");
  }

  if (equipment.status === "retired") {
    return fail("equipment-retired", `${equipment.name} não está mais em operação.`);
  }
  if (equipment.status === "maintenance") {
    return fail(
      "equipment-maintenance",
      `${equipment.name} está em manutenção e não aceita reservas.`,
    );
  }

  const durationMinutes = (endsAt - startsAt) / MINUTE_MS;
  if (durationMinutes <= 0) {
    return fail("invalid-range", "O fim da reserva precisa ser depois do início.");
  }
  if (!Number.isInteger(durationMinutes / equipment.slotMinutes)) {
    return fail(
      "invalid-duration",
      `A duração precisa ser múltipla de ${equipment.slotMinutes} minutos.`,
    );
  }

  const slots = durationMinutes / equipment.slotMinutes;
  if (slots < equipment.minSlots) {
    return fail(
      "duration-too-short",
      `A reserva mínima é de ${equipment.minSlots * equipment.slotMinutes} minutos.`,
    );
  }
  if (slots > equipment.maxSlots) {
    return fail(
      "duration-too-long",
      `A reserva máxima é de ${equipment.maxSlots * equipment.slotMinutes} minutos.`,
    );
  }

  if (startsAt < now + equipment.leadTimeMinutes * MINUTE_MS) {
    return fail(
      "too-late",
      equipment.leadTimeMinutes > 0
        ? `Reserve com pelo menos ${equipment.leadTimeMinutes} minutos de antecedência.`
        : "Esse horário já começou.",
    );
  }

  const startZoned = epochToZoned(startsAt, timeZone);
  const nowZoned = epochToZoned(now, timeZone);
  const horizon = daysBetween(nowZoned.dateKey, startZoned.dateKey);
  if (horizon > equipment.horizonDays) {
    return fail(
      "beyond-horizon",
      `A agenda abre com ${equipment.horizonDays} dias de antecedência.`,
    );
  }

  // A duração é somada em minutos de parede, e não em epoch, para o fim da
  // reserva cair no mesmo dia civil mesmo numa virada de horário de verão.
  const endMinute = startZoned.minuteOfDay + durationMinutes;
  if (zonedToEpoch(startZoned.dateKey, endMinute, timeZone) !== endsAt) {
    return fail(
      "invalid-range",
      "O intervalo não corresponde a um horário válido do laboratório.",
    );
  }

  const window = hours.find(
    (candidate) =>
      candidate.weekday === startZoned.weekday &&
      startZoned.minuteOfDay >= candidate.opensMinute &&
      endMinute <= candidate.closesMinute,
  );
  if (!window) {
    return fail(
      "outside-hours",
      "Esse horário está fora do funcionamento do equipamento.",
    );
  }

  // O alinhamento é medido a partir da abertura da janela, não da meia-noite:
  // uma janela que abre 08:15 com slots de 30 min oferece 08:15, 08:45, …
  if ((startZoned.minuteOfDay - window.opensMinute) % equipment.slotMinutes !== 0) {
    return fail(
      "misaligned",
      `Os horários começam de ${equipment.slotMinutes} em ${equipment.slotMinutes} minutos a partir das ${formatMinute(window.opensMinute)}.`,
    );
  }

  const closure = closures.find((candidate) =>
    intervalsOverlap(startsAt, endsAt, candidate.startsAt, candidate.endsAt),
  );
  if (closure) {
    return fail("closed", "O laboratório está fechado nesse horário.");
  }

  if (equipment.requiresTraining && !hasTraining) {
    return fail(
      "training-required",
      `É preciso fazer a capacitação de ${equipment.name} antes de agendar. Procure a equipe do laboratório.`,
    );
  }

  if (activeBookings >= equipment.maxActiveBookingsPerUser) {
    return fail(
      "quota-exceeded",
      `Você já tem ${activeBookings} reserva(s) futura(s) de ${equipment.name}. Cancele uma para agendar outra.`,
    );
  }

  return null;
}

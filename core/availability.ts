import {
  MINUTE_MS,
  intervalsOverlap,
  weekdayOf,
  zonedToEpoch,
  type DateKey,
} from "./time.ts";
import type {
  EquipmentConfig,
  Interval,
  OperatingWindow,
  Slot,
} from "./types.ts";

/**
 * Montagem da grade de horários de um dia. É função pura: recebe as reservas e
 * os bloqueios já lidos do banco e devolve a grade. Manter isso fora do
 * repositório é o que permite testar a virada do dia, o horário de almoço e o
 * bloqueio parcial sem subir banco nenhum.
 */

export type BookedInterval = Interval & {
  bookingId: string;
  userId: string;
  userName: string;
};

export type ClosedInterval = Interval & {
  reason: string;
};

export type AvailabilityInput = {
  equipment: EquipmentConfig;
  /** Janelas de funcionamento de todos os dias; o filtro por dia é aqui dentro. */
  hours: readonly OperatingWindow[];
  bookings: readonly BookedInterval[];
  closures: readonly ClosedInterval[];
  dateKey: DateKey;
  timeZone: string;
  now: number;
  /** Quem está olhando, para distinguir "minha reserva" de "ocupado". */
  viewerId: string | null;
  /** Operador e admin veem de quem é cada reserva; aluno, não. */
  revealNames: boolean;
};

export function buildDaySlots(input: AvailabilityInput): Slot[] {
  const {
    equipment,
    hours,
    bookings,
    closures,
    dateKey,
    timeZone,
    now,
    viewerId,
    revealNames,
  } = input;

  const weekday = weekdayOf(dateKey);
  const windows = hours
    .filter((window) => window.weekday === weekday)
    .slice()
    .sort((a, b) => a.opensMinute - b.opensMinute);

  // Máquina em manutenção não gera grade vazia: gera a grade toda fechada, para
  // o aluno ver que o horário existe e que hoje ele não está disponível.
  const machineClosed = equipment.status !== "available";
  const bookableFrom = now + equipment.leadTimeMinutes * MINUTE_MS;

  const slots: Slot[] = [];

  for (const window of windows) {
    if (window.closesMinute <= window.opensMinute) continue;

    for (
      let startMinute = window.opensMinute;
      startMinute + equipment.slotMinutes <= window.closesMinute;
      startMinute += equipment.slotMinutes
    ) {
      const endMinute = startMinute + equipment.slotMinutes;
      const startsAt = zonedToEpoch(dateKey, startMinute, timeZone);
      const endsAt = zonedToEpoch(dateKey, endMinute, timeZone);

      const booking = bookings.find((candidate) =>
        intervalsOverlap(startsAt, endsAt, candidate.startsAt, candidate.endsAt),
      );
      const closure = closures.find((candidate) =>
        intervalsOverlap(startsAt, endsAt, candidate.startsAt, candidate.endsAt),
      );

      // A ordem importa. A reserva vem antes do bloqueio porque um bloqueio
      // criado depois não pode fazer a reserva já existente sumir da tela de
      // quem reservou — ela precisa continuar visível para ser cancelada.
      let state: Slot["state"];
      let note: string | null = null;

      if (booking) {
        state = booking.userId === viewerId ? "mine" : "booked";
      } else if (endsAt <= now) {
        state = "past";
      } else if (machineClosed) {
        state = "closed";
        note =
          equipment.status === "maintenance"
            ? "Em manutenção"
            : "Fora de operação";
      } else if (closure) {
        state = "closed";
        note = closure.reason;
      } else if (startsAt < bookableFrom) {
        // Já começou, ou está dentro da antecedência mínima exigida.
        state = "past";
      } else {
        state = "free";
      }

      slots.push({
        startsAt,
        endsAt,
        startMinute,
        endMinute,
        state,
        bookingId: booking?.bookingId ?? null,
        bookedBy:
          booking && (revealNames || booking.userId === viewerId)
            ? booking.userName
            : null,
        note,
      });
    }
  }

  return slots.sort((a, b) => a.startsAt - b.startsAt);
}

/**
 * Sequências contíguas de slots livres a partir de um índice, limitadas pelo
 * máximo de slots por reserva. É o que a interface usa para oferecer "1h" ou
 * "2h" a partir do horário que o aluno clicou, sem deixar escolher uma duração
 * que atravessa um slot ocupado.
 */
export function maxContiguousFreeSlots(
  slots: readonly Slot[],
  startIndex: number,
  limit: number,
): number {
  let count = 0;
  for (let index = startIndex; index < slots.length && count < limit; index += 1) {
    const slot = slots[index];
    if (slot.state !== "free") break;
    // Um buraco na grade (fechamento para o almoço) interrompe a sequência:
    // dois slots só são contíguos se o fim de um for o começo do outro.
    if (index > startIndex && slots[index - 1].endsAt !== slot.startsAt) break;
    count += 1;
  }
  return count;
}

/**
 * Conversão entre instante absoluto (epoch ms) e horário de parede do
 * laboratório. O Worker roda em UTC, o aluno pensa em "quinta às 14h", e o
 * banco guarda epoch — esta é a única camada onde os três se encontram.
 *
 * Nada aqui depende de o servidor estar no fuso do laboratório, o que é
 * essencial: na Cloudflare ele nunca está.
 */

export const MINUTE_MS = 60_000;
export const DAY_MINUTES = 24 * 60;

/** Data civil no fuso do laboratório, no formato `YYYY-MM-DD`. */
export type DateKey = string;

export type ZonedInstant = {
  dateKey: DateKey;
  /** Minutos desde a meia-noite local. */
  minuteOfDay: number;
  /** 0 = domingo … 6 = sábado. */
  weekday: number;
};

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  const cached = formatters.get(timeZone);
  if (cached) return cached;
  const created = new Intl.DateTimeFormat("en-US", {
    timeZone,
    // `hourCycle: "h23"` evita a meia-noite virar "24" em algumas versões do ICU.
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  formatters.set(timeZone, created);
  return created;
}

function partsOf(epochMs: number, timeZone: string) {
  const parts = formatterFor(timeZone).formatToParts(new Date(epochMs));
  const read = (type: Intl.DateTimeFormatPartTypes) => {
    const part = parts.find((candidate) => candidate.type === type);
    if (!part) throw new Error(`O fuso ${timeZone} não forneceu o campo ${type}.`);
    return Number(part.value);
  };
  return {
    year: read("year"),
    month: read("month"),
    day: read("day"),
    hour: read("hour"),
    minute: read("minute"),
    second: read("second"),
  };
}

function pad(value: number, width: number): string {
  return String(value).padStart(width, "0");
}

export function makeDateKey(year: number, month: number, day: number): DateKey {
  return `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`;
}

export function isDateKey(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  // Rejeita 31 de fevereiro: a normalização do Date revelaria outro mês.
  const probe = new Date(Date.UTC(year, month - 1, day));
  return probe.getUTCMonth() === month - 1 && probe.getUTCDate() === day;
}

/** Deslocamento do fuso em relação ao UTC, em ms, no instante informado. */
export function zoneOffsetMs(epochMs: number, timeZone: string): number {
  const parts = partsOf(epochMs, timeZone);
  const asUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
  // O formatador descarta milissegundos; truncar os dois lados mantém o
  // deslocamento como um múltiplo exato de segundo.
  return asUtc - Math.floor(epochMs / 1000) * 1000;
}

/**
 * Horário de parede → instante absoluto.
 *
 * O deslocamento é aplicado duas vezes de propósito: a primeira estimativa usa
 * o deslocamento do instante "ingênuo", que pode cair do lado errado de uma
 * virada de horário de verão; a segunda usa o deslocamento já no instante
 * corrigido. Sem essa segunda passada, um agendamento no dia da virada erraria
 * em uma hora — o Brasil não tem mais horário de verão, mas o código atende
 * qualquer fuso que a instituição configure.
 */
export function zonedToEpoch(
  dateKey: DateKey,
  minuteOfDay: number,
  timeZone: string,
): number {
  const [year, month, day] = dateKey.split("-").map(Number);
  const naive = Date.UTC(year, month - 1, day, 0, minuteOfDay);
  const firstPass = naive - zoneOffsetMs(naive, timeZone);
  return naive - zoneOffsetMs(firstPass, timeZone);
}

/** Instante absoluto → horário de parede do laboratório. */
export function epochToZoned(epochMs: number, timeZone: string): ZonedInstant {
  const parts = partsOf(epochMs, timeZone);
  const dateKey = makeDateKey(parts.year, parts.month, parts.day);
  return {
    dateKey,
    minuteOfDay: parts.hour * 60 + parts.minute,
    weekday: weekdayOf(dateKey),
  };
}

export function dateKeyOf(epochMs: number, timeZone: string): DateKey {
  const parts = partsOf(epochMs, timeZone);
  return makeDateKey(parts.year, parts.month, parts.day);
}

/**
 * Dia da semana de uma data civil. Calculado em UTC porque `dateKey` já é uma
 * data pura — sem hora, não há fuso que possa deslocá-la para o dia vizinho.
 */
export function weekdayOf(dateKey: DateKey): number {
  const [year, month, day] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

/** Aritmética em dias civis, não em epoch: 24h nem sempre é um dia. */
export function addDays(dateKey: DateKey, days: number): DateKey {
  const [year, month, day] = dateKey.split("-").map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, day + days));
  return makeDateKey(
    shifted.getUTCFullYear(),
    shifted.getUTCMonth() + 1,
    shifted.getUTCDate(),
  );
}

export function daysBetween(from: DateKey, to: DateKey): number {
  const parse = (key: DateKey) => {
    const [year, month, day] = key.split("-").map(Number);
    return Date.UTC(year, month - 1, day);
  };
  return Math.round((parse(to) - parse(from)) / (24 * 60 * MINUTE_MS));
}

/** Minutos desde a meia-noite → "HH:MM". */
export function formatMinute(minuteOfDay: number): string {
  const normalized = ((minuteOfDay % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
  return `${pad(Math.floor(normalized / 60), 2)}:${pad(normalized % 60, 2)}`;
}

/** "HH:MM" → minutos desde a meia-noite; `null` quando o texto não é um horário. */
export function parseMinute(value: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return hour * 60 + minute;
}

const WEEKDAY_LABELS = [
  "Domingo",
  "Segunda",
  "Terça",
  "Quarta",
  "Quinta",
  "Sexta",
  "Sábado",
] as const;

export function weekdayLabel(weekday: number): string {
  return WEEKDAY_LABELS[((weekday % 7) + 7) % 7];
}

/** "2026-08-20" → "qui, 20/08". Formato curto para cabeçalho de agenda. */
export function formatDateKeyShort(dateKey: DateKey): string {
  const [, month, day] = dateKey.split("-");
  const label = weekdayLabel(weekdayOf(dateKey)).slice(0, 3).toLowerCase();
  return `${label}, ${day}/${month}`;
}

export function formatDateKeyLong(dateKey: DateKey): string {
  const [year, month, day] = dateKey.split("-");
  return `${weekdayLabel(weekdayOf(dateKey))}, ${day}/${month}/${year}`;
}

/** Dois intervalos semiabertos se cruzam. Encostar não é cruzar. */
export function intervalsOverlap(
  aStart: number,
  aEnd: number,
  bStart: number,
  bEnd: number,
): boolean {
  return aStart < bEnd && bStart < aEnd;
}

import assert from "node:assert/strict";
import test from "node:test";

import {
  addDays,
  dateKeyOf,
  daysBetween,
  epochToZoned,
  formatMinute,
  isDateKey,
  parseMinute,
  weekdayOf,
  zoneOffsetMs,
  zonedToEpoch,
} from "../core/time.ts";

const SP = "America/Sao_Paulo";

test("converte horário de parede para instante e volta sem perder nada", () => {
  const epoch = zonedToEpoch("2026-08-24", 14 * 60, SP);
  const back = epochToZoned(epoch, SP);

  assert.equal(back.dateKey, "2026-08-24");
  assert.equal(back.minuteOfDay, 14 * 60);
  // 24/08/2026 é uma segunda-feira.
  assert.equal(back.weekday, 1);
});

test("o instante é absoluto: 14h em São Paulo são 17h UTC", () => {
  const epoch = zonedToEpoch("2026-08-24", 14 * 60, SP);
  assert.equal(new Date(epoch).toISOString(), "2026-08-24T17:00:00.000Z");
  assert.equal(zoneOffsetMs(epoch, SP), -3 * 60 * 60 * 1000);
});

test("o servidor em UTC lê a data local correta perto da meia-noite", () => {
  // 23h em São Paulo já é o dia seguinte em UTC. Se a data civil viesse do
  // relógio do servidor, a agenda mostraria o dia errado toda noite.
  const epoch = zonedToEpoch("2026-08-24", 23 * 60, SP);
  assert.equal(new Date(epoch).toISOString(), "2026-08-25T02:00:00.000Z");
  assert.equal(dateKeyOf(epoch, SP), "2026-08-24");
});

test("converte corretamente num fuso que ainda usa horário de verão", () => {
  // Nova York vira o relógio em 08/03/2026. Meio-dia continua sendo meio-dia
  // local nos dois lados da virada, com deslocamentos diferentes.
  const antes = zonedToEpoch("2026-03-07", 12 * 60, "America/New_York");
  const depois = zonedToEpoch("2026-03-09", 12 * 60, "America/New_York");

  assert.equal(new Date(antes).toISOString(), "2026-03-07T17:00:00.000Z");
  assert.equal(new Date(depois).toISOString(), "2026-03-09T16:00:00.000Z");

  assert.equal(epochToZoned(antes, "America/New_York").minuteOfDay, 12 * 60);
  assert.equal(epochToZoned(depois, "America/New_York").minuteOfDay, 12 * 60);
});

test("a aritmética de dias atravessa a virada do mês e o ano bissexto", () => {
  assert.equal(addDays("2026-08-31", 1), "2026-09-01");
  assert.equal(addDays("2026-01-01", -1), "2025-12-31");
  assert.equal(addDays("2028-02-28", 1), "2028-02-29");
  assert.equal(daysBetween("2026-08-24", "2026-09-07"), 14);
  assert.equal(daysBetween("2026-09-07", "2026-08-24"), -14);
});

test("reconhece o dia da semana de datas conhecidas", () => {
  assert.equal(weekdayOf("2026-08-23"), 0); // domingo
  assert.equal(weekdayOf("2026-08-24"), 1); // segunda
  assert.equal(weekdayOf("2026-08-29"), 6); // sábado
});

test("valida o formato de data e recusa dia inexistente", () => {
  assert.equal(isDateKey("2026-08-24"), true);
  assert.equal(isDateKey("2026-02-31"), false);
  assert.equal(isDateKey("2026-13-01"), false);
  assert.equal(isDateKey("24/08/2026"), false);
  assert.equal(isDateKey(""), false);
});

test("formata e interpreta minutos do dia", () => {
  assert.equal(formatMinute(0), "00:00");
  assert.equal(formatMinute(8 * 60), "08:00");
  assert.equal(formatMinute(13 * 60 + 30), "13:30");
  assert.equal(parseMinute("13:30"), 810);
  assert.equal(parseMinute("8:05"), 485);
  assert.equal(parseMinute("24:00"), null);
  assert.equal(parseMinute("abc"), null);
});

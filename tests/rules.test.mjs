import assert from "node:assert/strict";
import test from "node:test";

import { validateBookingRequest } from "../core/rules.ts";
import { zonedToEpoch } from "../core/time.ts";

const SP = "America/Sao_Paulo";
const MONDAY = "2026-08-24";
const SATURDAY = "2026-08-29";

const at = (minute, dateKey = MONDAY) => zonedToEpoch(dateKey, minute, SP);
const hm = (hour, minute = 0) => hour * 60 + minute;

const laser = {
  id: "eqp_laser",
  name: "Corte a laser",
  slug: "corte-a-laser",
  category: "laser",
  description: "",
  location: "",
  slotMinutes: 30,
  minSlots: 1,
  maxSlots: 4,
  maxActiveBookingsPerUser: 2,
  horizonDays: 14,
  leadTimeMinutes: 0,
  requiresTraining: true,
  status: "available",
  color: "#e11d48",
  sortOrder: 10,
};

const weekHours = [];
for (let weekday = 1; weekday <= 5; weekday += 1) {
  weekHours.push({ weekday, opensMinute: hm(8), closesMinute: hm(12) });
  weekHours.push({ weekday, opensMinute: hm(13, 30), closesMinute: hm(18) });
}

function check(overrides = {}) {
  return validateBookingRequest({
    equipment: laser,
    hours: weekHours,
    closures: [],
    startsAt: at(hm(9)),
    endsAt: at(hm(10)),
    timeZone: SP,
    now: at(hm(7)),
    activeBookings: 0,
    hasTraining: true,
    ...overrides,
  });
}

test("aceita uma reserva de 1 h dentro do expediente", () => {
  assert.equal(check(), null);
});

test("recusa duração que não é múltipla do slot", () => {
  const failure = check({ endsAt: at(hm(9, 40)) });
  assert.equal(failure.code, "invalid-duration");
});

test("recusa reserva mais longa que o máximo do equipamento", () => {
  // 4 slots de 30 min = 2 h é o teto; 2h30 precisa ser recusado.
  assert.equal(check({ endsAt: at(hm(11, 30)) }).code, "duration-too-long");
  assert.equal(check({ endsAt: at(hm(11)) }), null);
});

test("recusa fim antes ou igual ao início", () => {
  assert.equal(check({ endsAt: at(hm(9)) }).code, "invalid-range");
  assert.equal(check({ endsAt: at(hm(8)) }).code, "invalid-range");
});

test("recusa horário que atravessa o intervalo do almoço", () => {
  // 11:30 às 13:30 não cabe em nenhuma janela: a da manhã fecha às 12:00.
  const failure = check({ startsAt: at(hm(11, 30)), endsAt: at(hm(13, 30)) });
  assert.equal(failure.code, "outside-hours");
});

test("recusa horário depois do fechamento", () => {
  assert.equal(
    check({ startsAt: at(hm(17, 30)), endsAt: at(hm(18, 30)) }).code,
    "outside-hours",
  );
  // Terminar exatamente no fechamento é válido.
  assert.equal(check({ startsAt: at(hm(17, 30)), endsAt: at(hm(18)) }), null);
});

test("recusa dia sem funcionamento", () => {
  const failure = check({
    startsAt: at(hm(9), SATURDAY),
    endsAt: at(hm(10), SATURDAY),
    now: at(hm(7)),
  });
  assert.equal(failure.code, "outside-hours");
});

test("recusa início desalinhado da grade", () => {
  const failure = check({ startsAt: at(hm(9, 10)), endsAt: at(hm(9, 40)) });
  assert.equal(failure.code, "misaligned");
});

test("recusa horário que já começou", () => {
  const failure = check({ now: at(hm(9, 5)) });
  assert.equal(failure.code, "too-late");
});

test("exige a antecedência mínima quando o equipamento pede", () => {
  const equipment = { ...laser, leadTimeMinutes: 120 };
  assert.equal(check({ equipment, now: at(hm(8)) }).code, "too-late");
  assert.equal(check({ equipment, now: at(hm(6, 59)) }), null);
});

test("recusa data além do horizonte de agendamento", () => {
  const distante = "2026-09-21"; // 28 dias depois da segunda de referência
  const failure = check({
    startsAt: at(hm(9), distante),
    endsAt: at(hm(10), distante),
  });
  assert.equal(failure.code, "beyond-horizon");
});

test("recusa horário coberto por bloqueio", () => {
  const failure = check({
    closures: [{ startsAt: at(hm(9, 30)), endsAt: at(hm(12)) }],
  });
  assert.equal(failure.code, "closed");
});

test("exige capacitação quando o equipamento pede", () => {
  assert.equal(check({ hasTraining: false }).code, "training-required");
  // Máquina sem exigência de capacitação libera qualquer aluno.
  assert.equal(
    check({ equipment: { ...laser, requiresTraining: false }, hasTraining: false }),
    null,
  );
});

test("respeita o teto de reservas futuras por aluno", () => {
  assert.equal(check({ activeBookings: 1 }), null);
  assert.equal(check({ activeBookings: 2 }).code, "quota-exceeded");
});

test("recusa reserva em máquina em manutenção ou desativada", () => {
  assert.equal(
    check({ equipment: { ...laser, status: "maintenance" } }).code,
    "equipment-maintenance",
  );
  assert.equal(
    check({ equipment: { ...laser, status: "retired" } }).code,
    "equipment-retired",
  );
});

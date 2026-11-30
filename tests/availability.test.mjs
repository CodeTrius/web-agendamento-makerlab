import assert from "node:assert/strict";
import test from "node:test";

import { buildDaySlots, maxContiguousFreeSlots } from "../core/availability.ts";
import { zonedToEpoch } from "../core/time.ts";

const SP = "America/Sao_Paulo";
const MONDAY = "2026-08-24";
const SUNDAY = "2026-08-23";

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

// Seg–sex, 08:00–12:00 e 13:30–18:00.
const weekHours = [];
for (let weekday = 1; weekday <= 5; weekday += 1) {
  weekHours.push({ weekday, opensMinute: hm(8), closesMinute: hm(12) });
  weekHours.push({ weekday, opensMinute: hm(13, 30), closesMinute: hm(18) });
}

function build(overrides = {}) {
  return buildDaySlots({
    equipment: laser,
    hours: weekHours,
    bookings: [],
    closures: [],
    dateKey: MONDAY,
    timeZone: SP,
    now: at(hm(7)),
    viewerId: "usr_aluno",
    revealNames: false,
    ...overrides,
  });
}

test("gera a grade do dia respeitando o intervalo do almoço", () => {
  const slots = build();

  // 08:00–12:00 são 8 slots de 30 min; 13:30–18:00 são 9. Nenhum entre eles.
  assert.equal(slots.length, 17);
  assert.equal(slots[0].startMinute, hm(8));
  assert.equal(slots[7].endMinute, hm(12));
  assert.equal(slots[8].startMinute, hm(13, 30));
  assert.equal(slots.at(-1).endMinute, hm(18));
  assert.ok(
    !slots.some((slot) => slot.startMinute >= hm(12) && slot.startMinute < hm(13, 30)),
    "nenhum slot deve cair no almoço",
  );
});

test("domingo não tem grade", () => {
  const slots = build({ dateKey: SUNDAY, now: at(hm(7), SUNDAY) });
  assert.equal(slots.length, 0);
});

test("reserva de outra pessoa aparece como ocupada, sem revelar o nome", () => {
  const slots = build({
    bookings: [
      {
        bookingId: "bkg_1",
        userId: "usr_colega",
        userName: "Maria Souza",
        startsAt: at(hm(9)),
        endsAt: at(hm(10)),
      },
    ],
  });

  const nove = slots.find((slot) => slot.startMinute === hm(9));
  const noveMeia = slots.find((slot) => slot.startMinute === hm(9, 30));
  const dez = slots.find((slot) => slot.startMinute === hm(10));

  assert.equal(nove.state, "booked");
  assert.equal(noveMeia.state, "booked");
  // Encostar não é cruzar: a reserva termina às 10:00 e o slot das 10:00 fica livre.
  assert.equal(dez.state, "free");
  assert.equal(nove.bookedBy, null, "aluno não deve ver o nome de quem reservou");
});

test("a equipe do laboratório vê de quem é a reserva", () => {
  const slots = build({
    revealNames: true,
    bookings: [
      {
        bookingId: "bkg_1",
        userId: "usr_colega",
        userName: "Maria Souza",
        startsAt: at(hm(9)),
        endsAt: at(hm(10)),
      },
    ],
  });
  assert.equal(slots.find((slot) => slot.startMinute === hm(9)).bookedBy, "Maria Souza");
});

test("a própria reserva é destacada e mostra o nome mesmo para o aluno", () => {
  const slots = build({
    bookings: [
      {
        bookingId: "bkg_1",
        userId: "usr_aluno",
        userName: "João Lima",
        startsAt: at(hm(9)),
        endsAt: at(hm(10)),
      },
    ],
  });
  const nove = slots.find((slot) => slot.startMinute === hm(9));
  assert.equal(nove.state, "mine");
  assert.equal(nove.bookingId, "bkg_1");
  assert.equal(nove.bookedBy, "João Lima");
});

test("bloqueio de manutenção fecha só a faixa atingida", () => {
  const slots = build({
    closures: [
      { startsAt: at(hm(10)), endsAt: at(hm(11)), reason: "Troca do tubo" },
    ],
  });

  assert.equal(slots.find((slot) => slot.startMinute === hm(9, 30)).state, "free");
  assert.equal(slots.find((slot) => slot.startMinute === hm(10)).state, "closed");
  assert.equal(slots.find((slot) => slot.startMinute === hm(10)).note, "Troca do tubo");
  assert.equal(slots.find((slot) => slot.startMinute === hm(10, 30)).state, "closed");
  assert.equal(slots.find((slot) => slot.startMinute === hm(11)).state, "free");
});

test("horário que já passou não fica reservável", () => {
  const slots = build({ now: at(hm(10, 15)) });

  assert.equal(slots.find((slot) => slot.startMinute === hm(9, 30)).state, "past");
  // O slot corrente já começou: também não pode ser reservado.
  assert.equal(slots.find((slot) => slot.startMinute === hm(10)).state, "past");
  assert.equal(slots.find((slot) => slot.startMinute === hm(10, 30)).state, "free");
});

test("antecedência mínima bloqueia o que está perto demais de começar", () => {
  const slots = build({
    equipment: { ...laser, leadTimeMinutes: 60 },
    now: at(hm(10)),
  });

  assert.equal(slots.find((slot) => slot.startMinute === hm(10, 30)).state, "past");
  assert.equal(slots.find((slot) => slot.startMinute === hm(11)).state, "free");
});

test("máquina em manutenção mostra a grade inteira fechada", () => {
  const slots = build({ equipment: { ...laser, status: "maintenance" } });

  assert.equal(slots.length, 17);
  assert.ok(slots.every((slot) => slot.state === "closed"));
  assert.equal(slots[0].note, "Em manutenção");
});

test("reserva existente continua visível mesmo com bloqueio criado depois", () => {
  // Quem já tinha reservado precisa continuar enxergando a reserva para poder
  // cancelá-la; um bloqueio posterior não pode escondê-la da tela.
  const slots = build({
    bookings: [
      {
        bookingId: "bkg_1",
        userId: "usr_aluno",
        userName: "João Lima",
        startsAt: at(hm(9)),
        endsAt: at(hm(10)),
      },
    ],
    closures: [{ startsAt: at(hm(8)), endsAt: at(hm(12)), reason: "Feriado" }],
  });

  assert.equal(slots.find((slot) => slot.startMinute === hm(9)).state, "mine");
  assert.equal(slots.find((slot) => slot.startMinute === hm(8)).state, "closed");
});

test("a sequência de slots livres para na primeira ocupação", () => {
  const slots = build({
    bookings: [
      {
        bookingId: "bkg_1",
        userId: "usr_colega",
        userName: "Maria Souza",
        startsAt: at(hm(9, 30)),
        endsAt: at(hm(10)),
      },
    ],
  });

  const inicio = slots.findIndex((slot) => slot.startMinute === hm(8, 30));
  // 08:30 e 09:00 estão livres; 09:30 está ocupado.
  assert.equal(maxContiguousFreeSlots(slots, inicio, 4), 2);
});

test("a sequência de slots livres não atravessa o almoço", () => {
  const slots = build();
  const onzeEMeia = slots.findIndex((slot) => slot.startMinute === hm(11, 30));

  // 11:30 é o último da manhã: o próximo slot é 13:30, não é contíguo.
  assert.equal(maxContiguousFreeSlots(slots, onzeEMeia, 4), 1);
});

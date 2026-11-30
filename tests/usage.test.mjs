import assert from "node:assert/strict";
import test from "node:test";

import { createBooking, getBooking } from "../server/repository/scheduling.ts";
import {
  buildStatsReport,
  checkIn,
  checkOut,
  findOpenSessionForEquipment,
  findOpenSessionForUser,
  isWithinCheckInWindow,
  listUsage,
} from "../server/repository/usage.ts";
import {
  LAB_ID,
  MONDAY,
  at,
  createDatabase,
  hours,
  seedLab,
  seedLaser,
  seedUser,
} from "./helpers.mjs";

async function setup() {
  const database = createDatabase();
  await seedLab(database);
  await seedLaser(database);
  await seedUser(database, { id: "usr_ana", name: "Ana Prado" });
  await seedUser(database, { id: "usr_bruno", name: "Bruno Dias" });
  return database;
}

function entrada(overrides = {}) {
  return {
    labId: LAB_ID,
    equipmentId: "eqp_laser",
    userId: "usr_ana",
    bookingId: null,
    now: at(MONDAY, hours(9)),
    ...overrides,
  };
}

test("check-in abre a sessão e o check-out fecha com a duração medida", async () => {
  const database = await setup();
  const aberta = await checkIn(database, entrada());
  assert.equal(aberta.status, "ok");

  const emUso = await findOpenSessionForEquipment(database, "eqp_laser");
  assert.equal(emUso.userName, "Ana Prado");
  assert.equal(emUso.checkedOutAt, null);

  const fechada = await checkOut(database, {
    sessionId: aberta.sessionId,
    labId: LAB_ID,
    notes: "Cortei 3 chapas",
    now: at(MONDAY, hours(10, 25)),
  });
  assert.equal(fechada, true);

  assert.equal(await findOpenSessionForEquipment(database, "eqp_laser"), null);

  const [sessao] = await listUsage(database, {
    labId: LAB_ID,
    from: at(MONDAY, hours(0)),
    to: at(MONDAY, hours(23)),
    limit: 10,
  });
  // 09:00 → 10:25 são 85 minutos.
  assert.equal(sessao.durationMinutes, 85);
  assert.equal(sessao.notes, "Cortei 3 chapas");
});

test("duas pessoas não usam a mesma máquina ao mesmo tempo", async () => {
  const database = await setup();
  assert.equal((await checkIn(database, entrada())).status, "ok");

  const segunda = await checkIn(database, entrada({ userId: "usr_bruno" }));
  assert.equal(segunda.status, "equipment-busy");
});

test("uma pessoa não abre duas sessões em máquinas diferentes", async () => {
  const database = await setup();
  await seedLaser(database, { id: "eqp_outra", requiresTraining: 0 });

  assert.equal((await checkIn(database, entrada())).status, "ok");
  const outra = await checkIn(database, entrada({ equipmentId: "eqp_outra" }));
  assert.equal(outra.status, "user-busy");
});

test("a mesma reserva não gera duas sessões de uso", async () => {
  const database = await setup();
  const reserva = await createBooking(database, {
    labId: LAB_ID,
    equipmentId: "eqp_laser",
    userId: "usr_ana",
    startsAt: at(MONDAY, hours(9)),
    endsAt: at(MONDAY, hours(10)),
    purpose: "",
    now: at(MONDAY, hours(7)),
  });

  const primeira = await checkIn(database, entrada({ bookingId: reserva.id }));
  assert.equal(primeira.status, "ok");

  await checkOut(database, {
    sessionId: primeira.sessionId,
    labId: LAB_ID,
    notes: "",
    now: at(MONDAY, hours(9, 30)),
  });

  // Mesmo com a sessão já encerrada, a reserva não pode ser usada de novo —
  // senão um horário contaria duas vezes na estatística de uso.
  const segunda = await checkIn(database, entrada({ bookingId: reserva.id }));
  assert.equal(segunda.status, "already-used");
});

test("o check-out marca a reserva vinculada como concluída", async () => {
  const database = await setup();
  const reserva = await createBooking(database, {
    labId: LAB_ID,
    equipmentId: "eqp_laser",
    userId: "usr_ana",
    startsAt: at(MONDAY, hours(9)),
    endsAt: at(MONDAY, hours(10)),
    purpose: "",
    now: at(MONDAY, hours(7)),
  });

  const sessao = await checkIn(database, entrada({ bookingId: reserva.id }));
  await checkOut(database, {
    sessionId: sessao.sessionId,
    labId: LAB_ID,
    notes: "",
    now: at(MONDAY, hours(9, 50)),
  });

  const depois = await getBooking(database, {
    labId: LAB_ID,
    bookingId: reserva.id,
  });
  assert.equal(depois.status, "completed");
  assert.equal(depois.checkedOutAt, at(MONDAY, hours(9, 50)));
});

test("um aluno não encerra a sessão de outro", async () => {
  const database = await setup();
  const sessao = await checkIn(database, entrada({ userId: "usr_ana" }));

  const tentativa = await checkOut(database, {
    sessionId: sessao.sessionId,
    labId: LAB_ID,
    notes: "",
    restrictToUserId: "usr_bruno",
    now: at(MONDAY, hours(10)),
  });
  assert.equal(tentativa, false);
  assert.ok(await findOpenSessionForUser(database, "usr_ana"));
});

test("a mesma sessão não é encerrada duas vezes", async () => {
  const database = await setup();
  const sessao = await checkIn(database, entrada());

  const primeira = await checkOut(database, {
    sessionId: sessao.sessionId,
    labId: LAB_ID,
    notes: "",
    now: at(MONDAY, hours(10)),
  });
  const segunda = await checkOut(database, {
    sessionId: sessao.sessionId,
    labId: LAB_ID,
    notes: "",
    now: at(MONDAY, hours(11)),
  });

  assert.equal(primeira, true);
  // Reencerrar reescreveria a duração e inflaria as horas de máquina.
  assert.equal(segunda, false);
});

test("a janela de check-in abre 15 min antes e fecha no fim da reserva", () => {
  const reserva = {
    startsAt: at(MONDAY, hours(9)),
    endsAt: at(MONDAY, hours(10)),
  };
  assert.equal(isWithinCheckInWindow(reserva, at(MONDAY, hours(8, 40))), false);
  assert.equal(isWithinCheckInWindow(reserva, at(MONDAY, hours(8, 45))), true);
  assert.equal(isWithinCheckInWindow(reserva, at(MONDAY, hours(9, 59))), true);
  assert.equal(isWithinCheckInWindow(reserva, at(MONDAY, hours(10))), false);
});

test("o relatório conta uso real e horas de máquina, não reservas", async () => {
  const database = await setup();
  const agora = at(MONDAY, hours(20));

  // Ana: reservou, apareceu e usou 90 min.
  const reservaAna = await createBooking(database, {
    labId: LAB_ID,
    equipmentId: "eqp_laser",
    userId: "usr_ana",
    startsAt: at(MONDAY, hours(9)),
    endsAt: at(MONDAY, hours(10, 30)),
    purpose: "",
    now: at(MONDAY, hours(7)),
  });
  const sessaoAna = await checkIn(
    database,
    entrada({ bookingId: reservaAna.id, now: at(MONDAY, hours(9)) }),
  );
  await checkOut(database, {
    sessionId: sessaoAna.sessionId,
    labId: LAB_ID,
    notes: "",
    now: at(MONDAY, hours(10, 30)),
  });

  // Bruno: reservou e não apareceu.
  await createBooking(database, {
    labId: LAB_ID,
    equipmentId: "eqp_laser",
    userId: "usr_bruno",
    startsAt: at(MONDAY, hours(14)),
    endsAt: at(MONDAY, hours(15)),
    purpose: "",
    now: at(MONDAY, hours(7)),
  });

  const relatorio = await buildStatsReport(database, {
    labId: LAB_ID,
    from: at(MONDAY, hours(0)),
    to: at(MONDAY, hours(23, 59)),
    now: agora,
  });

  const laser = relatorio.byEquipment[0];
  assert.equal(laser.sessions, 1, "só Ana usou de fato");
  assert.equal(laser.minutes, 90);
  assert.equal(laser.distinctUsers, 1);
  assert.equal(laser.bookingsConfirmed, 2, "as duas reservas existiram");
  assert.equal(laser.noShows, 1, "Bruno reservou e não apareceu");

  assert.equal(relatorio.totals.sessions, 1);
  assert.equal(relatorio.totals.minutes, 90);
  assert.equal(relatorio.totals.noShows, 1);

  const ana = relatorio.byUser.find((linha) => linha.userId === "usr_ana");
  const bruno = relatorio.byUser.find((linha) => linha.userId === "usr_bruno");
  assert.equal(ana.sessions, 1);
  assert.equal(ana.minutes, 90);
  assert.equal(ana.noShows, 0);
  assert.equal(bruno.sessions, 0);
  assert.equal(bruno.noShows, 1);
});

test("reserva cancelada não vira falta", async () => {
  const database = await setup();
  const { cancelBooking } = await import("../server/repository/scheduling.ts");

  const reserva = await createBooking(database, {
    labId: LAB_ID,
    equipmentId: "eqp_laser",
    userId: "usr_bruno",
    startsAt: at(MONDAY, hours(14)),
    endsAt: at(MONDAY, hours(15)),
    purpose: "",
    now: at(MONDAY, hours(7)),
  });
  await cancelBooking(database, {
    labId: LAB_ID,
    bookingId: reserva.id,
    cancelledBy: "usr_bruno",
    reason: "Não vou conseguir",
    restrictToUserId: "usr_bruno",
    now: at(MONDAY, hours(10)),
  });

  const relatorio = await buildStatsReport(database, {
    labId: LAB_ID,
    from: at(MONDAY, hours(0)),
    to: at(MONDAY, hours(23, 59)),
    now: at(MONDAY, hours(20)),
  });

  assert.equal(relatorio.totals.noShows, 0, "quem avisa não falta");
  assert.equal(relatorio.byEquipment[0].bookingsCancelled, 1);
});

test("reserva ainda em andamento não é contada como falta", async () => {
  const database = await setup();
  await createBooking(database, {
    labId: LAB_ID,
    equipmentId: "eqp_laser",
    userId: "usr_ana",
    startsAt: at(MONDAY, hours(16)),
    endsAt: at(MONDAY, hours(17)),
    purpose: "",
    now: at(MONDAY, hours(7)),
  });

  const relatorio = await buildStatsReport(database, {
    labId: LAB_ID,
    from: at(MONDAY, hours(0)),
    to: at(MONDAY, hours(23, 59)),
    // O horário ainda não terminou: ninguém pode ter faltado.
    now: at(MONDAY, hours(16, 30)),
  });
  assert.equal(relatorio.totals.noShows, 0);
});

test("sessão aberta conta separado e não entra nas horas fechadas", async () => {
  const database = await setup();
  await checkIn(database, entrada());

  const relatorio = await buildStatsReport(database, {
    labId: LAB_ID,
    from: at(MONDAY, hours(0)),
    to: at(MONDAY, hours(23, 59)),
    now: at(MONDAY, hours(9, 30)),
  });

  const laser = relatorio.byEquipment[0];
  assert.equal(laser.openSessions, 1);
  assert.equal(laser.sessions, 0, "sessão sem check-out ainda não tem duração");
  assert.equal(laser.minutes, 0);
});

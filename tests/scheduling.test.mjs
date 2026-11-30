import assert from "node:assert/strict";
import test from "node:test";

import {
  cancelBooking,
  countActiveBookings,
  createBooking,
  createClosure,
  listBookedIntervals,
  listClosures,
  listEquipment,
  listHours,
  listHoursForLab,
  listUserBookings,
  listUserHistory,
  replaceHours,
} from "../server/repository/scheduling.ts";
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

function reserva(overrides = {}) {
  return {
    labId: LAB_ID,
    equipmentId: "eqp_laser",
    userId: "usr_ana",
    startsAt: at(MONDAY, hours(9)),
    endsAt: at(MONDAY, hours(10)),
    purpose: "Corte de MDF",
    now: at(MONDAY, hours(7)),
    ...overrides,
  };
}

test("grava a reserva e ela passa a ocupar a faixa", async () => {
  const database = await setup();
  const created = await createBooking(database, reserva());
  assert.equal(created.status, "ok");

  const ocupados = await listBookedIntervals(database, {
    equipmentId: "eqp_laser",
    from: at(MONDAY, hours(8)),
    to: at(MONDAY, hours(12)),
  });
  assert.equal(ocupados.length, 1);
  assert.equal(ocupados[0].userName, "Ana Prado");
});

test("o mesmo horário não pode ser reservado duas vezes", async () => {
  const database = await setup();
  assert.equal((await createBooking(database, reserva())).status, "ok");

  const segunda = await createBooking(
    database,
    reserva({ userId: "usr_bruno" }),
  );
  assert.equal(segunda.status, "conflict");
});

test("recusa sobreposição parcial, nas duas direções", async () => {
  const database = await setup();
  await createBooking(database, reserva()); // 09:00–10:00

  // Começa antes e invade o início.
  assert.equal(
    (
      await createBooking(
        database,
        reserva({
          userId: "usr_bruno",
          startsAt: at(MONDAY, hours(8, 30)),
          endsAt: at(MONDAY, hours(9, 30)),
        }),
      )
    ).status,
    "conflict",
  );

  // Começa dentro e termina depois.
  assert.equal(
    (
      await createBooking(
        database,
        reserva({
          userId: "usr_bruno",
          startsAt: at(MONDAY, hours(9, 30)),
          endsAt: at(MONDAY, hours(10, 30)),
        }),
      )
    ).status,
    "conflict",
  );

  // Engloba a reserva existente.
  assert.equal(
    (
      await createBooking(
        database,
        reserva({
          userId: "usr_bruno",
          startsAt: at(MONDAY, hours(8, 30)),
          endsAt: at(MONDAY, hours(10, 30)),
        }),
      )
    ).status,
    "conflict",
  );
});

test("reservas encostadas são aceitas: uma acaba quando a outra começa", async () => {
  const database = await setup();
  await createBooking(database, reserva()); // 09:00–10:00

  const depois = await createBooking(
    database,
    reserva({
      userId: "usr_bruno",
      startsAt: at(MONDAY, hours(10)),
      endsAt: at(MONDAY, hours(11)),
    }),
  );
  assert.equal(depois.status, "ok");

  const antes = await createBooking(
    database,
    reserva({
      userId: "usr_bruno",
      startsAt: at(MONDAY, hours(8, 30)),
      endsAt: at(MONDAY, hours(9)),
    }),
  );
  assert.equal(antes.status, "ok");
});

test("duas gravações disparadas juntas produzem exatamente uma reserva", async () => {
  const database = await setup();

  // O ponto do teste é que a exclusão está dentro do INSERT: nenhuma ordem de
  // execução das duas chamadas pode resultar em duas reservas no mesmo horário.
  const [primeira, segunda] = await Promise.all([
    createBooking(database, reserva({ userId: "usr_ana" })),
    createBooking(database, reserva({ userId: "usr_bruno" })),
  ]);

  const aceitas = [primeira, segunda].filter((r) => r.status === "ok");
  const recusadas = [primeira, segunda].filter((r) => r.status === "conflict");
  assert.equal(aceitas.length, 1);
  assert.equal(recusadas.length, 1);

  const ocupados = await listBookedIntervals(database, {
    equipmentId: "eqp_laser",
    from: at(MONDAY, hours(8)),
    to: at(MONDAY, hours(12)),
  });
  assert.equal(ocupados.length, 1);
});

test("cancelar libera o horário para outra pessoa", async () => {
  const database = await setup();
  const criada = await createBooking(database, reserva());

  const cancelada = await cancelBooking(database, {
    labId: LAB_ID,
    bookingId: criada.id,
    cancelledBy: "usr_ana",
    reason: "Mudei de ideia",
    restrictToUserId: "usr_ana",
    now: at(MONDAY, hours(7, 30)),
  });
  assert.equal(cancelada, true);

  const outra = await createBooking(database, reserva({ userId: "usr_bruno" }));
  assert.equal(outra.status, "ok");
});

test("um aluno não cancela a reserva de outro", async () => {
  const database = await setup();
  const criada = await createBooking(database, reserva({ userId: "usr_ana" }));

  const tentativa = await cancelBooking(database, {
    labId: LAB_ID,
    bookingId: criada.id,
    cancelledBy: "usr_bruno",
    reason: "",
    restrictToUserId: "usr_bruno",
    now: at(MONDAY, hours(7, 30)),
  });
  assert.equal(tentativa, false);

  // A reserva continua de pé e o horário segue ocupado.
  const ocupados = await listBookedIntervals(database, {
    equipmentId: "eqp_laser",
    from: at(MONDAY, hours(8)),
    to: at(MONDAY, hours(12)),
  });
  assert.equal(ocupados.length, 1);
});

test("aluno não cancela reserva que já terminou", async () => {
  const database = await setup();
  const criada = await createBooking(database, reserva());

  const tentativa = await cancelBooking(database, {
    labId: LAB_ID,
    bookingId: criada.id,
    cancelledBy: "usr_ana",
    reason: "",
    restrictToUserId: "usr_ana",
    now: at(MONDAY, hours(11)), // depois do fim
  });
  assert.equal(tentativa, false, "apagar a falta do histórico não pode ser possível");

  // O admin consegue, para corrigir lançamento errado.
  const peloAdmin = await cancelBooking(database, {
    labId: LAB_ID,
    bookingId: criada.id,
    cancelledBy: "usr_admin",
    reason: "Máquina quebrou",
    allowPast: true,
    now: at(MONDAY, hours(11)),
  });
  assert.equal(peloAdmin, true);
});

test("conta apenas as reservas futuras e não canceladas do aluno", async () => {
  const database = await setup();
  const agora = at(MONDAY, hours(7));

  await createBooking(database, reserva());
  await createBooking(
    database,
    reserva({ startsAt: at(MONDAY, hours(14)), endsAt: at(MONDAY, hours(15)) }),
  );
  assert.equal(
    await countActiveBookings(database, {
      equipmentId: "eqp_laser",
      userId: "usr_ana",
      now: agora,
    }),
    2,
  );

  // Depois que o horário passa, a reserva deixa de ocupar a cota.
  assert.equal(
    await countActiveBookings(database, {
      equipmentId: "eqp_laser",
      userId: "usr_ana",
      now: at(MONDAY, hours(13)),
    }),
    1,
  );
});

test("bloqueio do laboratório inteiro aparece para o equipamento", async () => {
  const database = await setup();
  await createClosure(database, {
    labId: LAB_ID,
    equipmentId: null, // feriado: vale para tudo
    startsAt: at(MONDAY, hours(0)),
    endsAt: at(MONDAY, hours(23, 59)),
    reason: "Feriado municipal",
    createdBy: "usr_admin",
    now: at(MONDAY, hours(7)),
  });

  const encontrados = await listClosures(database, {
    labId: LAB_ID,
    equipmentId: "eqp_laser",
    from: at(MONDAY, hours(8)),
    to: at(MONDAY, hours(12)),
  });
  assert.equal(encontrados.length, 1);
  assert.equal(encontrados[0].reason, "Feriado municipal");
});

test("a grade semanal é substituída por inteiro, sem sobra", async () => {
  const database = await setup();
  assert.equal((await listHours(database, "eqp_laser")).length, 10);

  await replaceHours(database, {
    equipmentId: "eqp_laser",
    windows: [{ weekday: 3, opensMinute: hours(14), closesMinute: hours(17) }],
  });

  const atual = await listHours(database, "eqp_laser");
  assert.equal(atual.length, 1);
  assert.deepEqual(atual[0], {
    weekday: 3,
    opensMinute: hours(14),
    closesMinute: hours(17),
  });
});

test("a listagem traz equipamento e horários sem consulta por linha", async () => {
  const database = await setup();
  const maquinas = await listEquipment(database, LAB_ID);
  const grades = await listHoursForLab(database, LAB_ID);

  assert.equal(maquinas.length, 1);
  assert.equal(maquinas[0].name, "Corte a laser");
  assert.equal(maquinas[0].requiresTraining, true, "0/1 do SQLite vira booleano");
  assert.equal(grades.get("eqp_laser").length, 10);
});

test("reserva cancelada sai das próximas e fica no histórico", async () => {
  const database = await setup();
  const criada = await createBooking(database, reserva());
  await cancelBooking(database, {
    labId: LAB_ID,
    bookingId: criada.id,
    cancelledBy: "usr_ana",
    reason: "Mudei de ideia",
    restrictToUserId: "usr_ana",
    now: at(MONDAY, hours(7, 30)),
  });

  // Aparecer em "próximas" faria o aluno acreditar que ainda tem o horário.
  const proximas = await listUserBookings(database, {
    userId: "usr_ana",
    from: at(MONDAY, hours(7, 30)),
  });
  assert.equal(proximas.length, 0);

  const historico = await listUserHistory(database, {
    userId: "usr_ana",
    before: at(MONDAY, hours(12)),
    limit: 10,
  });
  assert.equal(historico.length, 1);
  assert.equal(historico[0].status, "cancelled");
});

test("as reservas do aluno vêm em ordem, com nome do equipamento", async () => {
  const database = await setup();
  await createBooking(
    database,
    reserva({ startsAt: at(MONDAY, hours(14)), endsAt: at(MONDAY, hours(15)) }),
  );
  await createBooking(database, reserva());

  const minhas = await listUserBookings(database, {
    userId: "usr_ana",
    from: at(MONDAY, hours(7)),
  });
  assert.equal(minhas.length, 2);
  assert.equal(minhas[0].startsAt, at(MONDAY, hours(9)));
  assert.equal(minhas[0].equipmentName, "Corte a laser");
  assert.equal(minhas[0].status, "confirmed");
  assert.equal(minhas[0].checkedInAt, null);
});

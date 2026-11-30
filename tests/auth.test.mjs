import assert from "node:assert/strict";
import test from "node:test";

import { hashPassword, sha256Hex, verifyPassword } from "../core/crypto.ts";
import {
  assertAllowedEmail,
  assertPasswordStrength,
  login,
  registerUser,
  startSession,
} from "../server/auth.ts";
import {
  findSessionUser,
  listActiveTrainingIds,
  updateUserAccess,
} from "../server/repository/accounts.ts";
import {
  LAB_ID,
  MONDAY,
  at,
  createDatabase,
  grantLaserTraining,
  hours,
  seedLab,
  seedLaser,
  seedUser,
} from "./helpers.mjs";

const AGORA = at(MONDAY, hours(8));
const LAB = {
  id: LAB_ID,
  name: "MAKER LAB",
  timezone: "America/Sao_Paulo",
  allowedEmailDomains: ["instituicao.edu.br"],
};

// Iterações baixas só nos testes: o que se verifica aqui é o formato e a
// comparação, não o custo do PBKDF2.
const ITERACOES = 1000;

test("a senha é verificável e o hash nunca guarda o texto", async () => {
  const hash = await hashPassword("senha1234", ITERACOES);

  assert.ok(hash.startsWith(`pbkdf2$sha256$${ITERACOES}$`));
  assert.ok(!hash.includes("senha1234"));
  assert.equal(await verifyPassword("senha1234", hash), true);
  assert.equal(await verifyPassword("senha1235", hash), false);
});

test("cada hash usa um salt novo", async () => {
  const primeiro = await hashPassword("senha1234", ITERACOES);
  const segundo = await hashPassword("senha1234", ITERACOES);

  // Sem salt, duas contas com a mesma senha teriam o mesmo hash e um vazamento
  // revelaria quem repetiu senha.
  assert.notEqual(primeiro, segundo);
  assert.equal(await verifyPassword("senha1234", segundo), true);
});

test("hash malformado recusa o login em vez de estourar", async () => {
  assert.equal(await verifyPassword("senha1234", "lixo"), false);
  assert.equal(await verifyPassword("senha1234", "pbkdf2$sha256$x$y$z"), false);
});

test("o número de iterações fica no hash, então dá para aumentá-lo depois", async () => {
  const antigo = await hashPassword("senha1234", 1000);
  // A conta antiga continua entrando mesmo com o padrão do sistema mais alto.
  assert.equal(await verifyPassword("senha1234", antigo), true);
  assert.ok(antigo.includes("$1000$"));
});

test("aceita só e-mail dos domínios do laboratório, incluindo subdomínio", () => {
  assert.doesNotThrow(() => assertAllowedEmail("ana@instituicao.edu.br", LAB));
  assert.doesNotThrow(() => assertAllowedEmail("ana@aluno.instituicao.edu.br", LAB));
  assert.throws(() => assertAllowedEmail("ana@gmail.com", LAB), /institucional/);
  assert.throws(() => assertAllowedEmail("sem-arroba", LAB), /válido/);
  // Domínio parecido não passa: `instituicao.edu.br.example.com`.
  assert.throws(() => assertAllowedEmail("ana@instituicao.edu.br.io", LAB));
});

test("lista de domínios vazia libera qualquer e-mail válido", () => {
  const aberto = { ...LAB, allowedEmailDomains: [] };
  assert.doesNotThrow(() => assertAllowedEmail("ana@gmail.com", aberto));
});

test("recusa senha curta ou só de números", () => {
  assert.throws(() => assertPasswordStrength("abc12"), /8 caracteres/);
  assert.throws(() => assertPasswordStrength("12345678"), /letras e números/);
  assert.throws(() => assertPasswordStrength("senhasenha"), /letras e números/);
  assert.doesNotThrow(() => assertPasswordStrength("senha1234"));
});

test("cadastra o aluno e o login devolve a conta", async () => {
  const database = createDatabase();
  await seedLab(database);

  const cadastro = await registerUser(database, {
    lab: LAB,
    email: "Ana.Prado@Instituicao.Edu.Br",
    name: "Ana Prado",
    enrollment: "2026001",
    password: "senha1234",
    bootstrapAdminEmail: null,
    iterations: ITERACOES,
    now: AGORA,
  });

  assert.equal(cadastro.status, "ok");
  // O e-mail é normalizado: entrar depois com outra caixa precisa funcionar.
  assert.equal(cadastro.user.email, "ana.prado@instituicao.edu.br");
  assert.equal(cadastro.user.role, "student");

  const entrada = await login(database, {
    email: "ANA.PRADO@instituicao.edu.br",
    password: "senha1234",
    now: AGORA,
  });
  assert.equal(entrada.status, "ok");
  assert.equal(entrada.user.id, cadastro.user.id);
});

test("não cadastra dois alunos com o mesmo e-mail", async () => {
  const database = createDatabase();
  await seedLab(database);

  const base = {
    lab: LAB,
    email: "ana@instituicao.edu.br",
    name: "Ana Prado",
    enrollment: "2026001",
    password: "senha1234",
    bootstrapAdminEmail: null,
    iterations: ITERACOES,
    now: AGORA,
  };
  assert.equal((await registerUser(database, base)).status, "ok");
  assert.equal((await registerUser(database, base)).status, "email-taken");
});

test("o primeiro cadastro com o e-mail configurado vira admin", async () => {
  const database = createDatabase();
  await seedLab(database);

  const admin = await registerUser(database, {
    lab: LAB,
    email: "coordenador@instituicao.edu.br",
    name: "Coordenação",
    enrollment: null,
    password: "senha1234",
    bootstrapAdminEmail: "coordenador@instituicao.edu.br",
    iterations: ITERACOES,
    now: AGORA,
  });
  assert.equal(admin.user.role, "admin");

  // A promoção vale uma vez só: com o laboratório já povoado, outro cadastro
  // com o mesmo e-mail configurado sai como aluno.
  const depois = await registerUser(database, {
    lab: LAB,
    email: "outro@instituicao.edu.br",
    name: "Outro",
    enrollment: null,
    password: "senha1234",
    bootstrapAdminEmail: "outro@instituicao.edu.br",
    iterations: ITERACOES,
    now: AGORA,
  });
  assert.equal(depois.user.role, "student");
});

test("senha errada e e-mail inexistente dão a mesma resposta", async () => {
  const database = createDatabase();
  await seedLab(database);
  await seedUser(database, {
    id: "usr_ana",
    email: "ana@instituicao.edu.br",
    passwordHash: await hashPassword("senha1234", ITERACOES),
  });

  const senhaErrada = await login(database, {
    email: "ana@instituicao.edu.br",
    password: "errada123",
    now: AGORA,
  });
  const inexistente = await login(database, {
    email: "ninguem@instituicao.edu.br",
    password: "senha1234",
    now: AGORA,
  });

  // Distinguir os dois transformaria o login num verificador de contas.
  assert.equal(senhaErrada.status, "invalid");
  assert.equal(inexistente.status, "invalid");
});

test("conta suspensa não entra", async () => {
  const database = createDatabase();
  await seedLab(database);
  await seedUser(database, {
    id: "usr_ana",
    email: "ana@instituicao.edu.br",
    status: "suspended",
    passwordHash: await hashPassword("senha1234", ITERACOES),
  });

  const tentativa = await login(database, {
    email: "ana@instituicao.edu.br",
    password: "senha1234",
    now: AGORA,
  });
  assert.equal(tentativa.status, "suspended");
});

test("a sessão resolve o usuário e o banco guarda só o hash do token", async () => {
  const database = createDatabase();
  await seedLab(database);
  await seedUser(database, { id: "usr_ana" });

  const token = await startSession(database, { userId: "usr_ana", now: AGORA });
  const encontrado = await findSessionUser(
    database,
    await sha256Hex(token),
    AGORA + 1000,
  );
  assert.equal(encontrado.id, "usr_ana");

  // O token em si não pode estar gravado: só o seu hash.
  const linhas = await database.select({
    sql: "SELECT token_hash FROM sessions",
    params: [],
  });
  assert.equal(linhas.length, 1);
  assert.notEqual(linhas[0].token_hash, token);
  assert.equal(linhas[0].token_hash, await sha256Hex(token));
});

test("sessão vencida não autentica", async () => {
  const database = createDatabase();
  await seedLab(database);
  await seedUser(database, { id: "usr_ana" });

  const token = await startSession(database, { userId: "usr_ana", now: AGORA });
  const daquiA40Dias = AGORA + 40 * 24 * 60 * 60 * 1000;

  assert.equal(
    await findSessionUser(database, await sha256Hex(token), daquiA40Dias),
    null,
  );
});

test("suspender a conta derruba a sessão que já estava aberta", async () => {
  const database = createDatabase();
  await seedLab(database);
  await seedUser(database, { id: "usr_ana" });

  const token = await startSession(database, { userId: "usr_ana", now: AGORA });
  assert.ok(await findSessionUser(database, await sha256Hex(token), AGORA + 1000));

  await updateUserAccess(database, {
    userId: "usr_ana",
    labId: LAB_ID,
    role: "student",
    status: "suspended",
    now: AGORA,
  });

  // Esperar a sessão vencer deixaria a pessoa suspensa usando o sistema por
  // até 30 dias.
  assert.equal(
    await findSessionUser(database, await sha256Hex(token), AGORA + 2000),
    null,
  );
});

test("a capacitação vale até ser revogada ou vencer", async () => {
  const database = createDatabase();
  await seedLab(database);
  await seedLaser(database);
  await seedUser(database, { id: "usr_ana" });

  assert.equal(
    (await listActiveTrainingIds(database, { userId: "usr_ana", now: AGORA })).size,
    0,
  );

  await grantLaserTraining(database, "usr_ana");
  const liberadas = await listActiveTrainingIds(database, {
    userId: "usr_ana",
    now: AGORA,
  });
  assert.equal(liberadas.has("eqp_laser"), true);

  const { revokeTraining } = await import("../server/repository/accounts.ts");
  await revokeTraining(database, {
    equipmentId: "eqp_laser",
    userId: "usr_ana",
    now: AGORA,
  });
  assert.equal(
    (await listActiveTrainingIds(database, { userId: "usr_ana", now: AGORA })).size,
    0,
  );
});

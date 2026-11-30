# MAKER LAB — IFSP São Paulo

Sistema de agendamento de equipamentos do MAKER LAB, com contagem de uso real
por máquina e por aluno.

Começa configurado com **um equipamento — o corte a laser** — e já traz o
restante do laboratório (impressora 3D, bancada de eletrônica, furadeira,
computadores) pronto para entrar com um comando quando você quiser.

**Não exige capacitação prévia:** qualquer aluno com e-mail do IFSP cria conta e
já agenda. O mecanismo de capacitação continua no sistema, desligado — se um dia
alguma máquina passar a exigir treinamento, é um campo no banco (veja
[Exigindo capacitação](#exigindo-capacitação-numa-máquina)).

## O que ele faz

**Para o aluno**

- Cria conta com e-mail do IFSP e entra pelo celular.
- Vê a grade de horários da máquina e reserva tocando num horário livre.
- Faz check-in ao chegar e check-out ao terminar.
- Acompanha as próprias reservas e o histórico de uso.
- Consulta o **Guia**: quais materiais podem ser cortados, quais são proibidos,
  como preparar o arquivo e como funciona o dia de uso.

**Para a equipe do laboratório**

- Vê a agenda do dia com quem reservou o quê, e registra a chegada no balcão.
- Bloqueia horários para manutenção ou feriado.

**Para a coordenação**

- Relatório por período: quantos usos, quantas horas de máquina, quantos alunos
  distintos e quantas faltas — por equipamento e por aluno.
- Exportação em CSV pronta para abrir no Excel em português.
- Gestão de papéis (aluno / equipe / administrador) e suspensão de contas.

## Stack

Mesmo conjunto do `pvbr-studio`, para não haver troca de contexto:

| Camada | Tecnologia |
| --- | --- |
| Interface | React 19 + TypeScript + Tailwind 4 |
| Build | Vite 8 |
| Servidor | Cloudflare Workers |
| Banco | Cloudflare D1 (SQLite) |
| Schema/migrações | Drizzle ORM + drizzle-kit |
| Testes | `node:test` + `node:sqlite` |

O custo de hospedagem é praticamente zero: o plano gratuito da Cloudflare cobre
com folga um laboratório inteiro.

## Rodando localmente

```bash
npm install
```

```bash
npm run db:apply:local && npm run db:seed:local
```

Crie o `.dev.vars` a partir do exemplo e ajuste o e-mail do administrador:

```bash
cp .env.example .dev.vars
```

```bash
npm run dev
```

Abra `http://localhost:5173`. O primeiro cadastro feito com o e-mail que está em
`BOOTSTRAP_ADMIN_EMAIL` sai com papel de administrador — é assim que a primeira
conta de coordenação nasce, sem senha padrão no código.

## Conferir antes de publicar

### 1. Domínios de e-mail aceitos

Vem como `aluno.ifsp.edu.br,ifsp.edu.br`. Só quem tiver e-mail nesses domínios
consegue criar conta — é o que impede o sistema de ficar aberto a qualquer
e-mail. **Confirme qual domínio o câmpus usa de verdade** antes de divulgar; se
for outro:

```bash
npx wrangler d1 execute makerlab-db --remote --command "UPDATE labs SET allowed_email_domains = 'aluno.ifsp.edu.br,ifsp.edu.br' WHERE id = 'lab_maker'"
```

Vários domínios: separe por vírgula. Subdomínio já é aceito pelo domínio pai.
Deixar em branco (`''`) libera qualquer e-mail.

### 2. Conteúdo do Guia

As especificações da máquina em [`src/content/guia.ts`](src/content/guia.ts)
estão marcadas como **"a confirmar"** — área da mesa, potência do tubo,
espessura máxima. Preencha com os dados da máquina do câmpus.

As listas de materiais valem para laser de CO2 em geral e podem ir para o ar
como estão; as faixas de espessura dependem da potência da sua máquina, então
ajuste depois dos primeiros testes.

### 3. Fuso horário

Vem como `America/Sao_Paulo`. Se o laboratório fica em outro fuso, ajuste em
`labs.timezone` e em `vars.LAB_TIMEZONE` no `wrangler.jsonc`.

## Publicando na Cloudflare

Crie o banco:

```bash
npx wrangler d1 create makerlab-db
```

Copie o `database_id` devolvido para o campo correspondente no `wrangler.jsonc`.
Depois:

```bash
npm run db:apply:remote && npm run db:seed:remote
```

Registre o e-mail do administrador como secret:

```bash
npx wrangler secret put BOOTSTRAP_ADMIN_EMAIL
```

E publique:

```bash
npm run deploy
```

## Abrindo o resto do laboratório

Quando as outras máquinas entrarem em operação:

```bash
npx wrangler d1 execute makerlab-db --remote --file=./db/seed-lab-completo.sql
```

Cada máquina tem a própria granularidade — impressão 3D em blocos de 1 h,
furadeira em blocos de 15 min — porque uma grade única serviria mal às duas.
Tudo é editável depois.

## Editando o Guia

O conteúdo da aba Guia — materiais, preparo de arquivo, passo a passo, segurança
e ficha da máquina — mora em [`src/content/guia.ts`](src/content/guia.ts). É um
arquivo de dados, não JSX: a equipe consegue revisar e editar sem mexer em
componente React.

Depois de editar, publique com `npm run deploy`.

Para acrescentar um material, copie um bloco existente e ajuste. O campo
`status` aceita três valores, e é ele que define a cor e o agrupamento na tela:

| `status` | Aparece como | Quando usar |
| --- | --- | --- |
| `liberado` | Pode cortar | Material conhecido e seguro |
| `cuidado` | Confirme antes | Depende da composição ou do ajuste |
| `proibido` | Não entra na máquina | Tóxico, inflamável ou danifica a máquina |

## Exigindo capacitação numa máquina

Hoje nenhuma máquina exige. Para passar a exigir — digamos, se a furadeira
entrar em operação e você quiser controlar quem usa:

```bash
npx wrangler d1 execute makerlab-db --remote --command "UPDATE equipment SET requires_training = 1 WHERE id = 'eqp_furadeira'"
```

A partir daí, a seção "Capacitação por equipamento" reaparece sozinha em
**Painel → Pessoas**, e quem não estiver liberado vê a máquina bloqueada na
agenda. Enquanto nenhuma máquina exigir, a seção fica escondida para não poluir
o painel.

## Como funciona no dia a dia

```
aluno reserva ──▶ chega e faz check-in ──▶ trabalha ──▶ check-out
                          │                                │
                          └──── sessão de uso aberta ──────┘
                                        │
                          relatório: usos, horas, faltas
```

O aluno que reserva e não aparece não gera sessão de uso: vira **falta** no
relatório, calculada automaticamente. Ninguém precisa marcar "não veio".

## Decisões que valem conhecer

**Reserva e uso são coisas diferentes.** `bookings` guarda a intenção;
`usage_sessions` guarda o que de fato aconteceu. Misturar as duas é o que faz um
painel contar como "uso" quem nunca apareceu — e era justamente o número que
você queria confiável. A contagem de horas de máquina sai só das sessões
fechadas.

**Duas pessoas não reservam o mesmo horário.** SQLite não tem constraint de
exclusão por intervalo, então a garantia está num `INSERT ... WHERE NOT EXISTS`
atômico em [`server/repository/scheduling.ts`](server/repository/scheduling.ts).
Conferir antes de gravar deixaria uma janela de corrida entre a checagem e a
escrita. O mesmo padrão protege o check-in: uma máquina, uma sessão aberta.

**Horário de parede nunca é gravado como texto.** Tudo é epoch em
milissegundos, e a conversão para o fuso do laboratório acontece em
[`core/time.ts`](core/time.ts). O Worker roda em UTC na Cloudflare — sem essa
separação, a agenda mostraria o dia errado toda noite depois das 21h.

**Reservas encostadas não conflitam.** Uma acaba às 15:00 e a outra começa às
15:00: é o caso comum de dois alunos em sequência, e precisa ser aceito.

**Cancelar não apaga.** A linha permanece com `status = 'cancelled'`, porque o
histórico precisa distinguir "nunca reservou" de "reservou e desmarcou". Aluno
não cancela reserva que já terminou — isso apagaria a falta do histórico.

## Onde ficam os dados

Existem **dois bancos separados**, e essa separação é proposital: o que você
cria testando na sua máquina nunca aparece para os alunos.

| | Banco local | Banco de produção |
| --- | --- | --- |
| Onde fica | `.wrangler/state/v3/d1/` no seu PC | Infraestrutura da Cloudflare |
| O que é | Arquivo SQLite gerenciado pelo Miniflare | Cloudflare D1 (SQLite gerenciado) |
| Quem enxerga | Só você, rodando `npm run dev` | Todo mundo que acessa o site |
| Comandos | `--local` | `--remote` |
| Vai para o git? | Não (`.wrangler/` está no `.gitignore`) | Não se aplica |

Tudo que é cadastrado — contas de aluno, reservas, sessões de uso, bloqueios,
equipamentos — vive nas tabelas do D1. Nada fica no navegador do aluno: o
celular guarda apenas um cookie de sessão, e todo o resto é lido do servidor a
cada acesso. Trocar de celular não perde nada.

Consultar o que está gravado:

```bash
npx wrangler d1 execute makerlab-db --remote --command "SELECT COUNT(*) AS alunos FROM users"
```

### Capacidade e custo

Uma reserva ocupa algumas centenas de bytes. Um laboratório com centenas de
alunos gera na casa dos **megabytes por ano** — ordens de grandeza abaixo da
cota gratuita do D1, que é medida em gigabytes de armazenamento e milhões de
leituras por dia. Na prática o plano gratuito atende com folga e não há motivo
previsível para sair dele.

Os números exatos da cota mudam de tempos em tempos; confira em
[developers.cloudflare.com/d1/platform/limits](https://developers.cloudflare.com/d1/platform/limits/)
se precisar do valor oficial para um relatório.

### Backup

O D1 mantém *point-in-time recovery* dos últimos 30 dias, mas isso protege
contra acidente, não contra o fim de um convênio ou uma conta encerrada. Para um
arquivo que você guarda:

```bash
npx wrangler d1 export makerlab-db --remote --output=backup-makerlab.sql
```

Vale rodar ao final de cada semestre e guardar junto dos relatórios — o arquivo
é SQL puro e abre em qualquer SQLite.

### Dados pessoais

O sistema guarda nome, e-mail institucional e matrícula. Senhas nunca são
gravadas em texto: o banco tem só o hash PBKDF2, e nem quem tem acesso ao D1
consegue ler a senha de alguém. Contas podem ser suspensas pelo painel; para
apagar de vez uma conta a pedido do aluno, é uma linha de SQL — e vale apagar
depois de exportar o relatório do período, já que remover o usuário leva junto o
histórico de uso dele.

## Testes

```bash
npm test
```

77 testes cobrindo conversão de fuso (inclusive horário de verão), montagem da
grade, regras de reserva, exclusão mútua sob concorrência, check-in/check-out e
o cálculo do relatório.

Os testes montam o banco a partir dos arquivos gerados pelo drizzle-kit, não de
uma cópia escrita à mão: se alguém mudar `db/schema.ts` e esquecer de rodar
`npm run db:generate`, os testes quebram.

## Estrutura

```
core/        lógica pura e testável (tempo, grade, regras, hash de senha)
db/          schema Drizzle, adaptadores SQL e sementes
server/      API do Worker: rotas, autenticação e repositórios
worker/      entrada do Cloudflare Worker
src/         interface React
tests/       testes com node:test
drizzle/     migrações geradas
```

## O que ainda não está pronto

Coisas conscientemente deixadas de fora deste primeiro corte:

- **Confirmação de e-mail no cadastro.** Hoje qualquer pessoa com um e-mail do
  domínio aceito cria conta. Para um laboratório escolar isso costuma bastar, e
  o administrador pode suspender contas — mas se você quiser fechar de vez,
  o próximo passo é integrar um provedor de e-mail.
- **Recuperação de senha.** Depende do mesmo provedor de e-mail.
- **Lembretes automáticos** antes do horário reservado.
- **Cadastro de equipamento pela interface.** A API já aceita
  (`POST /api/admin/equipment`), mas o formulário ainda não existe no painel —
  por ora as máquinas entram pelos arquivos de semente.

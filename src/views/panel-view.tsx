import { useCallback, useEffect, useMemo, useState } from "react";

import { addDays, formatDateKeyLong, parseMinute, zonedToEpoch } from "../../core/time.ts";
import type {
  BookingView,
  EquipmentSummary,
  StatsReport,
  UserRole,
  UserStatus,
} from "../../core/types.ts";
import {
  ApiError,
  api,
  type ClosureRecord,
  type LabUser,
  type SessionResponse,
  type TrainingRecord,
} from "../api.ts";
import {
  Badge,
  Banner,
  Button,
  Card,
  Empty,
  Field,
  Loading,
  formatClock,
  formatDateTime,
  formatDuration,
  inputClass,
} from "../ui.tsx";

type PanelTab = "relatorio" | "hoje" | "pessoas" | "bloqueios";

export function PanelView({ session }: { session: SessionResponse }) {
  const [tab, setTab] = useState<PanelTab>("relatorio");
  const [equipment, setEquipment] = useState<EquipmentSummary[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .equipment()
      .then(({ equipment: list }) => setEquipment(list))
      .catch(() => setError("Falha ao carregar os equipamentos."));
  }, []);

  const tabs: { id: PanelTab; label: string }[] = [
    { id: "relatorio", label: "Relatório" },
    { id: "hoje", label: "Hoje" },
    { id: "pessoas", label: "Pessoas" },
    { id: "bloqueios", label: "Bloqueios" },
  ];

  return (
    <div className="flex flex-col gap-4">
      {error && <Banner kind="error">{error}</Banner>}

      <div className="flex overflow-x-auto border-b border-slate-200 dark:border-slate-800">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={[
              "min-h-10 shrink-0 border-b-2 px-4 text-sm font-medium transition-colors",
              tab === item.id
                ? "border-rose-700 text-slate-900 dark:text-slate-100"
                : "border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400",
            ].join(" ")}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === "relatorio" && <ReportPanel session={session} />}
      {tab === "hoje" && <TodayPanel session={session} />}
      {tab === "pessoas" && <PeoplePanel session={session} equipment={equipment} />}
      {tab === "bloqueios" && <ClosuresPanel session={session} equipment={equipment} />}
    </div>
  );
}

/* ------------------------------- relatório ------------------------------- */

/**
 * A resposta para "quantas vezes o laser foi usado". Mostra uso real e faltas
 * lado a lado: só o primeiro número justifica compra e manutenção, e só o
 * segundo explica por que a agenda parecia cheia.
 */
function ReportPanel({ session }: { session: SessionResponse }) {
  const [days, setDays] = useState(30);
  const [loaded, setLoaded] = useState<{ key: string; report: StatsReport } | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);

  const range = useMemo(
    () => ({ from: addDays(session.today, -days), to: session.today }),
    [session.today, days],
  );
  const rangeKey = `${range.from}:${range.to}`;

  useEffect(() => {
    let cancelled = false;
    const key = `${range.from}:${range.to}`;
    api.report(range.from, range.to).then(
      (next) => {
        if (!cancelled) setLoaded({ key, report: next });
      },
      (cause) => {
        if (cancelled) return;
        setError(cause instanceof ApiError ? cause.message : "Falha ao carregar.");
      },
    );
    return () => {
      cancelled = true;
    };
  }, [range]);

  /**
   * O relatório só vale se for o do período selecionado. Guardar a chave junto
   * dos dados evita mostrar por um instante os números do período anterior sob
   * o rótulo novo — e dispensa um estado separado de "carregando".
   */
  const report = loaded?.key === rangeKey ? loaded.report : null;

  function exportCsv() {
    if (!report) return;
    const linhas = [
      ["equipamento", "sessoes", "horas", "minutos", "alunos", "reservas", "cancelamentos", "faltas"],
      ...report.byEquipment.map((item) => [
        item.equipmentName,
        item.sessions,
        (item.minutes / 60).toFixed(2).replace(".", ","),
        item.minutes,
        item.distinctUsers,
        item.bookingsConfirmed,
        item.bookingsCancelled,
        item.noShows,
      ]),
    ];
    // `;` como separador e vírgula decimal: é o que o Excel em pt-BR espera.
    const csv = linhas.map((linha) => linha.join(";")).join("\r\n");
    // O BOM (U+FEFF) na frente é o que faz o Excel abrir o arquivo como UTF-8;
    // sem ele, "Relatório" chega com acentuação quebrada.
    const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `makerlab-uso-${range.from}-a-${range.to}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  if (error) return <Banner kind="error">{error}</Banner>;
  if (!report) return <Loading label="Somando as horas…" />;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        {[7, 30, 90, 365].map((option) => (
          <button
            key={option}
            type="button"
            onClick={() => setDays(option)}
            className={[
              "min-h-10 rounded border px-3 text-sm font-medium transition-colors",
              option === days
                ? "border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900"
                : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200",
            ].join(" ")}
          >
            {option === 365 ? "1 ano" : `${option} dias`}
          </button>
        ))}
        <span className="ml-auto">
          <Button variant="secondary" size="sm" onClick={exportCsv}>
            Baixar CSV
          </Button>
        </span>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Usos" value={String(report.totals.sessions)} />
        <Stat label="Horas de máquina" value={formatDuration(report.totals.minutes)} />
        <Stat label="Alunos atendidos" value={String(report.totals.distinctUsers)} />
        <Stat label="Faltas" value={String(report.totals.noShows)} tone="red" />
      </div>

      <Card title="Por equipamento">
        {report.byEquipment.length === 0 ? (
          <Empty>Nenhum uso registrado no período.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="py-2 pr-3 font-medium">Equipamento</th>
                  <th className="py-2 pr-3 text-right font-medium">Usos</th>
                  <th className="py-2 pr-3 text-right font-medium">Horas</th>
                  <th className="py-2 pr-3 text-right font-medium">Alunos</th>
                  <th className="py-2 text-right font-medium">Faltas</th>
                </tr>
              </thead>
              <tbody>
                {report.byEquipment.map((item) => (
                  <tr
                    key={item.equipmentId}
                    className="border-t border-slate-100 dark:border-slate-800"
                  >
                    <td className="py-2 pr-3">{item.equipmentName}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{item.sessions}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">
                      {formatDuration(item.minutes)}
                    </td>
                    <td className="py-2 pr-3 text-right tabular-nums">
                      {item.distinctUsers}
                    </td>
                    <td className="py-2 text-right tabular-nums">
                      {item.noShows > 0 ? (
                        <span className="text-red-600 dark:text-red-400">
                          {item.noShows}
                        </span>
                      ) : (
                        "0"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Por aluno">
        {report.byUser.length === 0 ? (
          <Empty>Nenhum uso registrado no período.</Empty>
        ) : (
          <ul className="flex flex-col gap-2 text-sm">
            {report.byUser.slice(0, 30).map((item) => (
              <li
                key={item.userId}
                className="flex items-center justify-between gap-3 border-b border-slate-100 pb-2 last:border-0 dark:border-slate-800"
              >
                <span className="min-w-0">
                  <span className="block truncate text-slate-800 dark:text-slate-200">
                    {item.userName}
                  </span>
                  {item.userEnrollment && (
                    <span className="block text-xs text-slate-500 dark:text-slate-400">
                      matrícula {item.userEnrollment}
                    </span>
                  )}
                </span>
                <span className="shrink-0 text-right text-xs text-slate-600 dark:text-slate-400">
                  <span className="block tabular-nums">
                    {item.sessions} uso(s) · {formatDuration(item.minutes)}
                  </span>
                  {item.noShows > 0 && (
                    <span className="block text-red-600 dark:text-red-400">
                      {item.noShows} falta(s)
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function Stat({
  label,
  value,
  tone = "slate",
}: {
  label: string;
  value: string;
  tone?: "slate" | "red";
}) {
  return (
    <div className="rounded border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
      <p className="text-xs text-slate-500 dark:text-slate-400">{label}</p>
      <p
        className={[
          "mt-1 text-xl font-semibold tabular-nums",
          tone === "red"
            ? "text-red-600 dark:text-red-400"
            : "text-slate-900 dark:text-slate-100",
        ].join(" ")}
      >
        {value}
      </p>
    </div>
  );
}

/* --------------------------------- hoje --------------------------------- */

function TodayPanel({ session }: { session: SessionResponse }) {
  const [dateKey, setDateKey] = useState(session.today);
  const [loaded, setLoaded] = useState<{ key: string; bookings: BookingView[] } | null>(
    null,
  );
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  const reload = useCallback(() => setReloadToken((token) => token + 1), []);

  useEffect(() => {
    let cancelled = false;
    api.agenda(dateKey).then(
      ({ bookings: list }) => {
        if (!cancelled) setLoaded({ key: dateKey, bookings: list });
      },
      (cause) => {
        if (cancelled) return;
        setError(cause instanceof ApiError ? cause.message : "Falha ao carregar.");
      },
    );
    return () => {
      cancelled = true;
    };
  }, [dateKey, reloadToken]);

  // Só exibe a lista quando ela é a do dia selecionado.
  const bookings = loaded?.key === dateKey ? loaded.bookings : null;

  async function checkIn(booking: BookingView) {
    setError(null);
    setMessage(null);
    try {
      await api.checkInBooking(booking.id);
      setMessage(`Check-in de ${booking.userName} registrado.`);
      reload();
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : "Não foi possível.");
    }
  }

  const timeZone = session.lab.timezone;

  return (
    <div className="flex flex-col gap-4">
      {error && (
        <Banner kind="error" onDismiss={() => setError(null)}>
          {error}
        </Banner>
      )}
      {message && (
        <Banner kind="success" onDismiss={() => setMessage(null)}>
          {message}
        </Banner>
      )}

      <div className="flex items-center gap-2">
        <Button variant="secondary" size="sm" onClick={() => setDateKey(addDays(dateKey, -1))}>
          ←
        </Button>
        <input
          type="date"
          className={inputClass}
          value={dateKey}
          onChange={(event) => event.target.value && setDateKey(event.target.value)}
        />
        <Button variant="secondary" size="sm" onClick={() => setDateKey(addDays(dateKey, 1))}>
          →
        </Button>
      </div>

      <Card title={formatDateKeyLong(dateKey)}>
        {!bookings ? (
          <Loading />
        ) : bookings.length === 0 ? (
          <Empty>Nenhuma reserva neste dia.</Empty>
        ) : (
          <ul className="flex flex-col gap-3">
            {bookings.map((booking) => (
              <li
                key={booking.id}
                className="rounded border border-slate-200 p-3 dark:border-slate-800"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium text-slate-900 dark:text-slate-100">
                      {formatClock(booking.startsAt, timeZone)}–
                      {formatClock(booking.endsAt, timeZone)} · {booking.equipmentName}
                    </p>
                    <p className="mt-0.5 truncate text-sm text-slate-600 dark:text-slate-400">
                      {booking.userName}
                      {booking.userEnrollment && ` · ${booking.userEnrollment}`}
                    </p>
                    {booking.purpose && (
                      <p className="mt-1 truncate text-xs text-slate-500 dark:text-slate-400">
                        {booking.purpose}
                      </p>
                    )}
                  </div>
                  <StatusBadge booking={booking} />
                </div>

                {booking.status === "confirmed" && !booking.checkedInAt && (
                  <div className="mt-2">
                    <Button size="sm" variant="secondary" onClick={() => checkIn(booking)}>
                      Registrar chegada
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function StatusBadge({ booking }: { booking: BookingView }) {
  if (booking.status === "cancelled") return <Badge tone="slate">Cancelada</Badge>;
  if (booking.checkedInAt && !booking.checkedOutAt) return <Badge tone="green">Em uso</Badge>;
  if (booking.checkedOutAt) return <Badge tone="sky">Concluída</Badge>;
  return <Badge tone="amber">Aguardando</Badge>;
}

/* -------------------------------- pessoas -------------------------------- */

function PeoplePanel({
  session,
  equipment,
}: {
  session: SessionResponse;
  equipment: EquipmentSummary[];
}) {
  const [users, setUsers] = useState<LabUser[] | null>(null);
  const [trainings, setTrainings] = useState<TrainingRecord[]>([]);
  const [equipmentId, setEquipmentId] = useState<string>("");
  const [filter, setFilter] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const isAdmin = session.user?.role === "admin";

  /**
   * O laboratório não exige capacitação hoje, então esta seção some da tela.
   * Ela reaparece sozinha no dia em que alguma máquina ligar `requiresTraining`
   * — a funcionalidade continua inteira no sistema, só não polui o painel
   * enquanto ninguém precisa dela.
   */
  const equipmentComCapacitacao = equipment.filter((item) => item.requiresTraining);
  const usaCapacitacao = equipmentComCapacitacao.length > 0;
  const selectedEquipment = usaCapacitacao
    ? equipmentId || equipmentComCapacitacao[0].id
    : "";

  const [reloadToken, setReloadToken] = useState(0);
  const reload = useCallback(() => setReloadToken((token) => token + 1), []);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      api.users(),
      selectedEquipment
        ? api.trainings(selectedEquipment)
        : Promise.resolve({ trainings: [] as TrainingRecord[] }),
    ]).then(
      ([{ users: list }, { trainings: granted }]) => {
        if (cancelled) return;
        setUsers(list);
        setTrainings(granted);
      },
      (cause) => {
        if (cancelled) return;
        setError(cause instanceof ApiError ? cause.message : "Falha ao carregar.");
      },
    );
    return () => {
      cancelled = true;
    };
  }, [selectedEquipment, reloadToken]);

  async function run(action: () => Promise<unknown>, note: string) {
    setError(null);
    setMessage(null);
    try {
      await action();
      setMessage(note);
      reload();
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : "Não foi possível.");
    }
  }

  const liberados = new Set(
    trainings.filter((item) => item.revokedAt === null).map((item) => item.userId),
  );

  const visiveis = (users ?? []).filter((user) => {
    const termo = filter.trim().toLowerCase();
    if (!termo) return true;
    return (
      user.name.toLowerCase().includes(termo) ||
      user.email.toLowerCase().includes(termo) ||
      (user.enrollment ?? "").toLowerCase().includes(termo)
    );
  });

  if (!users) return <Loading />;

  return (
    <div className="flex flex-col gap-4">
      {error && (
        <Banner kind="error" onDismiss={() => setError(null)}>
          {error}
        </Banner>
      )}
      {message && (
        <Banner kind="success" onDismiss={() => setMessage(null)}>
          {message}
        </Banner>
      )}

      {usaCapacitacao && (
        <Card title="Capacitação por equipamento">
          <Field
            label="Equipamento"
            hint="Só quem estiver liberado consegue agendar as máquinas que exigem capacitação."
          >
            <select
              className={inputClass}
              value={selectedEquipment}
              onChange={(event) => setEquipmentId(event.target.value)}
            >
              {equipmentComCapacitacao.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </Field>
        </Card>
      )}

      <Card title={`Pessoas (${visiveis.length})`}>
        <input
          className={`${inputClass} mb-3`}
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          placeholder="Buscar por nome, e-mail ou matrícula"
        />

        <ul className="flex flex-col gap-3">
          {visiveis.map((user) => (
            <li key={user.id} className="rounded border border-slate-200 p-3 dark:border-slate-800">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate font-medium text-slate-900 dark:text-slate-100">
                    {user.name}
                  </p>
                  <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                    {user.email}
                    {user.enrollment && ` · ${user.enrollment}`}
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {user.lastLoginAt
                      ? `Último acesso: ${formatDateTime(user.lastLoginAt, session.lab.timezone)}`
                      : "Nunca acessou"}
                  </p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  {user.status === "suspended" && <Badge tone="red">Suspenso</Badge>}
                  {user.role === "admin" && <Badge tone="sky">Admin</Badge>}
                  {user.role === "operator" && <Badge tone="sky">Equipe</Badge>}
                  {usaCapacitacao && liberados.has(user.id) && (
                    <Badge tone="green">Capacitado</Badge>
                  )}
                </div>
              </div>

              <div className="mt-3 flex flex-wrap gap-2">
                {usaCapacitacao &&
                  (liberados.has(user.id) ? (
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() =>
                        run(
                          () =>
                            api.revokeTraining({
                              equipmentId: selectedEquipment,
                              userId: user.id,
                            }),
                          `Capacitação de ${user.name} revogada.`,
                        )
                      }
                    >
                      Revogar capacitação
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        run(
                          () =>
                            api.grantTraining({
                              equipmentId: selectedEquipment,
                              userId: user.id,
                            }),
                          `${user.name} liberado.`,
                        )
                      }
                    >
                      Liberar capacitação
                    </Button>
                  ))}

                {isAdmin && user.id !== session.user?.id && (
                  <AccessControls
                    user={user}
                    onChange={(role, status) =>
                      run(
                        () => api.setUserAccess(user.id, role, status),
                        `Acesso de ${user.name} atualizado.`,
                      )
                    }
                  />
                )}
              </div>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

function AccessControls({
  user,
  onChange,
}: {
  user: LabUser;
  onChange: (role: UserRole, status: UserStatus) => void;
}) {
  return (
    <>
      <select
        aria-label={`Papel de ${user.name}`}
        className="min-h-9 rounded border border-slate-300 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
        value={user.role}
        onChange={(event) => onChange(event.target.value as UserRole, user.status)}
      >
        <option value="student">Aluno</option>
        <option value="operator">Equipe</option>
        <option value="admin">Administrador</option>
      </select>
      <Button
        size="sm"
        variant={user.status === "active" ? "danger" : "secondary"}
        onClick={() =>
          onChange(user.role, user.status === "active" ? "suspended" : "active")
        }
      >
        {user.status === "active" ? "Suspender" : "Reativar"}
      </Button>
    </>
  );
}

/* ------------------------------- bloqueios ------------------------------- */

function ClosuresPanel({
  session,
  equipment,
}: {
  session: SessionResponse;
  equipment: EquipmentSummary[];
}) {
  const [closures, setClosures] = useState<ClosureRecord[] | null>(null);
  const [equipmentId, setEquipmentId] = useState("");
  const [dateKey, setDateKey] = useState(session.today);
  const [from, setFrom] = useState("08:00");
  const [to, setTo] = useState("18:00");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const [reloadToken, setReloadToken] = useState(0);
  const reload = useCallback(() => setReloadToken((token) => token + 1), []);

  useEffect(() => {
    let cancelled = false;
    api.closures().then(
      ({ closures: list }) => {
        if (!cancelled) setClosures(list);
      },
      (cause) => {
        if (cancelled) return;
        setError(cause instanceof ApiError ? cause.message : "Falha ao carregar.");
      },
    );
    return () => {
      cancelled = true;
    };
  }, [reloadToken]);

  async function create() {
    setError(null);
    setMessage(null);

    const startMinute = parseMinute(from);
    const endMinute = parseMinute(to);
    if (startMinute === null || endMinute === null || endMinute <= startMinute) {
      setError("Informe um intervalo de horário válido.");
      return;
    }
    if (!reason.trim()) {
      setError("Descreva o motivo do bloqueio.");
      return;
    }

    try {
      await api.createClosure({
        equipmentId: equipmentId || null,
        startsAt: zonedToEpoch(dateKey, startMinute, session.lab.timezone),
        endsAt: zonedToEpoch(dateKey, endMinute, session.lab.timezone),
        reason: reason.trim(),
      });
      setMessage("Bloqueio criado.");
      setReason("");
      reload();
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : "Não foi possível.");
    }
  }

  const timeZone = session.lab.timezone;

  return (
    <div className="flex flex-col gap-4">
      {error && (
        <Banner kind="error" onDismiss={() => setError(null)}>
          {error}
        </Banner>
      )}
      {message && (
        <Banner kind="success" onDismiss={() => setMessage(null)}>
          {message}
        </Banner>
      )}

      <Card title="Novo bloqueio">
        <div className="flex flex-col gap-3">
          <Field
            label="Equipamento"
            hint="Deixe em “Todos” para feriado ou fechamento do laboratório inteiro."
          >
            <select
              className={inputClass}
              value={equipmentId}
              onChange={(event) => setEquipmentId(event.target.value)}
            >
              <option value="">Todos os equipamentos</option>
              {equipment.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </Field>

          <Field label="Data">
            <input
              type="date"
              className={inputClass}
              value={dateKey}
              onChange={(event) => event.target.value && setDateKey(event.target.value)}
            />
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Das">
              <input
                type="time"
                className={inputClass}
                value={from}
                onChange={(event) => setFrom(event.target.value)}
              />
            </Field>
            <Field label="Até">
              <input
                type="time"
                className={inputClass}
                value={to}
                onChange={(event) => setTo(event.target.value)}
              />
            </Field>
          </div>

          <Field label="Motivo">
            <input
              className={inputClass}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              maxLength={160}
              placeholder="Ex.: manutenção do tubo, feriado municipal"
            />
          </Field>

          <Button onClick={create} full>
            Criar bloqueio
          </Button>

          <p className="text-xs text-slate-500 dark:text-slate-400">
            Bloquear não cancela reservas que já existiam no horário — confira a
            aba “Hoje” e avise quem for afetado.
          </p>
        </div>
      </Card>

      <Card title="Bloqueios ativos">
        {!closures ? (
          <Loading />
        ) : closures.length === 0 ? (
          <Empty>Nenhum bloqueio cadastrado.</Empty>
        ) : (
          <ul className="flex flex-col gap-2 text-sm">
            {closures.map((closure) => (
              <li
                key={closure.id}
                className="flex items-center justify-between gap-3 border-b border-slate-100 pb-2 last:border-0 dark:border-slate-800"
              >
                <span className="min-w-0">
                  <span className="block truncate text-slate-800 dark:text-slate-200">
                    {closure.reason}
                  </span>
                  <span className="block text-xs text-slate-500 dark:text-slate-400">
                    {formatDateTime(closure.startsAt, timeZone)} até{" "}
                    {formatDateTime(closure.endsAt, timeZone)}
                    {" · "}
                    {closure.equipmentId
                      ? (equipment.find((item) => item.id === closure.equipmentId)?.name ??
                        "equipamento")
                      : "todos os equipamentos"}
                  </span>
                </span>
                <Button
                  size="sm"
                  variant="danger"
                  onClick={async () => {
                    await api.deleteClosure(closure.id);
                    reload();
                  }}
                >
                  Remover
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

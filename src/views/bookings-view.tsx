import { useCallback, useEffect, useState } from "react";

import type { BookingView } from "../../core/types.ts";
import {
  ApiError,
  api,
  type BookingsResponse,
  type SessionResponse,
} from "../api.ts";
import {
  Badge,
  Banner,
  Button,
  Card,
  Empty,
  Loading,
  formatClock,
  formatDateTime,
  formatDuration,
  inputClass,
} from "../ui.tsx";

/** A janela de check-in abre 15 min antes — a mesma regra que o servidor aplica. */
const CHECK_IN_GRACE_MS = 15 * 60_000;

/**
 * Reservas do aluno e a sessão em andamento.
 *
 * O check-out fica no topo, e não junto da reserva: é a ação que o aluno
 * precisa achar depressa quando termina o trabalho, e é dela que sai a contagem
 * de horas de máquina.
 */
export function BookingsView({ session }: { session: SessionResponse }) {
  const [data, setData] = useState<BookingsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);

  /**
   * O relógio começa no horário do servidor e passa a andar sozinho. Sem ele o
   * botão de check-in só apareceria depois de o aluno recarregar a página.
   */
  const [now, setNow] = useState(session.serverNow);

  const reload = useCallback(() => setReloadToken((token) => token + 1), []);

  useEffect(() => {
    let cancelled = false;
    api.bookings().then(
      (next) => {
        if (!cancelled) setData(next);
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

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  async function run(action: () => Promise<unknown>, message: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await action();
      setNotice(message);
      reload();
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : "Não foi possível.");
    } finally {
      setBusy(false);
    }
  }

  if (!data) return <Loading />;

  const timeZone = session.lab.timezone;
  const openSession = data.openSession;

  return (
    <div className="flex flex-col gap-4">
      {error && (
        <Banner kind="error" onDismiss={() => setError(null)}>
          {error}
        </Banner>
      )}
      {notice && (
        <Banner kind="success" onDismiss={() => setNotice(null)}>
          {notice}
        </Banner>
      )}

      {openSession && (
        <Card title="Em uso agora">
          <p className="text-sm text-slate-700 dark:text-slate-300">
            <strong>{openSession.equipmentName}</strong> · entrada às{" "}
            {formatClock(openSession.checkedInAt, timeZone)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Encerre ao terminar — é isso que registra suas horas de máquina e
            libera o equipamento para o próximo.
          </p>
          <div className="mt-3 flex flex-col gap-2">
            <input
              className={inputClass}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              maxLength={500}
              placeholder="Observações (opcional): material usado, problemas…"
            />
            <Button
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await api.checkOut(openSession.id, notes.trim());
                  setNotes("");
                }, "Sessão encerrada. Obrigado por registrar!")
              }
              full
            >
              Encerrar uso
            </Button>
          </div>
        </Card>
      )}

      <Card title="Próximas reservas">
        {data.upcoming.length === 0 ? (
          <Empty>
            Você não tem reservas. Vá em “Agendar” para marcar um horário.
          </Empty>
        ) : (
          <ul className="flex flex-col gap-3">
            {data.upcoming.map((booking) => (
              <li key={booking.id}>
                <BookingRow
                  booking={booking}
                  timeZone={timeZone}
                  now={now}
                  busy={busy}
                  onCheckIn={() =>
                    run(
                      () => api.checkInBooking(booking.id),
                      "Check-in feito. Bom trabalho!",
                    )
                  }
                  onCancel={() =>
                    run(
                      () => api.cancelBooking(booking.id, ""),
                      "Reserva cancelada.",
                    )
                  }
                />
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title="Histórico">
        {data.history.length === 0 ? (
          <Empty>Nada por aqui ainda.</Empty>
        ) : (
          <ul className="flex flex-col gap-2 text-sm">
            {data.history.map((booking) => (
              <li
                key={booking.id}
                className="flex items-center justify-between gap-3 border-b border-slate-100 pb-2 last:border-0 dark:border-slate-800"
              >
                <span className="min-w-0">
                  <span className="block truncate text-slate-800 dark:text-slate-200">
                    {booking.equipmentName}
                  </span>
                  <span className="block text-xs text-slate-500 dark:text-slate-400">
                    {formatDateTime(booking.startsAt, timeZone)}
                    {booking.checkedInAt && booking.checkedOutAt && (
                      <>
                        {" · "}
                        {formatDuration(
                          Math.round(
                            (booking.checkedOutAt - booking.checkedInAt) / 60000,
                          ),
                        )}{" "}
                        de uso
                      </>
                    )}
                  </span>
                </span>
                <HistoryBadge booking={booking} now={now} />
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function BookingRow({
  booking,
  timeZone,
  now,
  busy,
  onCheckIn,
  onCancel,
}: {
  booking: BookingView;
  timeZone: string;
  now: number;
  busy: boolean;
  onCheckIn: () => void;
  onCancel: () => void;
}) {
  const canCheckIn =
    !booking.checkedInAt &&
    booking.status === "confirmed" &&
    now >= booking.startsAt - CHECK_IN_GRACE_MS &&
    now < booking.endsAt;

  return (
    <div className="rounded border border-slate-200 p-3 dark:border-slate-800">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate font-medium text-slate-900 dark:text-slate-100">
            {booking.equipmentName}
          </p>
          <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">
            {formatDateTime(booking.startsAt, timeZone)} às{" "}
            {formatClock(booking.endsAt, timeZone)}
          </p>
          {booking.purpose && (
            <p className="mt-1 truncate text-xs text-slate-500 dark:text-slate-400">
              {booking.purpose}
            </p>
          )}
        </div>
        {booking.checkedInAt && !booking.checkedOutAt && (
          <Badge tone="green">Em uso</Badge>
        )}
      </div>

      <div className="mt-3 flex gap-2">
        {canCheckIn && (
          <Button size="sm" onClick={onCheckIn} disabled={busy}>
            Cheguei (check-in)
          </Button>
        )}
        {booking.status === "confirmed" && !booking.checkedInAt && (
          <Button size="sm" variant="danger" onClick={onCancel} disabled={busy}>
            Cancelar
          </Button>
        )}
      </div>

      {!canCheckIn && !booking.checkedInAt && booking.status === "confirmed" && (
        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
          O check-in abre 15 minutos antes do horário.
        </p>
      )}
    </div>
  );
}

function HistoryBadge({ booking, now }: { booking: BookingView; now: number }) {
  if (booking.status === "cancelled") return <Badge tone="slate">Cancelada</Badge>;
  if (booking.checkedInAt) return <Badge tone="green">Usada</Badge>;
  if (booking.endsAt < now) return <Badge tone="red">Não compareceu</Badge>;
  return <Badge tone="sky">Agendada</Badge>;
}

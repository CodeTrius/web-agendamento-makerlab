import { useCallback, useEffect, useMemo, useState } from "react";

import { maxContiguousFreeSlots } from "../../core/availability.ts";
import {
  addDays,
  formatDateKeyLong,
  formatDateKeyShort,
  formatMinute,
} from "../../core/time.ts";
import type { EquipmentSummary, Slot } from "../../core/types.ts";
import { ApiError, api, type DayResponse, type SessionResponse } from "../api.ts";
import {
  Badge,
  Banner,
  Button,
  Card,
  Empty,
  Field,
  Loading,
  formatDuration,
  inputClass,
} from "../ui.tsx";

/**
 * Escolher máquina, dia e horário. O caminho é curto de propósito: tocar num
 * horário livre já abre a confirmação, sem tela intermediária.
 */
export function AgendaView({ session }: { session: SessionResponse }) {
  const [equipment, setEquipment] = useState<EquipmentSummary[] | null>(null);
  const [equipmentId, setEquipmentId] = useState<string | null>(null);
  const [dateKey, setDateKey] = useState(session.today);
  const [day, setDay] = useState<DayResponse | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [slotCount, setSlotCount] = useState(1);
  const [purpose, setPurpose] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);

  const reloadDay = useCallback(() => setReloadToken((token) => token + 1), []);

  useEffect(() => {
    let cancelled = false;
    api.equipment().then(
      ({ equipment: list }) => {
        if (cancelled) return;
        setEquipment(list);
        // Com uma máquina só — o caso do laboratório agora — não faz sentido
        // pedir para o aluno escolher: já entra selecionada.
        setEquipmentId((current) => current ?? list[0]?.id ?? null);
      },
      (cause) => {
        if (cancelled) return;
        setError(cause instanceof ApiError ? cause.message : "Falha ao carregar.");
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!equipmentId) return;
    let cancelled = false;
    api.day(equipmentId, dateKey).then(
      (next) => {
        if (!cancelled) setDay(next);
      },
      (cause) => {
        if (cancelled) return;
        setError(
          cause instanceof ApiError ? cause.message : "Falha ao carregar o dia.",
        );
      },
    );
    return () => {
      cancelled = true;
    };
  }, [equipmentId, dateKey, reloadToken]);

  const current = equipment?.find((item) => item.id === equipmentId) ?? null;

  /**
   * A grade só é a do dia escolhido quando a resposta bate com a seleção. Isso
   * evita mostrar por um instante a grade do dia anterior sob o cabeçalho do
   * dia novo, e dispensa um estado separado de "carregando".
   */
  const dayIsCurrent =
    day !== null && day.dateKey === dateKey && day.equipment.id === equipmentId;

  const days = useMemo(() => {
    const horizon = current?.horizonDays ?? 14;
    return Array.from({ length: horizon + 1 }, (_, index) =>
      addDays(session.today, index),
    );
  }, [current?.horizonDays, session.today]);

  const maxSlots = useMemo(() => {
    if (!dayIsCurrent || selected === null || !current) return 1;
    return maxContiguousFreeSlots(day.slots, selected, current.maxSlots);
  }, [day, dayIsCurrent, selected, current]);

  function chooseDate(next: string) {
    setDateKey(next);
    setSelected(null);
  }

  function chooseEquipment(next: string) {
    setEquipmentId(next);
    setSelected(null);
  }

  function pickSlot(index: number) {
    setSelected(index);
    setSlotCount(Math.max(current?.minSlots ?? 1, 1));
    setError(null);
    setSuccess(null);
  }

  async function confirm() {
    if (!dayIsCurrent || selected === null || !current) return;
    const first = day.slots[selected];
    const last = day.slots[selected + slotCount - 1];
    if (!first || !last) return;

    setBusy(true);
    setError(null);
    try {
      await api.createBooking({
        equipmentId: current.id,
        startsAt: first.startsAt,
        endsAt: last.endsAt,
        purpose: purpose.trim(),
      });
      setSuccess(
        `Reservado: ${formatDateKeyShort(dateKey)}, ${formatMinute(first.startMinute)} às ${formatMinute(last.endMinute)}.`,
      );
      setPurpose("");
      setSelected(null);
      reloadDay();
    } catch (cause) {
      setError(
        cause instanceof ApiError ? cause.message : "Não foi possível reservar.",
      );
      // Conflito significa que a grade na tela está velha: recarregar mostra o
      // horário já ocupado, em vez de deixar o aluno tentar de novo em vão.
      if (cause instanceof ApiError && cause.code === "slot-taken") {
        setSelected(null);
        reloadDay();
      }
    } finally {
      setBusy(false);
    }
  }

  if (!equipment) return <Loading />;
  if (equipment.length === 0) {
    return <Empty>Nenhum equipamento cadastrado ainda.</Empty>;
  }

  return (
    <div className="flex flex-col gap-4">
      {error && (
        <Banner kind="error" onDismiss={() => setError(null)}>
          {error}
        </Banner>
      )}
      {success && (
        <Banner kind="success" onDismiss={() => setSuccess(null)}>
          {success}
        </Banner>
      )}

      {equipment.length > 1 && (
        <div className="flex gap-2 overflow-x-auto pb-1">
          {equipment.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => chooseEquipment(item.id)}
              className={[
                "min-h-11 shrink-0 rounded border px-4 text-sm font-medium transition-colors",
                item.id === equipmentId
                  ? "border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900"
                  : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200",
              ].join(" ")}
            >
              {item.name}
            </button>
          ))}
        </div>
      )}

      {current && (
        <Card
          title={current.name}
          // Sem etiqueta quando está tudo certo: "Liberado" em toda visita é
          // ruído. O aviso só aparece quando há de fato um impedimento.
          action={
            current.viewerCanBook ? null : (
              <Badge tone="amber">{current.blockedReason}</Badge>
            )
          }
        >
          {current.description && (
            <p className="text-sm text-slate-600 dark:text-slate-400">
              {current.description}
            </p>
          )}
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            Blocos de {current.slotMinutes} min · até{" "}
            {formatDuration(current.slotMinutes * current.maxSlots)} por reserva ·
            máximo de {current.maxActiveBookingsPerUser} reserva(s) futura(s)
          </p>
          {!current.viewerCanBook &&
            current.blockedReason === "Capacitação pendente" && (
              <p className="mt-2 text-sm text-amber-700 dark:text-amber-300">
                Procure a equipe do laboratório para fazer a capacitação desta
                máquina.
              </p>
            )}
        </Card>
      )}

      {/* Faixa de dias. Rola na horizontal para caber no celular. */}
      <div className="flex gap-2 overflow-x-auto pb-1">
        {days.map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => chooseDate(key)}
            aria-current={key === dateKey ? "date" : undefined}
            className={[
              "min-h-11 shrink-0 rounded border px-3 text-sm font-medium transition-colors",
              key === dateKey
                ? "border-rose-700 bg-rose-700 text-white"
                : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200",
            ].join(" ")}
          >
            {key === session.today ? "Hoje" : formatDateKeyShort(key)}
          </button>
        ))}
      </div>

      <Card title={formatDateKeyLong(dateKey)}>
        {!dayIsCurrent ? (
          <Loading label="Carregando horários…" />
        ) : day.slots.length === 0 ? (
          <Empty>Sem funcionamento neste dia.</Empty>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
              {day.slots.map((slot, index) => (
                <SlotButton
                  key={slot.startsAt}
                  slot={slot}
                  selected={index === selected}
                  disabled={!current?.viewerCanBook}
                  onPick={() => pickSlot(index)}
                />
              ))}
            </div>
            <Legend />
          </>
        )}
      </Card>

      {dayIsCurrent && selected !== null && current && (
        <Card title="Confirmar reserva">
          <div className="flex flex-col gap-4">
            <p className="text-sm text-slate-700 dark:text-slate-300">
              {formatDateKeyLong(dateKey)}, a partir das{" "}
              <strong>{formatMinute(day.slots[selected].startMinute)}</strong>
            </p>

            <Field label="Duração">
              <div className="flex flex-wrap gap-2">
                {Array.from({ length: maxSlots }, (_, index) => index + 1)
                  .filter((count) => count >= current.minSlots)
                  .map((count) => (
                    <button
                      key={count}
                      type="button"
                      onClick={() => setSlotCount(count)}
                      className={[
                        "min-h-11 rounded border px-4 text-sm font-medium transition-colors",
                        count === slotCount
                          ? "border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900"
                          : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200",
                      ].join(" ")}
                    >
                      {formatDuration(count * current.slotMinutes)}
                    </button>
                  ))}
              </div>
            </Field>

            <p className="text-sm text-slate-600 dark:text-slate-400">
              Termina às{" "}
              <strong>
                {formatMinute(
                  day.slots[Math.min(selected + slotCount - 1, day.slots.length - 1)]
                    .endMinute,
                )}
              </strong>
            </p>

            <Field
              label="O que você vai fazer?"
              hint="Ajuda a equipe a preparar o material. Opcional."
            >
              <input
                className={inputClass}
                value={purpose}
                onChange={(event) => setPurpose(event.target.value)}
                maxLength={280}
                placeholder="Ex.: corte de 2 chapas de MDF 3 mm"
              />
            </Field>

            <div className="flex gap-2">
              <Button onClick={confirm} disabled={busy} full>
                {busy ? "Reservando…" : "Confirmar reserva"}
              </Button>
              <Button variant="ghost" onClick={() => setSelected(null)}>
                Cancelar
              </Button>
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}

function SlotButton({
  slot,
  selected,
  disabled,
  onPick,
}: {
  slot: Slot;
  selected: boolean;
  disabled: boolean;
  onPick: () => void;
}) {
  const label = formatMinute(slot.startMinute);
  const clickable = slot.state === "free" && !disabled;

  /**
   * Um acento só. O horário livre é o único que parece clicável — fundo claro,
   * borda nítida, texto escuro — e a reserva do próprio aluno é a única
   * preenchida. Pintar cada estado de uma cor diferente deixaria a grade
   * parecendo um gráfico, e não uma lista de horários.
   */
  const tone = {
    free: "border-slate-300 bg-white text-slate-900 hover:border-rose-700 hover:bg-rose-50 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-rose-950",
    mine: "border-rose-700 bg-rose-700 text-white dark:border-rose-800 dark:bg-rose-800",
    booked:
      "border-transparent bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500",
    closed:
      "border-dashed border-slate-300 bg-transparent text-slate-400 dark:border-slate-700 dark:text-slate-500",
    past: "border-transparent bg-transparent text-slate-300 dark:text-slate-700",
  }[slot.state];

  const description = {
    free: "livre",
    mine: "sua reserva",
    booked: slot.bookedBy ? `reservado por ${slot.bookedBy}` : "reservado",
    closed: slot.note ?? "fechado",
    past: "indisponível",
  }[slot.state];

  return (
    <button
      type="button"
      onClick={clickable ? onPick : undefined}
      disabled={!clickable}
      aria-label={`${label} — ${description}`}
      className={[
        "min-h-14 rounded border px-2 py-2 text-sm font-medium tabular-nums transition-colors",
        "disabled:cursor-not-allowed",
        selected
          ? "outline-2 outline-offset-1 outline-rose-700 dark:outline-offset-2"
          : "",
        tone,
      ].join(" ")}
    >
      <span className="block">{label}</span>
      <span className="block text-[10px] font-normal opacity-75">{description}</span>
    </button>
  );
}

function Legend() {
  const items = [
    ["border-slate-300 bg-white dark:border-slate-600 dark:bg-slate-900", "Livre"],
    ["border-rose-700 bg-rose-700", "Sua reserva"],
    ["border-transparent bg-slate-200 dark:bg-slate-700", "Ocupado"],
    ["border-dashed border-slate-300 dark:border-slate-600", "Fechado"],
  ] as const;

  return (
    <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-xs text-slate-500 dark:text-slate-400">
      {items.map(([tone, label]) => (
        <li key={label} className="flex items-center gap-1.5">
          <span className={`inline-block size-3 rounded-sm border ${tone}`} />
          {label}
        </li>
      ))}
    </ul>
  );
}

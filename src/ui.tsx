import type { ReactNode } from "react";

/**
 * Peças de interface.
 *
 * A linguagem visual é deliberadamente sóbria: um acento só (rosa, a cor do
 * laser), cinza para todo o resto, hairline no lugar de sombra e cantos
 * discretos. Cor aqui é informação — o verde/âmbar/vermelho aparece apenas
 * onde distingue "pode cortar" de "não entra na máquina". Espalhar cor por
 * decoração é o que faz uma interface parecer template.
 */

type ButtonProps = {
  children: ReactNode;
  onClick?: () => void;
  type?: "button" | "submit";
  variant?: "primary" | "secondary" | "ghost" | "danger";
  disabled?: boolean;
  full?: boolean;
  size?: "md" | "sm";
};

const VARIANTS = {
  primary:
    "bg-rose-700 text-white hover:bg-rose-800 focus-visible:outline-rose-700 disabled:bg-slate-300 dark:disabled:bg-slate-700",
  secondary:
    "bg-white text-slate-800 border border-slate-300 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-200 dark:border-slate-700 dark:hover:bg-slate-800",
  ghost:
    "bg-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-slate-800",
  danger:
    "bg-white text-red-800 border border-red-300 hover:bg-red-50 dark:bg-slate-900 dark:text-red-300 dark:border-red-900 dark:hover:bg-red-950",
} as const;

export function Button({
  children,
  onClick,
  type = "button",
  variant = "primary",
  disabled = false,
  full = false,
  size = "md",
}: ButtonProps) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={[
        "inline-flex items-center justify-center gap-2 rounded font-medium",
        "transition-colors focus-visible:outline-2 focus-visible:outline-offset-2",
        "disabled:cursor-not-allowed disabled:opacity-60",
        size === "md" ? "min-h-11 px-4 text-sm" : "min-h-9 px-3 text-xs",
        full ? "w-full" : "",
        VARIANTS[variant],
      ].join(" ")}
    >
      {children}
    </button>
  );
}

/**
 * Cartão. Sem sombra: uma borda de 1px separa tanto quanto, e uma tela cheia
 * de cartões flutuantes é justamente o que dá aparência de template.
 */
export function Card({
  children,
  title,
  action,
}: {
  children: ReactNode;
  title?: string;
  action?: ReactNode;
}) {
  return (
    <section className="rounded border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      {(title || action) && (
        <header className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-2.5 dark:border-slate-800">
          {title && (
            <h2 className="text-xs font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">
              {title}
            </h2>
          )}
          {action}
        </header>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300">
        {label}
      </span>
      {children}
      {hint && (
        <span className="mt-1 block text-xs text-slate-500 dark:text-slate-400">
          {hint}
        </span>
      )}
    </label>
  );
}

export const inputClass =
  "w-full min-h-11 rounded border border-slate-300 bg-white px-3 text-base text-slate-900 " +
  "placeholder:text-slate-400 focus:border-rose-700 focus:outline-none focus:ring-1 focus:ring-rose-700 " +
  "dark:bg-slate-900 dark:text-slate-100 dark:border-slate-700";

/**
 * Aviso. A cor vive numa faixa lateral, não no fundo inteiro: o texto continua
 * legível sobre branco e a tela não fica um mosaico de retângulos pastel.
 */
export function Banner({
  kind,
  children,
  onDismiss,
}: {
  kind: "error" | "success" | "info";
  children: ReactNode;
  onDismiss?: () => void;
}) {
  const tone = {
    error: "border-l-red-700 text-red-900 dark:text-red-200",
    success: "border-l-emerald-700 text-emerald-900 dark:text-emerald-200",
    info: "border-l-slate-400 text-slate-700 dark:text-slate-300",
  }[kind];

  return (
    <div
      // `alert` faz o leitor de tela anunciar o erro assim que ele aparece.
      role={kind === "error" ? "alert" : "status"}
      className={[
        "flex items-start justify-between gap-3 rounded border border-slate-200 border-l-4",
        "bg-white px-4 py-3 text-sm dark:border-slate-800 dark:bg-slate-900",
        tone,
      ].join(" ")}
    >
      <span>{children}</span>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Fechar aviso"
          className="shrink-0 px-1 text-lg leading-none text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
        >
          ×
        </button>
      )}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <p className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
      {children}
    </p>
  );
}

export function Loading({ label = "Carregando…" }: { label?: string }) {
  return (
    <p className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
      {label}
    </p>
  );
}

/**
 * Etiqueta de estado. Contorno em vez de pastilha preenchida — marca a
 * informação sem competir com o texto ao lado.
 */
export function Badge({
  children,
  tone = "slate",
}: {
  children: ReactNode;
  tone?: "slate" | "green" | "amber" | "red" | "sky";
}) {
  const tones = {
    slate: "border-slate-300 text-slate-600 dark:border-slate-700 dark:text-slate-400",
    green:
      "border-emerald-300 text-emerald-800 dark:border-emerald-800 dark:text-emerald-300",
    amber: "border-amber-300 text-amber-800 dark:border-amber-800 dark:text-amber-300",
    red: "border-red-300 text-red-800 dark:border-red-900 dark:text-red-300",
    sky: "border-slate-300 text-slate-600 dark:border-slate-700 dark:text-slate-400",
  } as const;

  return (
    <span
      className={`inline-flex items-center rounded-sm border px-1.5 py-px text-[11px] font-medium ${tones[tone]}`}
    >
      {children}
    </span>
  );
}

/** Formata minutos como "1 h 30 min" — mais legível que "90 min" num painel. */
export function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

export function formatClock(epochMs: number, timeZone: string): string {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(epochMs));
}

export function formatDateTime(epochMs: number, timeZone: string): string {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone,
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(epochMs));
}

import { useCallback, useEffect, useState } from "react";

import { api, type SessionResponse } from "./api.ts";
import { Loading } from "./ui.tsx";
import { AuthView } from "./views/auth-view.tsx";
import { AgendaView } from "./views/agenda-view.tsx";
import { BookingsView } from "./views/bookings-view.tsx";
import { GuiaView } from "./views/guia-view.tsx";
import { PanelView } from "./views/panel-view.tsx";

type Tab = "agenda" | "reservas" | "guia" | "painel";

export function App() {
  const [session, setSession] = useState<SessionResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<Tab>("agenda");
  const [reloadToken, setReloadToken] = useState(0);

  /**
   * Recarregar é um incremento de contador, e não uma chamada direta: assim o
   * `setState` acontece dentro da resposta assíncrona, e não no corpo do
   * efeito, que dispararia um render em cascata a cada montagem.
   */
  const refresh = useCallback(() => setReloadToken((token) => token + 1), []);

  useEffect(() => {
    // `cancelled` protege contra a resposta chegar depois da desmontagem.
    let cancelled = false;
    api.session().then(
      (next) => {
        if (cancelled) return;
        setSession(next);
        setLoading(false);
      },
      () => {
        if (cancelled) return;
        setSession(null);
        setLoading(false);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [reloadToken]);

  if (loading) {
    return (
      <main className="mx-auto max-w-md p-4">
        <Loading label="Abrindo o MAKER LAB…" />
      </main>
    );
  }

  if (!session?.user) {
    return (
      <AuthView
        labName={session?.lab.name ?? "MAKER LAB"}
        allowedDomains={session?.allowedEmailDomains ?? []}
        onAuthenticated={refresh}
      />
    );
  }

  const { user, lab } = session;
  const isStaff = user.role === "operator" || user.role === "admin";

  async function signOut() {
    await api.logout();
    setTab("agenda");
    refresh();
  }

  // Rótulos curtos porque são quatro abas numa tela de celular.
  const tabs: { id: Tab; label: string }[] = [
    { id: "agenda", label: "Agendar" },
    { id: "reservas", label: "Reservas" },
    { id: "guia", label: "Guia" },
    ...(isStaff ? [{ id: "painel" as const, label: "Painel" }] : []),
  ];

  return (
    <div className="min-h-dvh pb-24">
      <header className="border-b border-slate-200 bg-white/90 backdrop-blur dark:border-slate-800 dark:bg-slate-900/90">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3">
          <div className="min-w-0">
            <h1 className="truncate text-base font-semibold text-slate-900 dark:text-slate-100">
              {lab.name}
            </h1>
            <p className="truncate text-xs text-slate-500 dark:text-slate-400">
              {user.name}
              {user.role === "admin" && " · administração"}
              {user.role === "operator" && " · equipe"}
            </p>
          </div>
          <button
            type="button"
            onClick={signOut}
            className="shrink-0 rounded px-3 py-2 text-sm text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Sair
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-4">
        {tab === "agenda" && <AgendaView session={session} />}
        {tab === "reservas" && <BookingsView session={session} />}
        {tab === "guia" && <GuiaView />}
        {tab === "painel" && isStaff && <PanelView session={session} />}
      </main>

      {/*
        Navegação fixa embaixo: no celular o polegar alcança a base da tela, e
        é lá que o aluno usa o sistema — em pé, na frente da máquina.
      */}
      <nav className="fixed inset-x-0 bottom-0 border-t border-slate-200 bg-white/95 backdrop-blur dark:border-slate-800 dark:bg-slate-900/95">
        <div className="mx-auto flex max-w-3xl">
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              aria-current={tab === item.id ? "page" : undefined}
              className={[
                "flex-1 border-t-2 px-2 py-3 text-center text-sm font-medium transition-colors",
                "min-h-14 pb-[max(0.75rem,env(safe-area-inset-bottom))]",
                tab === item.id
                  ? "border-rose-700 text-slate-900 dark:text-slate-100"
                  : "border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200",
              ].join(" ")}
            >
              {item.label}
            </button>
          ))}
        </div>
      </nav>
    </div>
  );
}

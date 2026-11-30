import { useState, type FormEvent } from "react";

import { ApiError, api } from "../api.ts";
import { Banner, Button, Field, inputClass } from "../ui.tsx";

/** Entrar e criar conta, na mesma tela, alternando por um botão. */
export function AuthView({
  labName,
  allowedDomains,
  onAuthenticated,
}: {
  labName: string;
  allowedDomains: string[];
  onAuthenticated: () => void;
}) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [enrollment, setEnrollment] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (mode === "login") {
        await api.login({ email, password });
      } else {
        await api.register({
          name,
          email,
          enrollment: enrollment.trim() || null,
          password,
        });
      }
      onAuthenticated();
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.message
          : "Não foi possível conectar. Verifique sua internet.",
      );
    } finally {
      setBusy(false);
    }
  }

  const isRegister = mode === "register";

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 p-4">
      <div className="text-center">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
          {labName}
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Agende o uso dos equipamentos e acompanhe suas horas de máquina.
        </p>
      </div>

      <form
        onSubmit={submit}
        className="flex flex-col gap-4 rounded border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
      >
        <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
          {isRegister ? "Criar conta" : "Entrar"}
        </h2>

        {error && <Banner kind="error">{error}</Banner>}

        {isRegister && (
          <Field label="Nome completo">
            <input
              className={inputClass}
              value={name}
              onChange={(event) => setName(event.target.value)}
              autoComplete="name"
              required
              minLength={3}
            />
          </Field>
        )}

        <Field
          label="E-mail institucional"
          hint={
            allowedDomains.length > 0
              ? `Aceitamos: ${allowedDomains.join(", ")}`
              : undefined
          }
        >
          <input
            className={inputClass}
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            autoComplete="email"
            required
          />
        </Field>

        {isRegister && (
          <Field label="Matrícula" hint="Opcional, mas ajuda a equipe a te achar.">
            <input
              className={inputClass}
              value={enrollment}
              onChange={(event) => setEnrollment(event.target.value)}
              inputMode="numeric"
            />
          </Field>
        )}

        <Field
          label="Senha"
          hint={isRegister ? "Mínimo de 8 caracteres, com letras e números." : undefined}
        >
          <input
            className={inputClass}
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete={isRegister ? "new-password" : "current-password"}
            required
          />
        </Field>

        <Button type="submit" full disabled={busy}>
          {busy ? "Aguarde…" : isRegister ? "Criar conta" : "Entrar"}
        </Button>

        <button
          type="button"
          onClick={() => {
            setMode(isRegister ? "login" : "register");
            setError(null);
          }}
          className="text-sm text-rose-700 underline underline-offset-4 dark:text-rose-400"
        >
          {isRegister
            ? "Já tenho conta — entrar"
            : "Ainda não tenho conta — criar agora"}
        </button>
      </form>
    </main>
  );
}

import { useMemo, useState } from "react";

import {
  MAQUINAS,
  MATERIAIS,
  PASSO_A_PASSO,
  PREPARO_ARQUIVO,
  SEGURANCA,
  type Material,
  type Passo,
  type StatusMaterial,
} from "../content/guia.ts";
import { Banner, Card, Empty, inputClass } from "../ui.tsx";

/**
 * Guia do laboratório: materiais, preparo de arquivo, dia de uso e ficha da
 * máquina. O conteúdo mora em `src/content/guia.ts`; esta tela o organiza.
 *
 * A busca cobre nome, aplicações e observações porque o aluno costuma chegar
 * com um material na mão e uma pergunta só: dá para cortar isto?
 */

type Secao = "materiais" | "arquivo" | "uso" | "maquina";

/**
 * A cor do material fica no retângulo: faixa à esquerda e fundo suave. O título
 * não leva etiqueta, porque o agrupamento já informa o estado e repetir isso em
 * cada linha só acrescenta ruído.
 */
const RETANGULO: Record<StatusMaterial, string> = {
  liberado:
    "border-l-emerald-600 bg-emerald-50/60 dark:bg-emerald-950/30 dark:border-l-emerald-700",
  cuidado:
    "border-l-amber-500 bg-amber-50/60 dark:bg-amber-950/30 dark:border-l-amber-700",
  proibido:
    "border-l-red-700 bg-red-50/60 dark:bg-red-950/30 dark:border-l-red-800",
};

export function GuiaView() {
  const [secao, setSecao] = useState<Secao>("materiais");

  const secoes: { id: Secao; label: string }[] = [
    { id: "materiais", label: "Materiais" },
    { id: "arquivo", label: "Arquivo" },
    { id: "uso", label: "No dia" },
    { id: "maquina", label: "Máquina" },
  ];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex overflow-x-auto border-b border-slate-200 dark:border-slate-800">
        {secoes.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setSecao(item.id)}
            className={[
              "min-h-10 shrink-0 border-b-2 px-4 text-sm font-medium transition-colors",
              secao === item.id
                ? "border-rose-700 text-slate-900 dark:text-slate-100"
                : "border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200",
            ].join(" ")}
          >
            {item.label}
          </button>
        ))}
      </div>

      {secao === "materiais" && <SecaoMateriais />}
      {secao === "arquivo" && (
        <ListaDePassos
          titulo="Preparando o arquivo"
          introducao="Sete pontos que evitam retrabalho no dia do corte."
          passos={PREPARO_ARQUIVO}
          numerada
        />
      )}
      {secao === "uso" && (
        <>
          <ListaDePassos titulo="Do agendamento ao check-out" passos={PASSO_A_PASSO} />
          <ListaDePassos titulo="Segurança" passos={SEGURANCA} destaque />
        </>
      )}
      {secao === "maquina" && <SecaoMaquinas />}
    </div>
  );
}

function SecaoMateriais() {
  const [busca, setBusca] = useState("");

  const encontrados = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    if (!termo) return MATERIAIS;
    return MATERIAIS.filter((material) =>
      [material.nome, material.aplicacoes, material.observacoes]
        .join(" ")
        .toLowerCase()
        .includes(termo),
    );
  }, [busca]);

  const porStatus = (status: StatusMaterial) =>
    encontrados.filter((material) => material.status === status);

  return (
    <div className="flex flex-col gap-3">
      <Banner kind="info">
        Se o material não estiver nesta lista, fale com a equipe antes de
        agendar. Material sem identificação não entra na máquina.
      </Banner>

      <input
        className={inputClass}
        value={busca}
        onChange={(event) => setBusca(event.target.value)}
        placeholder="Buscar material (acrílico, PVC, papelão)"
        aria-label="Buscar material"
      />

      {encontrados.length === 0 ? (
        <Card>
          <Empty>
            Nenhum material encontrado com esse termo. Se não estiver na lista,
            confirme com a equipe antes de trazer.
          </Empty>
        </Card>
      ) : (
        <>
          <GrupoMateriais titulo="Pode cortar" materiais={porStatus("liberado")} />
          <GrupoMateriais titulo="Confirme" materiais={porStatus("cuidado")} />
          <GrupoMateriais
            titulo="Não entra na máquina"
            materiais={porStatus("proibido")}
            aviso="Liberam gases tóxicos, pegam fogo ou danificam a máquina de forma permanente."
          />
        </>
      )}
    </div>
  );
}

function GrupoMateriais({
  titulo,
  materiais,
  aviso,
}: {
  titulo: string;
  materiais: Material[];
  aviso?: string;
}) {
  if (materiais.length === 0) return null;

  return (
    <Card
      title={titulo}
      action={
        <span className="text-xs tabular-nums text-slate-400 dark:text-slate-500">
          {materiais.length}
        </span>
      }
    >
      {aviso && (
        <p className="mb-3 text-sm text-slate-700 dark:text-slate-300">{aviso}</p>
      )}
      <ul className="flex flex-col gap-2">
        {materiais.map((material) => (
          <li
            key={material.nome}
            className={`rounded-sm border-l-2 p-3 ${RETANGULO[material.status]}`}
          >
            <h3 className="font-medium text-slate-900 dark:text-slate-100">
              {material.nome}
            </h3>

            {material.espessuras && (
              <p className="mt-0.5 text-xs tabular-nums text-slate-500 dark:text-slate-400">
                {material.espessuras}
              </p>
            )}
            {material.aplicacoes && (
              <p className="mt-1.5 text-sm text-slate-700 dark:text-slate-300">
                <span className="text-slate-500 dark:text-slate-400">Exemplo:</span>{" "}
                {material.aplicacoes}
              </p>
            )}
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              {material.observacoes}
            </p>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function ListaDePassos({
  titulo,
  introducao,
  passos,
  destaque = false,
  numerada = false,
}: {
  titulo: string;
  introducao?: string;
  passos: Passo[];
  destaque?: boolean;
  numerada?: boolean;
}) {
  return (
    <Card title={titulo}>
      {introducao && (
        <p className="mb-4 text-sm text-slate-600 dark:text-slate-400">
          {introducao}
        </p>
      )}
      <ol className="flex flex-col">
        {passos.map((passo, index) => (
          <li
            key={passo.titulo}
            className={[
              "flex gap-3 border-t border-slate-100 py-3 first:border-t-0 first:pt-0 last:pb-0",
              "dark:border-slate-800",
            ].join(" ")}
          >
            {numerada && (
              <span className="mt-px w-5 shrink-0 text-sm tabular-nums text-slate-400 dark:text-slate-500">
                {index + 1}
              </span>
            )}
            <div className={destaque ? "border-l-2 border-l-amber-500 pl-3" : ""}>
              <h3 className="font-medium text-slate-900 dark:text-slate-100">
                {passo.titulo}
              </h3>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                {passo.texto}
              </p>
            </div>
          </li>
        ))}
      </ol>
    </Card>
  );
}

function SecaoMaquinas() {
  return (
    <div className="flex flex-col gap-3">
      {MAQUINAS.map((maquina) => (
        <Card key={maquina.nome} title={maquina.nome}>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {maquina.resumo}
          </p>

          <dl className="mt-4 divide-y divide-slate-100 border-y border-slate-100 dark:divide-slate-800 dark:border-slate-800">
            {maquina.especificacoes.map((item) => (
              <div
                key={item.rotulo}
                className="flex items-baseline justify-between gap-4 py-2"
              >
                <dt className="text-sm text-slate-500 dark:text-slate-400">
                  {item.rotulo}
                </dt>
                <dd className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  {item.valor}
                </dd>
              </div>
            ))}
          </dl>

          <p className="mt-4 text-sm text-slate-600 dark:text-slate-400">
            {maquina.softwares}
          </p>
        </Card>
      ))}
    </div>
  );
}

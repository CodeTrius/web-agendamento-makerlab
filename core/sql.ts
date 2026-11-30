/**
 * Contrato SQL mínimo, satisfeito tanto pelo D1 quanto pelo `node:sqlite`. O
 * repositório fala só com esta interface, então a mesma lógica de concorrência
 * exercitada nos testes é a que roda em produção.
 */

export type SqlStatementSpec = {
  sql: string;
  params: readonly unknown[];
};

export type SqlBatchResult = {
  rowsAffected: number;
};

export type SqlDatabase = {
  select<T>(spec: SqlStatementSpec): Promise<T[]>;
  /** Executa os comandos como uma unidade atômica, na ordem informada. */
  batch(specs: readonly SqlStatementSpec[]): Promise<SqlBatchResult[]>;
};

/** Açúcar para a leitura de uma única linha, que é o caso mais comum. */
export async function selectOne<T>(
  database: SqlDatabase,
  spec: SqlStatementSpec,
): Promise<T | null> {
  const rows = await database.select<T>(spec);
  return rows[0] ?? null;
}

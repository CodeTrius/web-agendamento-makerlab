import type {
  SqlBatchResult,
  SqlDatabase,
  SqlStatementSpec,
} from "../core/sql.ts";

/**
 * Os dois motores que o projeto usa: D1 em produção e `node:sqlite` nos testes.
 * O repositório só conhece `SqlDatabase`, então a atomicidade que os testes
 * verificam é a mesma que o D1 entrega.
 */

export function d1Database(database: D1Database): SqlDatabase {
  const prepare = (spec: SqlStatementSpec) =>
    database.prepare(spec.sql).bind(...spec.params);

  return {
    async select<T>(spec: SqlStatementSpec) {
      const result = await prepare(spec).all<T>();
      return (result.results ?? []) as T[];
    },
    async batch(specs: readonly SqlStatementSpec[]) {
      // `batch` do D1 roda os comandos numa transação implícita.
      const results = await database.batch(specs.map(prepare));
      return results.map<SqlBatchResult>((result) => ({
        // `changes` é o `changes()` do SQLite — o número de linhas de fato
        // afetadas. `rows_written` também conta escrita de índice, então
        // serviria para saber "houve escrita?", mas não para contar linhas.
        rowsAffected: result.meta?.changes ?? result.meta?.rows_written ?? 0,
      }));
    },
  };
}

type NodeSqliteStatement = {
  all(...params: unknown[]): unknown[];
  run(...params: unknown[]): { changes: number | bigint };
};

type NodeSqliteLike = {
  prepare(sql: string): NodeSqliteStatement;
  exec(sql: string): void;
};

export function nodeSqliteDatabase(database: NodeSqliteLike): SqlDatabase {
  return {
    async select<T>(spec: SqlStatementSpec) {
      return database.prepare(spec.sql).all(...spec.params) as T[];
    },
    async batch(specs: readonly SqlStatementSpec[]) {
      // Espelha a atomicidade do D1: ou todos os comandos valem, ou nenhum vale.
      // Sem isso o teste não exercitaria a mesma garantia do ambiente real.
      database.exec("BEGIN");
      try {
        const results = specs.map<SqlBatchResult>((spec) => {
          const outcome = database.prepare(spec.sql).run(...spec.params);
          return { rowsAffected: Number(outcome.changes) };
        });
        database.exec("COMMIT");
        return results;
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      }
    },
  };
}

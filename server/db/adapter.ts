import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Pool } from 'pg';
import { env } from '../config/env.ts';

export interface DbUser {
  id: number;
  email: string;
  name: string;
  organization: string;
  role: 'analyst' | 'admin' | 'demo';
  password_hash: string;
  default_forecast_horizon: number;
  default_row_limit: number;
  created_at: string;
  updated_at: string;
}

export interface DbDataset {
  id: number;
  user_id: number;
  name: string;
  original_filename: string;
  table_name: string;
  row_count: number;
  column_count: number;
  file_size_bytes: number;
  quality_score: number;
  missing_cells: number;
  duplicate_rows: number;
  cleaning_applied: string;
  is_demo: number;
  created_at: string;
  updated_at: string;
}

export interface DbDatasetColumn {
  id: number;
  dataset_id: number;
  column_name: string;
  original_name: string;
  data_type: 'number' | 'integer' | 'date' | 'boolean' | 'text';
  semantic_role: string;
  null_count: number;
  unique_count: number;
  sample_values: string;
}

export interface DbConversation {
  id: number;
  user_id: number;
  dataset_id: number | null;
  title: string;
  created_at: string;
  updated_at: string;
}

export interface DbMessage {
  id: number;
  conversation_id: number;
  role: 'user' | 'assistant';
  content: string;
  generated_sql: string | null;
  chart_config: string | null;
  result_preview: string | null;
  facts_summary: string | null;
  execution_time_ms: number | null;
  created_at: string;
}

export interface DbGeneratedQuery {
  id: number;
  user_id: number;
  dataset_id: number;
  question: string;
  generated_sql: string;
  is_valid: number;
  validation_error: string | null;
  execution_time_ms: number;
  row_count: number;
  created_at: string;
}

export interface DbReport {
  id: number;
  user_id: number;
  dataset_id: number;
  title: string;
  summary_json: string;
  created_at: string;
}

export interface DbForecastResult {
  id: number;
  user_id: number;
  dataset_id: number;
  horizon_months: number;
  model_name: string;
  metrics_json: string;
  series_json: string;
  created_at: string;
}

export interface DbAnomalyResult {
  id: number;
  user_id: number;
  dataset_id: number;
  method: string;
  anomaly_count: number;
  results_json: string;
  created_at: string;
}

type EngineKind = 'postgres' | 'sqlite';

class UnifiedDb {
  private engine: EngineKind = 'sqlite';
  private sqlite: DatabaseSync | null = null;
  private pgPool: Pool | null = null;
  private initialized = false;
  private databaseNotice: string | null = null;

  async init(): Promise<void> {
    if (this.initialized) return;

    if (env.databaseUrl && !env.databaseUrl.includes('MY_')) {
      try {
        this.pgPool = new Pool({
          connectionString: env.databaseUrl,
          ssl: env.databaseUrl.includes('localhost') || env.databaseUrl.includes('127.0.0.1')
            ? false
            : { rejectUnauthorized: false },
          max: 10,
          connectionTimeoutMillis: 10000,
        });
        await this.pgPool.query('SELECT 1');
        this.engine = 'postgres';
        this.databaseNotice = null;
        await this.initPostgresSchema();
        this.initialized = true;
        return;
      } catch (err) {
        const reason = err instanceof Error ? err.message : 'connection failed';
        this.databaseNotice = `PostgreSQL fallback active (${reason}); using embedded SQLite engine.`;
        console.log(`Database info: ${this.databaseNotice}`);
        if (this.pgPool) {
          await this.pgPool.end().catch(() => {});
          this.pgPool = null;
        }
      }
    }

    const dataDir = path.resolve(process.cwd(), 'data');
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    const dbPath = path.join(dataDir, 'bi_assistant.db');
    this.sqlite = new DatabaseSync(dbPath);
    this.sqlite.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
    this.engine = 'sqlite';
    this.initSqliteSchema();
    this.initialized = true;
  }

  getEngine(): EngineKind {
    return this.engine;
  }

  getDatabaseNotice(): string | null {
    return this.databaseNotice;
  }

  private initSqliteSchema(): void {
    if (!this.sqlite) return;
    this.sqlite.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        email TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        organization TEXT NOT NULL DEFAULT 'Enterprise Workspace',
        role TEXT NOT NULL DEFAULT 'analyst',
        password_hash TEXT NOT NULL,
        default_forecast_horizon INTEGER NOT NULL DEFAULT 6,
        default_row_limit INTEGER NOT NULL DEFAULT 250,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS datasets (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        original_filename TEXT NOT NULL,
        table_name TEXT NOT NULL UNIQUE,
        row_count INTEGER NOT NULL DEFAULT 0,
        column_count INTEGER NOT NULL DEFAULT 0,
        file_size_bytes INTEGER NOT NULL DEFAULT 0,
        quality_score REAL NOT NULL DEFAULT 100,
        missing_cells INTEGER NOT NULL DEFAULT 0,
        duplicate_rows INTEGER NOT NULL DEFAULT 0,
        cleaning_applied TEXT NOT NULL DEFAULT 'none',
        is_demo INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_datasets_user_id ON datasets(user_id);

      CREATE TABLE IF NOT EXISTS dataset_columns (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        dataset_id INTEGER NOT NULL REFERENCES datasets(id) ON DELETE CASCADE,
        column_name TEXT NOT NULL,
        original_name TEXT NOT NULL,
        data_type TEXT NOT NULL,
        semantic_role TEXT NOT NULL DEFAULT 'dimension',
        null_count INTEGER NOT NULL DEFAULT 0,
        unique_count INTEGER NOT NULL DEFAULT 0,
        sample_values TEXT NOT NULL DEFAULT '[]'
      );
      CREATE INDEX IF NOT EXISTS idx_dataset_columns_dataset_id ON dataset_columns(dataset_id);

      CREATE TABLE IF NOT EXISTS conversations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        dataset_id INTEGER REFERENCES datasets(id) ON DELETE SET NULL,
        title TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_conversations_user_id ON conversations(user_id);

      CREATE TABLE IF NOT EXISTS messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        generated_sql TEXT,
        chart_config TEXT,
        result_preview TEXT,
        facts_summary TEXT,
        execution_time_ms INTEGER,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_messages_conversation_id ON messages(conversation_id);

      CREATE TABLE IF NOT EXISTS generated_queries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        dataset_id INTEGER NOT NULL REFERENCES datasets(id) ON DELETE CASCADE,
        question TEXT NOT NULL,
        generated_sql TEXT NOT NULL,
        is_valid INTEGER NOT NULL DEFAULT 1,
        validation_error TEXT,
        execution_time_ms INTEGER NOT NULL DEFAULT 0,
        row_count INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_generated_queries_user_id ON generated_queries(user_id);

      CREATE TABLE IF NOT EXISTS analytics_reports (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        dataset_id INTEGER NOT NULL REFERENCES datasets(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        summary_json TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_reports_user_id ON analytics_reports(user_id);

      CREATE TABLE IF NOT EXISTS forecast_results (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        dataset_id INTEGER NOT NULL REFERENCES datasets(id) ON DELETE CASCADE,
        horizon_months INTEGER NOT NULL,
        model_name TEXT NOT NULL,
        metrics_json TEXT NOT NULL,
        series_json TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS anomaly_results (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        dataset_id INTEGER NOT NULL REFERENCES datasets(id) ON DELETE CASCADE,
        method TEXT NOT NULL,
        anomaly_count INTEGER NOT NULL,
        results_json TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `);
  }

  private async initPostgresSchema(): Promise<void> {
    if (!this.pgPool) return;
    await this.pgPool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        organization TEXT NOT NULL DEFAULT 'Enterprise Workspace',
        role TEXT NOT NULL DEFAULT 'analyst',
        password_hash TEXT NOT NULL,
        default_forecast_horizon INTEGER NOT NULL DEFAULT 6,
        default_row_limit INTEGER NOT NULL DEFAULT 250,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS datasets (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        original_filename TEXT NOT NULL,
        table_name TEXT NOT NULL UNIQUE,
        row_count INTEGER NOT NULL DEFAULT 0,
        column_count INTEGER NOT NULL DEFAULT 0,
        file_size_bytes INTEGER NOT NULL DEFAULT 0,
        quality_score DOUBLE PRECISION NOT NULL DEFAULT 100,
        missing_cells INTEGER NOT NULL DEFAULT 0,
        duplicate_rows INTEGER NOT NULL DEFAULT 0,
        cleaning_applied TEXT NOT NULL DEFAULT 'none',
        is_demo INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_datasets_user_id ON datasets(user_id);

      CREATE TABLE IF NOT EXISTS dataset_columns (
        id SERIAL PRIMARY KEY,
        dataset_id INTEGER NOT NULL REFERENCES datasets(id) ON DELETE CASCADE,
        column_name TEXT NOT NULL,
        original_name TEXT NOT NULL,
        data_type TEXT NOT NULL,
        semantic_role TEXT NOT NULL DEFAULT 'dimension',
        null_count INTEGER NOT NULL DEFAULT 0,
        unique_count INTEGER NOT NULL DEFAULT 0,
        sample_values TEXT NOT NULL DEFAULT '[]'
      );
      CREATE INDEX IF NOT EXISTS idx_dataset_columns_dataset_id ON dataset_columns(dataset_id);

      CREATE TABLE IF NOT EXISTS conversations (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        dataset_id INTEGER REFERENCES datasets(id) ON DELETE SET NULL,
        title TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_conversations_user_id ON conversations(user_id);

      CREATE TABLE IF NOT EXISTS messages (
        id SERIAL PRIMARY KEY,
        conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        generated_sql TEXT,
        chart_config TEXT,
        result_preview TEXT,
        facts_summary TEXT,
        execution_time_ms INTEGER,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_messages_conversation_id ON messages(conversation_id);

      CREATE TABLE IF NOT EXISTS generated_queries (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        dataset_id INTEGER NOT NULL REFERENCES datasets(id) ON DELETE CASCADE,
        question TEXT NOT NULL,
        generated_sql TEXT NOT NULL,
        is_valid INTEGER NOT NULL DEFAULT 1,
        validation_error TEXT,
        execution_time_ms INTEGER NOT NULL DEFAULT 0,
        row_count INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS analytics_reports (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        dataset_id INTEGER NOT NULL REFERENCES datasets(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        summary_json TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS forecast_results (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        dataset_id INTEGER NOT NULL REFERENCES datasets(id) ON DELETE CASCADE,
        horizon_months INTEGER NOT NULL,
        model_name TEXT NOT NULL,
        metrics_json TEXT NOT NULL,
        series_json TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS anomaly_results (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        dataset_id INTEGER NOT NULL REFERENCES datasets(id) ON DELETE CASCADE,
        method TEXT NOT NULL,
        anomaly_count INTEGER NOT NULL,
        results_json TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
  }

  private convertPlaceholders(sql: string): string {
    if (this.engine === 'sqlite') return sql;
    let index = 0;
    return sql.replace(/\?/g, () => `$${++index}`);
  }

  async queryAll<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
    await this.init();
    if (this.engine === 'postgres' && this.pgPool) {
      const res = await this.pgPool.query(this.convertPlaceholders(sql), params);
      return res.rows as T[];
    }
    const stmt = this.sqlite!.prepare(sql);
    return stmt.all(...(params as (string | number | null | Uint8Array)[])) as T[];
  }

  async queryOne<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T | null> {
    const rows = await this.queryAll<T>(sql, params);
    return rows[0] ?? null;
  }

  async execute(sql: string, params: unknown[] = []): Promise<{ lastInsertId: number; changes: number }> {
    await this.init();
    if (this.engine === 'postgres' && this.pgPool) {
      const pgSql = this.convertPlaceholders(sql);
      const isInsert = /^\s*INSERT\s+/i.test(pgSql) && !/\bRETURNING\b/i.test(pgSql);
      const finalSql = isInsert ? `${pgSql} RETURNING id` : pgSql;
      const res = await this.pgPool.query(finalSql, params);
      const lastInsertId = isInsert && res.rows[0]?.id ? Number(res.rows[0].id) : 0;
      return { lastInsertId, changes: res.rowCount ?? 0 };
    }
    const stmt = this.sqlite!.prepare(sql);
    const info = stmt.run(...(params as (string | number | null | Uint8Array)[]));
    return {
      lastInsertId: Number(info.lastInsertRowid || 0),
      changes: Number(info.changes || 0),
    };
  }

  async execRaw(sql: string): Promise<void> {
    await this.init();
    if (this.engine === 'postgres' && this.pgPool) {
      await this.pgPool.query(sql);
      return;
    }
    this.sqlite!.exec(sql);
  }

  async createAndPopulateDatasetTable(
    tableName: string,
    columns: Array<{ columnName: string; dataType: 'number' | 'integer' | 'date' | 'boolean' | 'text' }>,
    rows: Array<Record<string, unknown>>
  ): Promise<void> {
    await this.init();
    const colDefs = columns.map((c) => {
      let sqlType = 'TEXT';
      if (c.dataType === 'integer') sqlType = this.engine === 'postgres' ? 'BIGINT' : 'INTEGER';
      else if (c.dataType === 'number') sqlType = this.engine === 'postgres' ? 'DOUBLE PRECISION' : 'REAL';
      else if (c.dataType === 'boolean') sqlType = this.engine === 'postgres' ? 'INTEGER' : 'INTEGER';
      return `"${c.columnName}" ${sqlType}`;
    });

    const idDef = this.engine === 'postgres' ? '_row_id SERIAL PRIMARY KEY' : '_row_id INTEGER PRIMARY KEY AUTOINCREMENT';
    const ddl = `CREATE TABLE IF NOT EXISTS "${tableName}" (${idDef}, ${colDefs.join(', ')});`;
    await this.execRaw(ddl);

    if (rows.length === 0) return;

    const colNames = columns.map((c) => `"${c.columnName}"`).join(', ');
    const placeholders = columns.map(() => '?').join(', ');
    const insertSql = `INSERT INTO "${tableName}" (${colNames}) VALUES (${placeholders})`;

    if (this.engine === 'sqlite' && this.sqlite) {
      const stmt = this.sqlite.prepare(insertSql);
      this.sqlite.exec('BEGIN');
      try {
        for (const row of rows) {
          const vals = columns.map((c) => {
            const v = row[c.columnName];
            if (v === undefined || v === null || v === '') return null;
            if (c.dataType === 'boolean') return v ? 1 : 0;
            return v as string | number;
          });
          stmt.run(...vals);
        }
        this.sqlite.exec('COMMIT');
      } catch (err) {
        this.sqlite.exec('ROLLBACK');
        throw err;
      }
      return;
    }

    if (this.engine === 'postgres' && this.pgPool) {
      const client = await this.pgPool.connect();
      try {
        await client.query('BEGIN');
        const pgInsert = this.convertPlaceholders(insertSql);
        for (const row of rows) {
          const vals = columns.map((c) => {
            const v = row[c.columnName];
            if (v === undefined || v === null || v === '') return null;
            if (c.dataType === 'boolean') return v ? 1 : 0;
            return v;
          });
          await client.query(pgInsert, vals);
        }
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    }
  }

  async dropDatasetTable(tableName: string): Promise<void> {
    if (!/^ds_u\d+_[a-z0-9_]+$/i.test(tableName)) {
      throw new Error('Invalid dataset table identifier');
    }
    await this.execRaw(`DROP TABLE IF EXISTS "${tableName}";`);
  }

  async executeReadOnlyUserQuery(
    sql: string,
    timeoutMs = env.sqlTimeoutMs
  ): Promise<{ rows: Record<string, unknown>[]; columns: string[]; executionTimeMs: number }> {
    await this.init();
    const start = Date.now();

    if (this.engine === 'postgres' && this.pgPool) {
      const client = await this.pgPool.connect();
      try {
        await client.query('BEGIN READ ONLY');
        await client.query(`SET LOCAL statement_timeout = ${Math.max(500, Math.min(timeoutMs, 15000))}`);
        const result = await client.query(sql);
        await client.query('COMMIT');
        const rows = result.rows as Record<string, unknown>[];
        const columns = result.fields.map((f) => f.name);
        return { rows, columns, executionTimeMs: Date.now() - start };
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    }

    // SQLite read-only safety: run inside query_only pragma and restore afterward
    const sqlite = this.sqlite!;
    sqlite.exec('PRAGMA query_only = ON;');
    try {
      const stmt = sqlite.prepare(sql);
      const rows = stmt.all() as Record<string, unknown>[];
      const columns = rows.length > 0 ? Object.keys(rows[0]) : [];
      return { rows, columns, executionTimeMs: Date.now() - start };
    } finally {
      sqlite.exec('PRAGMA query_only = OFF;');
    }
  }
}

export const db = new UnifiedDb();

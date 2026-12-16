export interface SqlValidationResult {
  valid: boolean;
  sanitizedSql: string;
  error?: string;
}

const FORBIDDEN_KEYWORDS = [
  'INSERT',
  'UPDATE',
  'DELETE',
  'DROP',
  'ALTER',
  'TRUNCATE',
  'CREATE',
  'REPLACE',
  'ATTACH',
  'DETACH',
  'PRAGMA',
  'VACUUM',
  'REINDEX',
  'GRANT',
  'REVOKE',
  'EXEC',
  'EXECUTE',
  'CALL',
  'COPY',
  'LOAD',
  'MERGE',
  'UPSERT',
  'SET',
  'BEGIN',
  'COMMIT',
  'ROLLBACK',
  'SAVEPOINT',
  'INTO\\s+OUTFILE',
  'INTO\\s+DUMPFILE',
  'PG_SLEEP',
  'PG_READ_FILE',
  'PG_WRITE_FILE',
  'DBLINK',
  'LO_IMPORT',
  'LO_EXPORT',
];

const SYSTEM_TABLE_PATTERN =
  /\b(sqlite_master|sqlite_schema|sqlite_temp_master|pg_catalog|pg_stat|information_schema|users|datasets|dataset_columns|conversations|messages|generated_queries|analytics_reports|forecast_results|anomaly_results)\b/i;

export function stripSqlComments(sql: string): string {
  // Remove block comments and single-line comments outside quotes
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--[^\r\n]*/g, ' ')
    .trim();
}

export function validateReadOnlySql(
  rawSql: string,
  allowedTableName: string,
  maxRows = 500
): SqlValidationResult {
  if (!rawSql || typeof rawSql !== 'string') {
    return { valid: false, sanitizedSql: '', error: 'SQL query is empty.' };
  }

  let cleaned = stripSqlComments(rawSql);
  // Strip optional trailing semicolon
  cleaned = cleaned.replace(/;\s*$/, '').trim();

  if (!cleaned) {
    return { valid: false, sanitizedSql: '', error: 'SQL query is empty after sanitization.' };
  }

  // Reject stacked statements (any remaining semicolons outside string literals)
  const withoutStrings = cleaned.replace(/'(?:''|[^'])*'/g, "''");
  if (withoutStrings.includes(';')) {
    return {
      valid: false,
      sanitizedSql: '',
      error: 'Multiple SQL statements are not permitted.',
    };
  }

  // Must start with SELECT or WITH
  if (!/^(SELECT|WITH)\b/i.test(withoutStrings)) {
    return {
      valid: false,
      sanitizedSql: '',
      error: 'Only read-only SELECT or WITH queries are allowed.',
    };
  }

  // Block forbidden DDL/DML/admin keywords
  for (const kw of FORBIDDEN_KEYWORDS) {
    const regex = new RegExp(`\\b${kw}\\b`, 'i');
    if (regex.test(withoutStrings)) {
      return {
        valid: false,
        sanitizedSql: '',
        error: `Forbidden SQL operation detected: ${kw.replace('\\s+', ' ')}`,
      };
    }
  }

  // Block system metadata tables & application auth tables
  if (SYSTEM_TABLE_PATTERN.test(withoutStrings)) {
    return {
      valid: false,
      sanitizedSql: '',
      error: 'Access to system or internal metadata tables is restricted.',
    };
  }

  // Collect CTE names declared in WITH clause so they are allowed in FROM/JOIN
  const cteNames = new Set<string>();
  const cteMatches = withoutStrings.matchAll(/\b([a-zA-Z_][a-zA-Z0-9_]*)\s+AS\s*\(/gi);
  for (const match of cteMatches) {
    if (match[1]) cteNames.add(match[1].toLowerCase());
  }

  // Verify every FROM / JOIN target is either the authorized dataset table or a declared CTE
  const tableRefRegex = /\b(?:FROM|JOIN)\s+([a-zA-Z0-9_."`]+)/gi;
  let foundAllowedTable = false;
  let refMatch: RegExpExecArray | null;
  while ((refMatch = tableRefRegex.exec(withoutStrings)) !== null) {
    const rawTarget = refMatch[1].replace(/["`]/g, '').trim();
    // Skip subquery opening parenthesis if regex accidentally didn't match "("
    if (!rawTarget || rawTarget.startsWith('(')) continue;
    const normalized = rawTarget.toLowerCase();
    if (normalized === allowedTableName.toLowerCase()) {
      foundAllowedTable = true;
      continue;
    }
    if (cteNames.has(normalized)) {
      continue;
    }
    return {
      valid: false,
      sanitizedSql: '',
      error: `Unauthorized table reference "${rawTarget}". Queries may only access your active dataset table "${allowedTableName}".`,
    };
  }

  if (!foundAllowedTable) {
    return {
      valid: false,
      sanitizedSql: '',
      error: `Query must reference your active dataset table "${allowedTableName}".`,
    };
  }

  // Enforce LIMIT if missing or cap excessive LIMIT
  const limitMatch = withoutStrings.match(/\bLIMIT\s+(\d+)\b/i);
  const safeMax = Math.max(1, Math.min(maxRows, 1000));
  let finalSql = cleaned;
  if (!limitMatch) {
    finalSql = `${cleaned} LIMIT ${safeMax}`;
  } else {
    const requestedLimit = Number(limitMatch[1]);
    if (requestedLimit > safeMax) {
      finalSql = cleaned.replace(/\bLIMIT\s+\d+\b/i, `LIMIT ${safeMax}`);
    }
  }

  return {
    valid: true,
    sanitizedSql: finalSql,
  };
}

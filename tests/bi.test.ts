import { describe, expect, it } from 'vitest';
import { hashPassword, signJwt, verifyJwt, verifyPassword } from '../server/security/auth.ts';
import { validateReadOnlySql } from '../server/ai/sqlValidator.ts';
import { analyzeAndCleanRows } from '../server/services/datasetProcessor.ts';
import { generateSampleSuperstoreRows } from '../server/services/sampleData.ts';

describe('Security & Auth', () => {
  it('hashes and verifies passwords using scrypt', () => {
    const hash = hashPassword('EnterprisePass!2026');
    expect(hash).toContain(':');
    expect(verifyPassword('EnterprisePass!2026', hash)).toBe(true);
    expect(verifyPassword('WrongPassword', hash)).toBe(false);
  });

  it('signs and verifies JWT payloads', () => {
    const token = signJwt({ sub: 42, email: 'analyst@corp.com', name: 'Analyst', role: 'analyst' });
    const decoded = verifyJwt(token);
    expect(decoded?.sub).toBe(42);
    expect(decoded?.email).toBe('analyst@corp.com');
    expect(verifyJwt(`${token}tampered`)).toBeNull();
  });
});

describe('Read-Only SQL Validator', () => {
  const table = 'ds_u7_demo123';

  it('permits safe SELECT queries on the authorized dataset table and appends LIMIT', () => {
    const res = validateReadOnlySql(`SELECT region, SUM(sales) AS total FROM "${table}" GROUP BY region`, table, 250);
    expect(res.valid).toBe(true);
    expect(res.sanitizedSql).toContain('LIMIT 250');
  });

  it('permits CTE WITH queries referencing the authorized dataset table', () => {
    const res = validateReadOnlySql(
      `WITH regional AS (SELECT region, SUM(sales) AS s FROM "${table}" GROUP BY region) SELECT * FROM regional`,
      table
    );
    expect(res.valid).toBe(true);
  });

  it('blocks destructive DDL/DML statements and stacked queries', () => {
    expect(validateReadOnlySql(`DROP TABLE "${table}"`, table).valid).toBe(false);
    expect(validateReadOnlySql(`DELETE FROM "${table}"`, table).valid).toBe(false);
    expect(validateReadOnlySql(`INSERT INTO "${table}" VALUES (1)`, table).valid).toBe(false);
    expect(validateReadOnlySql(`SELECT * FROM "${table}"; DROP TABLE users;`, table).valid).toBe(false);
  });

  it('blocks unauthorized tables and system metadata tables', () => {
    expect(validateReadOnlySql('SELECT * FROM users', table).valid).toBe(false);
    expect(validateReadOnlySql('SELECT * FROM sqlite_master', table).valid).toBe(false);
    expect(validateReadOnlySql('SELECT * FROM ds_u99_other', table).valid).toBe(false);
  });
});

describe('Dataset Profiling & Sample Data', () => {
  it('profiles types, missing values, and removes duplicates when enabled', () => {
    const rows = [
      { Order_Date: '2026-01-10', Product: ' Laptop ', Sales: '1,200.50', Qty: 2 },
      { Order_Date: '2026-01-10', Product: 'Laptop', Sales: 1200.5, Qty: 2 },
      { Order_Date: '2026-02-14', Product: 'Desk', Sales: null, Qty: 1 },
    ];
    const { report, cleanedRows } = analyzeAndCleanRows(rows, {
      trimWhitespace: true,
      removeDuplicates: true,
    });
    expect(report.rowCount).toBe(2);
    expect(report.missingCells).toBe(1);
    expect(report.columns.find((c) => c.columnName === 'order_date')?.dataType).toBe('date');
    expect(report.columns.find((c) => c.columnName === 'sales')?.dataType).toBe('number');
    expect(cleanedRows[0].product).toBe('Laptop');
  });

  it('generates deterministic Superstore dataset with realistic records', () => {
    const rows = generateSampleSuperstoreRows();
    expect(rows.length).toBeGreaterThan(250);
    expect(rows.some((r) => r.order_id === 'ORD-2026-9901')).toBe(true);
    expect(rows.some((r) => r.profit < 0)).toBe(true);
  });
});

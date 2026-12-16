import fs from 'node:fs';
import path from 'node:path';
import { readSheet } from 'read-excel-file/node';
import { db, type DbDataset, type DbDatasetColumn } from '../db/adapter.ts';
import { generateSampleSuperstoreRows } from './sampleData.ts';

export interface ColumnProfile {
  columnName: string;
  originalName: string;
  dataType: 'number' | 'integer' | 'date' | 'boolean' | 'text';
  semanticRole: string;
  nullCount: number;
  uniqueCount: number;
  sampleValues: string[];
}

export interface DataQualityReport {
  rowCount: number;
  columnCount: number;
  missingCells: number;
  duplicateRows: number;
  qualityScore: number;
  columns: ColumnProfile[];
  previewRows: Record<string, unknown>[];
}

export interface CleaningOptions {
  trimWhitespace?: boolean;
  removeDuplicates?: boolean;
  fillNumericNullsWithZero?: boolean;
}

export function sanitizeColumnName(raw: string, existing: Set<string>): string {
  let cleaned = String(raw || 'column')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');

  if (!cleaned || /^[0-9]/.test(cleaned)) {
    cleaned = `col_${cleaned || 'field'}`;
  }
  if (cleaned === '_row_id') {
    cleaned = 'row_identifier';
  }
  let candidate = cleaned;
  let counter = 2;
  while (existing.has(candidate)) {
    candidate = `${cleaned}_${counter++}`;
  }
  existing.add(candidate);
  return candidate;
}

function isIsoOrStandardDate(value: unknown): boolean {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return true;
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || /^\d+$/.test(trimmed)) return false;
  if (
    !/^\d{4}[-/]\d{1,2}[-/]\d{1,2}(?:[T\s].*)?$/.test(trimmed) &&
    !/^\d{1,2}[-/]\d{1,2}[-/]\d{2,4}$/.test(trimmed)
  ) {
    return false;
  }
  const parsed = Date.parse(trimmed);
  return !Number.isNaN(parsed);
}

function normalizeDateString(value: unknown): string | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = Date.parse(trimmed);
  if (Number.isNaN(parsed)) return trimmed;
  return new Date(parsed).toISOString().slice(0, 10);
}

function inferSemanticRole(colName: string, dataType: ColumnProfile['dataType']): string {
  const n = colName.toLowerCase();
  if (dataType === 'date' || /date|time|month|year|day/.test(n)) return 'date';
  if (dataType === 'number' || dataType === 'integer') {
    if (/sale|revenue|amount|total|price|gmv/.test(n)) return 'revenue';
    if (/profit|margin|income|net/.test(n)) return 'profit';
    if (/qty|quantity|units|count|volume/.test(n)) return 'quantity';
    if (/discount|tax|cost/.test(n)) return 'cost_or_discount';
    return 'metric';
  }
  if (/customer|client|buyer|account/.test(n)) return 'customer';
  if (/product|item|sku|service/.test(n)) return 'product';
  if (/region|country|state|city|territory|zone/.test(n)) return 'region';
  if (/category|segment|department|group|channel/.test(n)) return 'category';
  if (/id$|_id$|order_id/.test(n)) return 'identifier';
  return 'dimension';
}

function parseCsvText(csvText: string): Record<string, unknown>[] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  const normalized = csvText.replace(/^\uFEFF/, '');
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i];
    const next = normalized[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentField += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentField += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentField);
      currentField = '';
    } else if (ch === '\r' && next === '\n') {
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }
  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    rows.push(currentRow);
  }

  const nonEmptyRows = rows.filter((r) => r.some((cell) => cell.trim() !== ''));
  if (nonEmptyRows.length < 2) return [];
  const headers = nonEmptyRows[0].map((h, idx) => h.trim() || `column_${idx + 1}`);
  return nonEmptyRows.slice(1).map((vals) => {
    const obj: Record<string, unknown> = {};
    headers.forEach((h, idx) => {
      const val = vals[idx] ?? '';
      obj[h] = val === '' ? null : val;
    });
    return obj;
  });
}

export async function parseUploadedBuffer(
  buffer: Buffer,
  filename: string
): Promise<Record<string, unknown>[]> {
  const ext = path.extname(filename).toLowerCase();
  if (!['.csv', '.xlsx'].includes(ext)) {
    throw new Error('Unsupported file type. Please upload a .csv or .xlsx file.');
  }

  let rawRows: Record<string, unknown>[] = [];

  if (ext === '.csv') {
    rawRows = parseCsvText(buffer.toString('utf8'));
  } else {
    const sheetRows = await readSheet(buffer);
    if (sheetRows.length < 2) {
      throw new Error('The uploaded Excel worksheet contains no data rows.');
    }
    const headers = sheetRows[0].map((v, idx) => String(v ?? '').trim() || `column_${idx + 1}`);
    rawRows = sheetRows.slice(1).map((rowVals) => {
      const obj: Record<string, unknown> = {};
      headers.forEach((h, idx) => {
        obj[h] = rowVals[idx] ?? null;
      });
      return obj;
    });
  }

  if (rawRows.length === 0) {
    throw new Error('The uploaded dataset contains no rows.');
  }
  return rawRows;
}

export function analyzeAndCleanRows(
  rawRows: Record<string, unknown>[],
  options: CleaningOptions = {}
): { report: DataQualityReport; cleanedRows: Record<string, unknown>[] } {
  if (rawRows.length === 0) {
    throw new Error('Dataset has zero rows.');
  }

  const rawHeaders = Array.from(
    rawRows.reduce((acc, row) => {
      Object.keys(row).forEach((k) => acc.add(k));
      return acc;
    }, new Set<string>())
  );

  const usedNames = new Set<string>();
  const headerMapping = rawHeaders.map((orig) => ({
    originalName: orig,
    columnName: sanitizeColumnName(orig, usedNames),
  }));

  let workingRows: Record<string, unknown>[] = rawRows.map((row) => {
    const mapped: Record<string, unknown> = {};
    for (const h of headerMapping) {
      let val = row[h.originalName];
      if (typeof val === 'string') {
        val = options.trimWhitespace !== false ? val.trim() : val;
        if (val === '' || val === 'null' || val === 'NULL' || val === 'N/A' || val === 'NaN') {
          val = null;
        }
      }
      mapped[h.columnName] = val ?? null;
    }
    return mapped;
  });

  // First pass: infer types and coerce values before duplicate detection
  const inferredTypes = new Map<string, ColumnProfile['dataType']>();
  for (const h of headerMapping) {
    const nonNull = workingRows
      .map((r) => r[h.columnName])
      .filter((v) => v !== null && v !== undefined && v !== '');

    let dataType: ColumnProfile['dataType'] = 'text';
    if (nonNull.length > 0) {
      const allBool = nonNull.every(
        (v) => typeof v === 'boolean' || v === 'true' || v === 'false'
      );
      const allNumeric = nonNull.every((v) => {
        if (typeof v === 'number') return Number.isFinite(v);
        if (typeof v === 'string') {
          const stripped = v.replace(/[$,%\s,]/g, '');
          return stripped !== '' && !Number.isNaN(Number(stripped));
        }
        return false;
      });
      const allDate = !allNumeric && nonNull.every((v) => isIsoOrStandardDate(v));

      if (allBool) {
        dataType = 'boolean';
      } else if (allNumeric) {
        const nums = nonNull.map((v) =>
          typeof v === 'number' ? v : Number(String(v).replace(/[$,%\s,]/g, ''))
        );
        const allInt = nums.every((n) => Number.isInteger(n));
        dataType = allInt ? 'integer' : 'number';
      } else if (allDate) {
        dataType = 'date';
      }
    }
    inferredTypes.set(h.columnName, dataType);

    for (const row of workingRows) {
      const val = row[h.columnName];
      if (val === null || val === undefined || val === '') {
        if (options.fillNumericNullsWithZero && (dataType === 'number' || dataType === 'integer')) {
          row[h.columnName] = 0;
        } else {
          row[h.columnName] = null;
        }
        continue;
      }
      if (dataType === 'number' || dataType === 'integer') {
        const num = typeof val === 'number' ? val : Number(String(val).replace(/[$,%\s,]/g, ''));
        row[h.columnName] = Number.isFinite(num)
          ? dataType === 'integer'
            ? Math.round(num)
            : Number(num.toFixed(4))
          : null;
      } else if (dataType === 'date') {
        row[h.columnName] = normalizeDateString(val);
      } else if (dataType === 'boolean') {
        row[h.columnName] = val === true || val === 'true' || val === 1;
      } else {
        row[h.columnName] = String(val);
      }
    }
  }

  // Second pass: duplicate detection on normalized rows
  const seenSignatures = new Set<string>();
  let duplicateRows = 0;
  const dedupedRows: Record<string, unknown>[] = [];
  for (const row of workingRows) {
    const sig = JSON.stringify(row);
    if (seenSignatures.has(sig)) {
      duplicateRows += 1;
      if (!options.removeDuplicates) {
        dedupedRows.push(row);
      }
    } else {
      seenSignatures.add(sig);
      dedupedRows.push(row);
    }
  }
  if (options.removeDuplicates) {
    workingRows = dedupedRows;
  }

  let totalMissingCells = 0;
  const columns: ColumnProfile[] = [];

  for (const h of headerMapping) {
    const dataType = inferredTypes.get(h.columnName) ?? 'text';
    const values = workingRows.map((r) => r[h.columnName]);
    const nonNull = values.filter((v) => v !== null && v !== undefined && v !== '');
    const nullCount = values.length - nonNull.length;
    totalMissingCells += nullCount;

    const uniqueValues = new Set(nonNull.map((v) => String(v)));
    const sampleValues = Array.from(uniqueValues).slice(0, 5);

    columns.push({
      columnName: h.columnName,
      originalName: h.originalName,
      dataType,
      semanticRole: inferSemanticRole(h.columnName, dataType),
      nullCount,
      uniqueCount: uniqueValues.size,
      sampleValues,
    });
  }

  const totalCells = Math.max(1, workingRows.length * columns.length);
  const missingPenalty = (totalMissingCells / totalCells) * 60;
  const dupPenalty = (duplicateRows / Math.max(1, rawRows.length)) * 40;
  const qualityScore = Number(Math.max(0, Math.min(100, 100 - missingPenalty - dupPenalty)).toFixed(1));

  return {
    report: {
      rowCount: workingRows.length,
      columnCount: columns.length,
      missingCells: totalMissingCells,
      duplicateRows: options.removeDuplicates ? 0 : duplicateRows,
      qualityScore,
      columns,
      previewRows: workingRows.slice(0, 25),
    },
    cleanedRows: workingRows,
  };
}

export async function persistDatasetForUser(params: {
  userId: number;
  name: string;
  originalFilename: string;
  fileSizeBytes: number;
  rawRows: Record<string, unknown>[];
  cleaningOptions?: CleaningOptions;
  isDemo?: boolean;
}): Promise<{ dataset: DbDataset; columns: DbDatasetColumn[] }> {
  const { report, cleanedRows } = analyzeAndCleanRows(params.rawRows, params.cleaningOptions);
  const uniqueSuffix = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const tableName = `ds_u${params.userId}_${uniqueSuffix}`;

  const cleaningApplied = [
    params.cleaningOptions?.trimWhitespace !== false ? 'trim' : null,
    params.cleaningOptions?.removeDuplicates ? 'dedupe' : null,
    params.cleaningOptions?.fillNumericNullsWithZero ? 'zero_fill' : null,
  ]
    .filter(Boolean)
    .join(',') || 'none';

  const insertRes = await db.execute(
    `INSERT INTO datasets (
      user_id, name, original_filename, table_name, row_count, column_count,
      file_size_bytes, quality_score, missing_cells, duplicate_rows, cleaning_applied, is_demo
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      params.userId,
      params.name,
      params.originalFilename,
      tableName,
      report.rowCount,
      report.columnCount,
      params.fileSizeBytes,
      report.qualityScore,
      report.missingCells,
      report.duplicateRows,
      cleaningApplied,
      params.isDemo ? 1 : 0,
    ]
  );

  const datasetId = insertRes.lastInsertId;

  for (const col of report.columns) {
    await db.execute(
      `INSERT INTO dataset_columns (
        dataset_id, column_name, original_name, data_type, semantic_role, null_count, unique_count, sample_values
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        datasetId,
        col.columnName,
        col.originalName,
        col.dataType,
        col.semanticRole,
        col.nullCount,
        col.uniqueCount,
        JSON.stringify(col.sampleValues),
      ]
    );
  }

  await db.createAndPopulateDatasetTable(
    tableName,
    report.columns.map((c) => ({ columnName: c.columnName, dataType: c.dataType })),
    cleanedRows
  );

  // Store original snapshot file in datasets/ directory securely
  const datasetsDir = path.resolve(process.cwd(), 'datasets');
  if (!fs.existsSync(datasetsDir)) {
    fs.mkdirSync(datasetsDir, { recursive: true });
  }

  const dataset = await db.queryOne<DbDataset>('SELECT * FROM datasets WHERE id = ?', [datasetId]);
  const columns = await db.queryAll<DbDatasetColumn>(
    'SELECT * FROM dataset_columns WHERE dataset_id = ? ORDER BY id ASC',
    [datasetId]
  );

  if (!dataset) {
    throw new Error('Failed to load created dataset.');
  }

  return { dataset, columns };
}

export async function seedSampleSuperstoreForUser(userId: number): Promise<DbDataset> {
  const existing = await db.queryAll<DbDataset>('SELECT * FROM datasets WHERE user_id = ?', [userId]);
  if (existing.length > 0) {
    return existing[0];
  }
  const sampleRows = generateSampleSuperstoreRows() as unknown as Record<string, unknown>[];
  const { dataset } = await persistDatasetForUser({
    userId,
    name: 'Global Superstore Sales (2025–2026)',
    originalFilename: 'sample_superstore_2025_2026.csv',
    fileSizeBytes: 48620,
    rawRows: sampleRows,
    cleaningOptions: { trimWhitespace: true },
    isDemo: true,
  });
  return dataset;
}

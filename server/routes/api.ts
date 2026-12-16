import express from 'express';
import multer from 'multer';
import { env } from '../config/env.ts';
import {
  db,
  type DbConversation,
  type DbDataset,
  type DbDatasetColumn,
  type DbMessage,
  type DbReport,
  type DbUser,
} from '../db/adapter.ts';
import { isSupabaseConfigured } from '../db/supabase.ts';
import {
  hashPassword,
  rateLimit,
  requireAuth,
  signJwt,
  verifyPassword,
  type AuthenticatedRequest,
} from '../security/auth.ts';
import {
  analyzeAndCleanRows,
  parseUploadedBuffer,
  persistDatasetForUser,
  seedSampleSuperstoreForUser,
} from '../services/datasetProcessor.ts';
import {
  comparePeriods,
  computeDashboardAnalytics,
  getUserDatasetOrThrow,
} from '../services/analyticsEngine.ts';
import {
  explainQueryResults,
  generateBusinessInsightsWithAi,
  generateSqlFromQuestion,
  isGeminiConfigured,
} from '../ai/geminiService.ts';
import { validateReadOnlySql } from '../ai/sqlValidator.ts';
import {
  runAnomalyDetection,
  runCustomerSegmentation,
  runRevenueForecast,
} from '../ml/analyticsMl.ts';
import { renderReportPdfBuffer, type ReportSummaryPayload } from '../services/reportGenerator.ts';

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.maxUploadBytes },
});

router.use(rateLimit(180, 60_000));

function sanitizeUser(user: DbUser) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    organization: user.organization,
    role: user.role,
    defaultForecastHorizon: user.default_forecast_horizon,
    defaultRowLimit: user.default_row_limit,
    createdAt: user.created_at,
  };
}

// Health & capabilities (non-sensitive booleans only)
router.get('/health', async (_req, res) => {
  try {
    await db.init();
    res.json({
      status: 'ok',
      databaseEngine: db.getEngine(),
      databaseNotice: db.getDatabaseNotice(),
      supabaseConfigured: isSupabaseConfigured(),
      geminiConfigured: isGeminiConfigured(),
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    console.error('Health check failed:', err);
    res.status(503).json({ status: 'error', error: 'Service initializing' });
  }
});

// ================= AUTHENTICATION =================

router.post('/auth/register', async (req, res) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const name = String(req.body?.name || '').trim();
    const organization = String(req.body?.organization || 'Enterprise Workspace').trim();

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Please provide a valid email address.' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'Password must be at least 8 characters long.' });
      return;
    }
    if (!name || name.length < 2) {
      res.status(400).json({ error: 'Please provide your full name.' });
      return;
    }

    const existing = await db.queryOne<DbUser>('SELECT id FROM users WHERE email = ?', [email]);
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const passwordHash = hashPassword(password);
    const insert = await db.execute(
      `INSERT INTO users (email, name, organization, role, password_hash) VALUES (?, ?, ?, 'analyst', ?)`,
      [email, name.slice(0, 80), organization.slice(0, 100), passwordHash]
    );

    const user = await db.queryOne<DbUser>('SELECT * FROM users WHERE id = ?', [insert.lastInsertId]);
    if (!user) throw new Error('User creation failed.');

    // Provision isolated starter dataset for immediate onboarding
    await seedSampleSuperstoreForUser(user.id);

    const token = signJwt({
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    });

    res.status(201).json({ token, user: sanitizeUser(user) });
  } catch (err) {
    console.error('Register error:', err);
    res.status(500).json({ error: 'Failed to create account.' });
  }
});

router.post('/auth/login', async (req, res) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const user = await db.queryOne<DbUser>('SELECT * FROM users WHERE email = ?', [email]);
    if (!user || !verifyPassword(password, user.password_hash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const token = signJwt({
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    });

    res.json({ token, user: sanitizeUser(user) });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Authentication failed.' });
  }
});

// Dedicated isolated Demo Workspace login (clearly marked as demo role)
router.post('/auth/demo', async (_req, res) => {
  try {
    const demoEmail = 'analyst@cyber-bia.demo';
    let user = await db.queryOne<DbUser>('SELECT * FROM users WHERE email = ?', [demoEmail]);

    if (!user) {
      const hash = hashPassword('DemoWorkspace!2026');
      const ins = await db.execute(
        `INSERT INTO users (email, name, organization, role, password_hash) VALUES (?, ?, ?, 'demo', ?)`,
        [demoEmail, 'Elena Vance', 'CYBER BIA Retail Analytics (Demo)', hash]
      );
      user = await db.queryOne<DbUser>('SELECT * FROM users WHERE id = ?', [ins.lastInsertId]);
      if (user) {
        await seedSampleSuperstoreForUser(user.id);
      }
    }

    if (!user) {
      throw new Error('Could not initialize demo workspace.');
    }

    const token = signJwt({
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    });

    res.json({ token, user: sanitizeUser(user) });
  } catch (err) {
    console.error('Demo login error:', err);
    res.status(500).json({ error: 'Failed to launch demo workspace.' });
  }
});

router.get('/auth/me', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const user = await db.queryOne<DbUser>('SELECT * FROM users WHERE id = ?', [req.user!.sub]);
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    res.json({ user: sanitizeUser(user) });
  } catch (err) {
    console.error('Get profile error:', err);
    res.status(500).json({ error: 'Failed to load profile.' });
  }
});

router.patch('/auth/profile', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const name = String(req.body?.name || '').trim();
    const organization = String(req.body?.organization || '').trim();
    if (!name || name.length < 2) {
      res.status(400).json({ error: 'Name must be at least 2 characters.' });
      return;
    }
    await db.execute(
      `UPDATE users SET name = ?, organization = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [name.slice(0, 80), (organization || 'Enterprise Workspace').slice(0, 100), req.user!.sub]
    );
    const updated = await db.queryOne<DbUser>('SELECT * FROM users WHERE id = ?', [req.user!.sub]);
    res.json({ user: updated ? sanitizeUser(updated) : null });
  } catch (err) {
    console.error('Update profile error:', err);
    res.status(500).json({ error: 'Failed to update profile.' });
  }
});

router.patch('/auth/settings', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const horizon = Math.max(1, Math.min(18, Number(req.body?.defaultForecastHorizon || 6)));
    const rowLimit = Math.max(25, Math.min(1000, Number(req.body?.defaultRowLimit || 250)));
    await db.execute(
      `UPDATE users SET default_forecast_horizon = ?, default_row_limit = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [horizon, rowLimit, req.user!.sub]
    );
    const updated = await db.queryOne<DbUser>('SELECT * FROM users WHERE id = ?', [req.user!.sub]);
    res.json({ user: updated ? sanitizeUser(updated) : null });
  } catch (err) {
    console.error('Update settings error:', err);
    res.status(500).json({ error: 'Failed to update settings.' });
  }
});

// ================= DATASETS =================

router.post('/datasets/preview', requireAuth, upload.single('file'), async (req: AuthenticatedRequest, res) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: 'Please select a CSV or Excel (.xlsx) file.' });
      return;
    }
    const rawRows = await parseUploadedBuffer(req.file.buffer, req.file.originalname);
    const cleaningOptions = {
      trimWhitespace: req.body?.trimWhitespace !== 'false',
      removeDuplicates: req.body?.removeDuplicates === 'true',
      fillNumericNullsWithZero: req.body?.fillNumericNullsWithZero === 'true',
    };
    const { report } = analyzeAndCleanRows(rawRows, cleaningOptions);
    res.json({
      filename: req.file.originalname,
      fileSizeBytes: req.file.size,
      report,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to parse dataset.';
    res.status(400).json({ error: message });
  }
});

router.post('/datasets/upload', requireAuth, upload.single('file'), async (req: AuthenticatedRequest, res) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: 'Please attach a CSV or Excel (.xlsx) file.' });
      return;
    }
    const datasetName =
      String(req.body?.name || '').trim() ||
      req.file.originalname.replace(/\.(csv|xlsx|xls)$/i, '');

    const rawRows = await parseUploadedBuffer(req.file.buffer, req.file.originalname);
    const cleaningOptions = {
      trimWhitespace: req.body?.trimWhitespace !== 'false',
      removeDuplicates: req.body?.removeDuplicates === 'true',
      fillNumericNullsWithZero: req.body?.fillNumericNullsWithZero === 'true',
    };

    const result = await persistDatasetForUser({
      userId: req.user!.sub,
      name: datasetName.slice(0, 120),
      originalFilename: req.file.originalname.slice(0, 160),
      fileSizeBytes: req.file.size,
      rawRows,
      cleaningOptions,
      isDemo: false,
    });

    res.status(201).json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Dataset import failed.';
    res.status(400).json({ error: message });
  }
});

router.post('/datasets/seed-demo', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const existing = await db.queryAll<DbDataset>('SELECT id FROM datasets WHERE user_id = ?', [
      req.user!.sub,
    ]);
    if (existing.length > 0) {
      res.json({ dataset: existing[0], alreadyExists: true });
      return;
    }
    const dataset = await seedSampleSuperstoreForUser(req.user!.sub);
    res.status(201).json({ dataset });
  } catch (err) {
    console.error('Seed demo error:', err);
    res.status(500).json({ error: 'Failed to seed sample dataset.' });
  }
});

router.get('/datasets', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const datasets = await db.queryAll<DbDataset>(
      'SELECT * FROM datasets WHERE user_id = ? ORDER BY updated_at DESC, id DESC',
      [req.user!.sub]
    );
    res.json({ datasets });
  } catch (err) {
    console.error('List datasets error:', err);
    res.status(500).json({ error: 'Failed to list datasets.' });
  }
});

router.get('/datasets/:dataset_id', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const datasetId = Number(req.params.dataset_id);
    const { dataset, columns } = await getUserDatasetOrThrow(req.user!.sub, datasetId);
    res.json({ dataset, columns });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Dataset not found.';
    res.status(404).json({ error: message });
  }
});

router.patch('/datasets/:dataset_id', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const datasetId = Number(req.params.dataset_id);
    const { dataset } = await getUserDatasetOrThrow(req.user!.sub, datasetId);
    const newName = String(req.body?.name || dataset.name).trim().slice(0, 120);
    if (!newName) {
      res.status(400).json({ error: 'Dataset name cannot be empty.' });
      return;
    }
    await db.execute(
      'UPDATE datasets SET name = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ?',
      [newName, dataset.id, req.user!.sub]
    );
    const updated = await getUserDatasetOrThrow(req.user!.sub, dataset.id);
    res.json(updated);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to update dataset.';
    res.status(400).json({ error: message });
  }
});

router.get('/datasets/:dataset_id/preview', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const datasetId = Number(req.params.dataset_id);
    const { dataset, columns } = await getUserDatasetOrThrow(req.user!.sub, datasetId);

    const limit = Math.max(10, Math.min(200, Number(req.query.limit || 50)));
    const offset = Math.max(0, Number(req.query.offset || 0));
    const search = String(req.query.search || '').trim().toLowerCase();
    const sortBy = String(req.query.sortBy || '');
    const sortDir = String(req.query.sortDir || 'asc').toLowerCase() === 'desc' ? 'DESC' : 'ASC';

    const validColNames = new Set(columns.map((c) => c.column_name));
    const orderClause = validColNames.has(sortBy) ? `ORDER BY "${sortBy}" ${sortDir}` : '';

    // Safe read-only query against isolated user dataset table
    const { rows: allRows } = await db.executeReadOnlyUserQuery(
      `SELECT * FROM "${dataset.table_name}" ${orderClause} LIMIT 5000`
    );

    const filtered = search
      ? allRows.filter((row) =>
          Object.values(row).some((val) => String(val ?? '').toLowerCase().includes(search))
        )
      : allRows;

    const pagedRows = filtered.slice(offset, offset + limit);

    res.json({
      dataset,
      columns,
      totalFiltered: filtered.length,
      rows: pagedRows,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to preview dataset.';
    res.status(400).json({ error: message });
  }
});

router.delete('/datasets/:dataset_id', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const datasetId = Number(req.params.dataset_id);
    const { dataset } = await getUserDatasetOrThrow(req.user!.sub, datasetId);
    await db.dropDatasetTable(dataset.table_name);
    await db.execute('DELETE FROM datasets WHERE id = ? AND user_id = ?', [dataset.id, req.user!.sub]);
    res.json({ deleted: true, id: dataset.id });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to delete dataset.';
    res.status(404).json({ error: message });
  }
});

// ================= ANALYTICS =================

router.get('/analytics/dashboard', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const datasetId = req.query.datasetId ? Number(req.query.datasetId) : undefined;
    const dashboard = await computeDashboardAnalytics(req.user!.sub, datasetId);
    res.json(dashboard);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to compute dashboard analytics.';
    res.status(400).json({ error: message });
  }
});

router.post('/analytics/query', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const datasetId = Number(req.body?.datasetId);
    const rawSql = String(req.body?.sql || '');
    const { dataset } = await getUserDatasetOrThrow(req.user!.sub, datasetId);

    const user = await db.queryOne<DbUser>('SELECT default_row_limit FROM users WHERE id = ?', [
      req.user!.sub,
    ]);
    const validation = validateReadOnlySql(
      rawSql,
      dataset.table_name,
      user?.default_row_limit || env.defaultSqlRowLimit
    );

    if (!validation.valid) {
      await db.execute(
        `INSERT INTO generated_queries (user_id, dataset_id, question, generated_sql, is_valid, validation_error, execution_time_ms, row_count)
         VALUES (?, ?, ?, ?, 0, ?, 0, 0)`,
        [req.user!.sub, dataset.id, '[Manual SQL Workbench]', rawSql, validation.error || 'Blocked']
      );
      res.status(400).json({ error: validation.error });
      return;
    }

    const result = await db.executeReadOnlyUserQuery(validation.sanitizedSql);
    await db.execute(
      `INSERT INTO generated_queries (user_id, dataset_id, question, generated_sql, is_valid, execution_time_ms, row_count)
       VALUES (?, ?, ?, ?, 1, ?, ?)`,
      [
        req.user!.sub,
        dataset.id,
        '[Manual SQL Workbench]',
        validation.sanitizedSql,
        result.executionTimeMs,
        result.rows.length,
      ]
    );

    res.json({
      sql: validation.sanitizedSql,
      columns: result.columns,
      rows: result.rows,
      executionTimeMs: result.executionTimeMs,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Query execution failed.';
    res.status(400).json({ error: message });
  }
});

router.post('/analytics/compare', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const result = await comparePeriods({
      userId: req.user!.sub,
      datasetId: Number(req.body?.datasetId),
      periodAStart: String(req.body?.periodAStart || ''),
      periodAEnd: String(req.body?.periodAEnd || ''),
      periodBStart: String(req.body?.periodBStart || ''),
      periodBEnd: String(req.body?.periodBEnd || ''),
    });
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Period comparison failed.';
    res.status(400).json({ error: message });
  }
});

router.get('/analytics/insights', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const datasetId = req.query.datasetId ? Number(req.query.datasetId) : undefined;
    const dashboard = await computeDashboardAnalytics(req.user!.sub, datasetId);
    const anomalyResult = await runAnomalyDetection(req.user!.sub, dashboard.dataset.id).catch(() => ({
      anomalies: [],
      anomalyCount: 0,
    }));

    const aiInsights = await generateBusinessInsightsWithAi({
      datasetName: dashboard.dataset.name,
      kpis: dashboard.kpis,
      topProducts: dashboard.topProducts.slice(0, 6),
      regionalPerformance: dashboard.regionalPerformance,
      monthlyPerformance: dashboard.monthlyPerformance.slice(-12),
      anomalies: anomalyResult.anomalies.slice(0, 4),
    });

    res.json({
      dataset: dashboard.dataset,
      provider: aiInsights.provider,
      insights: aiInsights.insights,
      generatedAt: new Date().toISOString(),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to generate insights.';
    res.status(400).json({ error: message });
  }
});

// ================= AI ANALYTICS CHAT & NL-TO-SQL =================

router.post('/ai/generate-sql', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const question = String(req.body?.question || '').trim();
    const datasetId = req.body?.datasetId ? Number(req.body.datasetId) : undefined;
    if (!question) {
      res.status(400).json({ error: 'Question is required.' });
      return;
    }
    const { dataset, columns } = await getUserDatasetOrThrow(req.user!.sub, datasetId);
    const plan = await generateSqlFromQuestion({
      question,
      tableName: dataset.table_name,
      dialect: db.getEngine(),
      columns,
    });
    const validation = validateReadOnlySql(plan.sql, dataset.table_name, env.defaultSqlRowLimit);
    res.json({
      ...plan,
      valid: validation.valid,
      sanitizedSql: validation.sanitizedSql,
      validationError: validation.error,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to generate SQL.';
    res.status(400).json({ error: message });
  }
});

router.post('/ai/explain-results', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const question = String(req.body?.question || '');
    const sql = String(req.body?.sql || '');
    const rows = Array.isArray(req.body?.rows) ? (req.body.rows as Record<string, unknown>[]) : [];
    const explanation = await explainQueryResults({
      question,
      sql,
      rows,
      provider: isGeminiConfigured() ? 'gemini' : 'rule-based-fallback',
    });
    res.json(explanation);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to explain results.';
    res.status(400).json({ error: message });
  }
});

router.post('/ai/chat', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const question = String(req.body?.question || '').trim();
    const datasetId = req.body?.datasetId ? Number(req.body.datasetId) : undefined;
    let conversationId = req.body?.conversationId ? Number(req.body.conversationId) : null;

    if (!question) {
      res.status(400).json({ error: 'Please enter an analytical question.' });
      return;
    }

    const { dataset, columns } = await getUserDatasetOrThrow(req.user!.sub, datasetId);

    // Ensure conversation ownership
    if (conversationId) {
      const conv = await db.queryOne<DbConversation>(
        'SELECT * FROM conversations WHERE id = ? AND user_id = ?',
        [conversationId, req.user!.sub]
      );
      if (!conv) {
        res.status(404).json({ error: 'Conversation not found.' });
        return;
      }
    } else {
      const title = question.length > 64 ? `${question.slice(0, 61)}...` : question;
      const ins = await db.execute(
        'INSERT INTO conversations (user_id, dataset_id, title) VALUES (?, ?, ?)',
        [req.user!.sub, dataset.id, title]
      );
      conversationId = ins.lastInsertId;
    }

    // Load recent conversation history for multi-turn context
    const priorMessages = await db.queryAll<DbMessage>(
      'SELECT * FROM messages WHERE conversation_id = ? ORDER BY id ASC LIMIT 12',
      [conversationId]
    );

    // Save user message
    await db.execute('INSERT INTO messages (conversation_id, role, content) VALUES (?, ?, ?)', [
      conversationId,
      'user',
      question,
    ]);

    // Step 1: Generate SQL plan
    const plan = await generateSqlFromQuestion({
      question,
      tableName: dataset.table_name,
      dialect: db.getEngine(),
      columns,
      history: priorMessages.map((m) => ({
        role: m.role,
        content: m.content,
        sql: m.generated_sql,
      })),
    });

    // Step 2: Validate SQL strictly
    const userRow = await db.queryOne<DbUser>('SELECT default_row_limit FROM users WHERE id = ?', [
      req.user!.sub,
    ]);
    const validation = validateReadOnlySql(
      plan.sql,
      dataset.table_name,
      userRow?.default_row_limit || env.defaultSqlRowLimit
    );

    if (!validation.valid) {
      await db.execute(
        `INSERT INTO generated_queries (user_id, dataset_id, question, generated_sql, is_valid, validation_error, execution_time_ms, row_count)
         VALUES (?, ?, ?, ?, 0, ?, 0, 0)`,
        [req.user!.sub, dataset.id, question, plan.sql, validation.error || 'Validation failed']
      );

      const errMsg = `I could not execute the generated query safely: ${validation.error}`;
      await db.execute(
        'INSERT INTO messages (conversation_id, role, content, generated_sql) VALUES (?, ?, ?, ?)',
        [conversationId, 'assistant', errMsg, plan.sql]
      );
      res.status(400).json({ error: errMsg, conversationId, generatedSql: plan.sql });
      return;
    }

    // Step 3: Execute validated read-only SQL
    const execResult = await db.executeReadOnlyUserQuery(validation.sanitizedSql);

    await db.execute(
      `INSERT INTO generated_queries (user_id, dataset_id, question, generated_sql, is_valid, execution_time_ms, row_count)
       VALUES (?, ?, ?, ?, 1, ?, ?)`,
      [
        req.user!.sub,
        dataset.id,
        question,
        validation.sanitizedSql,
        execResult.executionTimeMs,
        execResult.rows.length,
      ]
    );

    // Step 4: Explain results grounded strictly in returned rows
    const explanation = await explainQueryResults({
      question,
      sql: validation.sanitizedSql,
      rows: execResult.rows,
      provider: plan.provider,
    });

    const chartConfig = {
      chartType: plan.chartType,
      xKey: plan.xKey,
      yKeys: plan.yKeys,
      title: plan.title,
      reasoning: plan.reasoning,
      provider: plan.provider,
    };

    const factsSummary = {
      measuredFacts: explanation.measuredFacts,
      recommendations: explanation.recommendations,
    };

    const msgInsert = await db.execute(
      `INSERT INTO messages (
        conversation_id, role, content, generated_sql, chart_config, result_preview, facts_summary, execution_time_ms
      ) VALUES (?, 'assistant', ?, ?, ?, ?, ?, ?)`,
      [
        conversationId,
        explanation.answer,
        validation.sanitizedSql,
        JSON.stringify(chartConfig),
        JSON.stringify(execResult.rows.slice(0, 100)),
        JSON.stringify(factsSummary),
        execResult.executionTimeMs,
      ]
    );

    await db.execute('UPDATE conversations SET updated_at = CURRENT_TIMESTAMP WHERE id = ?', [
      conversationId,
    ]);

    res.json({
      conversationId,
      messageId: msgInsert.lastInsertId,
      answer: explanation.answer,
      measuredFacts: explanation.measuredFacts,
      recommendations: explanation.recommendations,
      sql: validation.sanitizedSql,
      chartConfig,
      rows: execResult.rows.slice(0, 100),
      columns: execResult.columns,
      executionTimeMs: execResult.executionTimeMs,
      provider: plan.provider,
    });
  } catch (err) {
    console.error('AI chat error:', err);
    const message = err instanceof Error ? err.message : 'Failed to process analytical question.';
    res.status(500).json({ error: message });
  }
});

router.get('/ai/conversations', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const conversations = await db.queryAll<DbConversation & { dataset_name?: string; message_count?: number }>(
      `SELECT c.*, d.name AS dataset_name,
        (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) AS message_count
       FROM conversations c
       LEFT JOIN datasets d ON d.id = c.dataset_id
       WHERE c.user_id = ?
       ORDER BY c.updated_at DESC, c.id DESC`,
      [req.user!.sub]
    );
    res.json({ conversations });
  } catch (err) {
    console.error('List conversations error:', err);
    res.status(500).json({ error: 'Failed to load conversations.' });
  }
});

router.get('/ai/conversations/:conversation_id', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const convId = Number(req.params.conversation_id);
    const conversation = await db.queryOne<DbConversation>(
      'SELECT * FROM conversations WHERE id = ? AND user_id = ?',
      [convId, req.user!.sub]
    );
    if (!conversation) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    const messages = await db.queryAll<DbMessage>(
      'SELECT * FROM messages WHERE conversation_id = ? ORDER BY id ASC',
      [convId]
    );
    res.json({ conversation, messages });
  } catch (err) {
    console.error('Get conversation error:', err);
    res.status(500).json({ error: 'Failed to load conversation thread.' });
  }
});

router.delete('/ai/conversations/:conversation_id', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const convId = Number(req.params.conversation_id);
    const existing = await db.queryOne<DbConversation>(
      'SELECT id FROM conversations WHERE id = ? AND user_id = ?',
      [convId, req.user!.sub]
    );
    if (!existing) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    await db.execute('DELETE FROM conversations WHERE id = ? AND user_id = ?', [
      convId,
      req.user!.sub,
    ]);
    res.json({ deleted: true, id: convId });
  } catch (err) {
    console.error('Delete conversation error:', err);
    res.status(500).json({ error: 'Failed to delete conversation.' });
  }
});

// ================= MACHINE LEARNING ANALYTICS =================

router.post('/ml/forecast', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const datasetId = req.body?.datasetId ? Number(req.body.datasetId) : undefined;
    const horizonMonths = Number(req.body?.horizonMonths || 6);
    const result = await runRevenueForecast(req.user!.sub, datasetId, horizonMonths);
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Forecast calculation failed.';
    res.status(400).json({ error: message });
  }
});

router.post('/ml/anomaly-detection', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const datasetId = req.body?.datasetId ? Number(req.body.datasetId) : undefined;
    const result = await runAnomalyDetection(req.user!.sub, datasetId);
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Anomaly detection failed.';
    res.status(400).json({ error: message });
  }
});

router.post('/ml/customer-segmentation', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const datasetId = req.body?.datasetId ? Number(req.body.datasetId) : undefined;
    const k = Number(req.body?.k || 4);
    const result = await runCustomerSegmentation(req.user!.sub, datasetId, k);
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Customer segmentation failed.';
    res.status(400).json({ error: message });
  }
});

// ================= REPORTS =================

router.post('/reports/generate', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const datasetId = req.body?.datasetId ? Number(req.body.datasetId) : undefined;
    const customTitle = String(req.body?.title || '').trim();

    const dashboard = await computeDashboardAnalytics(req.user!.sub, datasetId);
    const forecast = await runRevenueForecast(req.user!.sub, dashboard.dataset.id, 3).catch(() => null);
    const anomalies = await runAnomalyDetection(req.user!.sub, dashboard.dataset.id).catch(() => null);
    const insightsResult = await generateBusinessInsightsWithAi({
      datasetName: dashboard.dataset.name,
      kpis: dashboard.kpis,
      topProducts: dashboard.topProducts.slice(0, 6),
      regionalPerformance: dashboard.regionalPerformance,
      monthlyPerformance: dashboard.monthlyPerformance.slice(-12),
      anomalies: anomalies?.anomalies.slice(0, 4) ?? [],
    });

    const generatedAt = new Date().toISOString();
    const title = customTitle || `Executive BI Report — ${dashboard.dataset.name}`;
    const futurePoints = forecast ? forecast.series.filter((p) => p.isForecast) : [];
    const nextThreeMonthsTotal = Number(
      futurePoints.reduce((s, p) => s + p.predicted, 0).toFixed(2)
    );

    const summaryPayload: ReportSummaryPayload = {
      datasetName: dashboard.dataset.name,
      generatedAt,
      kpis: dashboard.kpis,
      topProducts: dashboard.topProducts,
      regionalPerformance: dashboard.regionalPerformance,
      forecastSummary: forecast
        ? {
            modelName: forecast.modelName,
            mapePct: forecast.validation.mapePct,
            nextThreeMonthsTotal,
          }
        : undefined,
      anomalyCount: anomalies?.anomalyCount ?? 0,
      insights: insightsResult.insights.map((i) => ({
        title: i.title,
        measuredFact: i.measuredFact,
        recommendation: i.recommendation,
      })),
    };

    const insert = await db.execute(
      'INSERT INTO analytics_reports (user_id, dataset_id, title, summary_json) VALUES (?, ?, ?, ?)',
      [req.user!.sub, dashboard.dataset.id, title.slice(0, 140), JSON.stringify(summaryPayload)]
    );

    const report = await db.queryOne<DbReport>('SELECT * FROM analytics_reports WHERE id = ?', [
      insert.lastInsertId,
    ]);
    res.status(201).json({ report, summary: summaryPayload });
  } catch (err) {
    console.error('Generate report error:', err);
    const message = err instanceof Error ? err.message : 'Failed to generate report.';
    res.status(400).json({ error: message });
  }
});

router.get('/reports', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const reports = await db.queryAll<DbReport>(
      'SELECT * FROM analytics_reports WHERE user_id = ? ORDER BY created_at DESC, id DESC',
      [req.user!.sub]
    );
    res.json({ reports });
  } catch (err) {
    console.error('List reports error:', err);
    res.status(500).json({ error: 'Failed to fetch reports.' });
  }
});

router.get('/reports/:report_id/download', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const reportId = Number(req.params.report_id);
    const report = await db.queryOne<DbReport>(
      'SELECT * FROM analytics_reports WHERE id = ? AND user_id = ?',
      [reportId, req.user!.sub]
    );
    if (!report) {
      res.status(404).json({ error: 'Report not found.' });
      return;
    }

    const pdfBuffer = await renderReportPdfBuffer(report);
    const safeFilename = report.title.replace(/[^a-z0-9-_]+/gi, '_').slice(0, 60);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}.pdf"`);
    res.send(pdfBuffer);
  } catch (err) {
    console.error('Download report error:', err);
    res.status(500).json({ error: 'Failed to export PDF report.' });
  }
});

export default router;

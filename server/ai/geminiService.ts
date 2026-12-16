import { GoogleGenAI } from '@google/genai';
import { env } from '../config/env.ts';
import type { DbDatasetColumn } from '../db/adapter.ts';
import { resolveSemanticColumns } from '../services/analyticsEngine.ts';

let geminiClient: GoogleGenAI | null = null;

function getGeminiClient(): GoogleGenAI | null {
  if (!env.geminiApiKey) return null;
  if (!geminiClient) {
    geminiClient = new GoogleGenAI({
      apiKey: env.geminiApiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' }, timeout: 20000 },
    });
  }
  return geminiClient;
}

let primaryCooldownUntil = 0;

async function runInteractionWithRetry(
  ai: GoogleGenAI,
  params: Record<string, unknown> & { model: string }
): Promise<{ output_text?: string }> {
  const now = Date.now();
  const attempts: Array<{ model: string; stripThinking: boolean }> =
    now < primaryCooldownUntil
      ? [{ model: 'gemini-3.5-flash-lite', stripThinking: true }]
      : [
          { model: params.model, stripThinking: false },
          { model: 'gemini-3.5-flash-lite', stripThinking: true },
        ];

  let lastErr: unknown;
  for (let i = 0; i < attempts.length; i++) {
    const { model, stripThinking } = attempts[i];
    const reqParams = stripThinking
      ? {
          ...params,
          model,
          generation_config: undefined,
        }
      : { ...params, model };

    try {
      return (await ai.interactions.create(
        reqParams as Parameters<GoogleGenAI['interactions']['create']>[0]
      )) as { output_text?: string };
    } catch (err: unknown) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      const canFallback = /\b(503|429|timeout|ECONNRESET|high demand|Rate limit)\b/i.test(msg);
      if (canFallback && i < attempts.length - 1) {
        primaryCooldownUntil = Date.now() + (msg.includes('429') ? 300_000 : 60_000);
        continue;
      }
      throw new Error(
        msg.includes('503')
          ? 'Gemini API is temporarily experiencing high demand (503). Please retry shortly.'
          : msg.includes('429')
          ? 'Gemini API rate limit reached (429). Please retry shortly or check Settings > Secrets.'
          : msg.includes('403') || msg.includes('400')
          ? 'Gemini API key error. Please verify GEMINI_API_KEY in Settings > Secrets.'
          : `Gemini API request failed: ${msg}`
      );
    }
  }
  throw lastErr;
}

export function isGeminiConfigured(): boolean {
  return Boolean(env.geminiApiKey && env.geminiApiKey !== 'MY_GEMINI_API_KEY');
}

export interface GeneratedSqlPlan {
  sql: string;
  chartType: 'bar' | 'line' | 'area' | 'pie' | 'scatter' | 'table';
  xKey: string;
  yKeys: string[];
  title: string;
  reasoning: string;
  provider: 'gemini' | 'rule-based-fallback';
}

export interface ConversationContextTurn {
  role: 'user' | 'assistant';
  content: string;
  sql?: string | null;
}

export async function generateSqlFromQuestion(params: {
  question: string;
  tableName: string;
  dialect: 'postgres' | 'sqlite';
  columns: DbDatasetColumn[];
  history?: ConversationContextTurn[];
}): Promise<GeneratedSqlPlan> {
  const ai = getGeminiClient();
  const schemaDescription = params.columns
    .map(
      (c) =>
        `- "${c.column_name}" (${c.data_type}, role: ${c.semantic_role}, samples: ${c.sample_values})`
    )
    .join('\n');

  if (!ai || !isGeminiConfigured()) {
    return buildRuleBasedSqlPlan(params);
  }

  const dialectNote =
    params.dialect === 'postgres'
      ? `PostgreSQL syntax. Use TO_CHAR(CAST(col AS DATE), 'YYYY-MM') or SUBSTRING(CAST(col AS TEXT), 1, 7) for monthly grouping.`
      : `SQLite syntax. Use SUBSTR(col, 1, 7) for YYYY-MM monthly grouping. Never use DATE_TRUNC or ILIKE (use LOWER(col) LIKE LOWER(...)).`;

  const historyText = (params.history ?? [])
    .slice(-4)
    .map((h) => `${h.role.toUpperCase()}: ${h.content}${h.sql ? ` [SQL: ${h.sql}]` : ''}`)
    .join('\n');

  const systemInstruction = [
    'You are an expert enterprise Business Intelligence SQL architect.',
    `Generate ONE safe, read-only SELECT query against ONLY the table "${params.tableName}".`,
    `Database dialect: ${dialectNote}`,
    'Rules:',
    '1. Always quote table and column identifiers with double quotes if needed, or use exact snake_case names.',
    '2. Never emit INSERT, UPDATE, DELETE, DROP, ALTER, or comments.',
    '3. Aggregate cleanly with clear column aliases (e.g., total_revenue, total_profit, order_count).',
    '4. Always include ORDER BY for ranked or time-series outputs and LIMIT <= 100.',
    '5. Recommend the best chartType (bar, line, area, pie, scatter, or table), xKey, and yKeys matching the exact SELECT aliases.',
  ].join('\n');

  const prompt = [
    `Table name: "${params.tableName}"`,
    `Columns:\n${schemaDescription}`,
    historyText ? `Recent conversation:\n${historyText}` : '',
    `User Question: ${params.question}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const interaction = await runInteractionWithRetry(ai, {
    model: 'gemini-4-hydrogen',
    input: prompt,
    system_instruction: systemInstruction,
    store: false,
    generation_config: { thinking_level: 'low' },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          sql: { type: 'string' },
          chartType: {
            type: 'string',
            enum: ['bar', 'line', 'area', 'pie', 'scatter', 'table'],
          },
          xKey: { type: 'string' },
          yKeys: { type: 'array', items: { type: 'string' } },
          title: { type: 'string' },
          reasoning: { type: 'string' },
        },
        required: ['sql', 'chartType', 'xKey', 'yKeys', 'title', 'reasoning'],
      },
    },
  });

  const raw = interaction.output_text?.trim();
  if (!raw) {
    throw new Error('Gemini returned an empty response while generating SQL.');
  }

  const parsed = JSON.parse(raw) as Omit<GeneratedSqlPlan, 'provider'>;
  return {
    ...parsed,
    provider: 'gemini',
  };
}

export async function explainQueryResults(params: {
  question: string;
  sql: string;
  rows: Record<string, unknown>[];
  provider: 'gemini' | 'rule-based-fallback';
}): Promise<{ answer: string; measuredFacts: string[]; recommendations: string[] }> {
  const sampleRows = params.rows.slice(0, 25);

  if (params.provider === 'rule-based-fallback' || !isGeminiConfigured()) {
    return buildRuleBasedExplanation(params.question, sampleRows);
  }

  const ai = getGeminiClient();
  if (!ai) {
    return buildRuleBasedExplanation(params.question, sampleRows);
  }

  const systemInstruction = [
    'You are an executive Business Intelligence analyst.',
    'Explain query results clearly and concisely based STRICTLY on the returned data.',
    'Format all monetary/currency values in Indian Rupees (₹) using Indian number grouping where appropriate.',
    'Always separate measured facts (exact figures from the returned rows) from interpretations and recommendations.',
    'Never invent numbers not present in the query output.',
  ].join('\n');

  const prompt = JSON.stringify({
    question: params.question,
    sqlExecuted: params.sql,
    totalRowsReturned: params.rows.length,
    rowsSample: sampleRows,
  });

  const interaction = await runInteractionWithRetry(ai, {
    model: 'gemini-4-hydrogen',
    input: prompt,
    system_instruction: systemInstruction,
    store: false,
    generation_config: { thinking_level: 'low' },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          answer: { type: 'string' },
          measuredFacts: { type: 'array', items: { type: 'string' } },
          recommendations: { type: 'array', items: { type: 'string' } },
        },
        required: ['answer', 'measuredFacts', 'recommendations'],
      },
    },
  });

  const raw = interaction.output_text?.trim();
  if (!raw) {
    return buildRuleBasedExplanation(params.question, sampleRows);
  }
  return JSON.parse(raw) as {
    answer: string;
    measuredFacts: string[];
    recommendations: string[];
  };
}

export interface GeneratedInsightItem {
  category: 'revenue' | 'product' | 'region' | 'customer' | 'anomaly' | 'risk' | 'opportunity';
  title: string;
  measuredFact: string;
  interpretation: string;
  recommendation: string;
  severity: 'positive' | 'neutral' | 'warning';
}

export async function generateBusinessInsightsWithAi(summaryPayload: {
  datasetName: string;
  kpis: Record<string, number>;
  topProducts: unknown[];
  regionalPerformance: unknown[];
  monthlyPerformance: unknown[];
  anomalies: unknown[];
}): Promise<{ insights: GeneratedInsightItem[]; provider: 'gemini' | 'statistical' }> {
  const ai = getGeminiClient();
  if (!ai || !isGeminiConfigured()) {
    return {
      insights: buildStatisticalInsights(summaryPayload),
      provider: 'statistical',
    };
  }

  try {
    const interaction = await runInteractionWithRetry(ai, {
      model: 'gemini-4-hydrogen',
      input: JSON.stringify(summaryPayload),
      system_instruction: [
        'You are a Principal Business Intelligence Strategist.',
        'Generate 6 high-impact business insights grounded strictly in the provided analytics JSON.',
        'Format all monetary/currency values in Indian Rupees (₹).',
        'For each insight, distinguish the exact measuredFact (numbers from the payload) from interpretation and concrete recommendation.',
      ].join('\n'),
      store: false,
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            insights: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  category: {
                    type: 'string',
                    enum: ['revenue', 'product', 'region', 'customer', 'anomaly', 'risk', 'opportunity'],
                  },
                  title: { type: 'string' },
                  measuredFact: { type: 'string' },
                  interpretation: { type: 'string' },
                  recommendation: { type: 'string' },
                  severity: { type: 'string', enum: ['positive', 'neutral', 'warning'] },
                },
                required: ['category', 'title', 'measuredFact', 'interpretation', 'recommendation', 'severity'],
              },
            },
          },
          required: ['insights'],
        },
      },
    });

    const raw = interaction.output_text?.trim();
    if (!raw) throw new Error('Empty insight response');
    const parsed = JSON.parse(raw) as { insights: GeneratedInsightItem[] };
    return { insights: parsed.insights, provider: 'gemini' };
  } catch {
    return {
      insights: buildStatisticalInsights(summaryPayload),
      provider: 'statistical',
    };
  }
}

function buildRuleBasedSqlPlan(params: {
  question: string;
  tableName: string;
  dialect: 'postgres' | 'sqlite';
  columns: DbDatasetColumn[];
}): GeneratedSqlPlan {
  const q = params.question.toLowerCase();
  const map = resolveSemanticColumns(params.columns);
  const t = `"${params.tableName}"`;
  const rev = map.revenueCol ? `"${map.revenueCol}"` : '1';
  const prof = map.profitCol ? `"${map.profitCol}"` : '0';
  const monthExpr =
    params.dialect === 'postgres'
      ? `SUBSTRING(CAST("${map.dateCol}" AS TEXT), 1, 7)`
      : `SUBSTR("${map.dateCol}", 1, 7)`;

  if ((q.includes('month') || q.includes('trend') || q.includes('growth') || q.includes('year')) && map.dateCol) {
    return {
      sql: `SELECT ${monthExpr} AS month, ROUND(SUM(${rev}), 2) AS total_revenue, ROUND(SUM(${prof}), 2) AS total_profit, COUNT(*) AS orders FROM ${t} WHERE "${map.dateCol}" IS NOT NULL GROUP BY ${monthExpr} ORDER BY month ASC LIMIT 36`,
      chartType: 'area',
      xKey: 'month',
      yKeys: ['total_revenue', 'total_profit'],
      title: 'Monthly Revenue & Profit Trend',
      reasoning: 'Rule-based fallback query aggregating revenue and profit by month.',
      provider: 'rule-based-fallback',
    };
  }

  if ((q.includes('product') || q.includes('item')) && map.productCol) {
    const orderBy = q.includes('profit') ? 'total_profit DESC' : 'total_revenue DESC';
    return {
      sql: `SELECT "${map.productCol}" AS product, ROUND(SUM(${rev}), 2) AS total_revenue, ROUND(SUM(${prof}), 2) AS total_profit, COUNT(*) AS orders FROM ${t} GROUP BY "${map.productCol}" ORDER BY ${orderBy} LIMIT 10`,
      chartType: 'bar',
      xKey: 'product',
      yKeys: ['total_revenue', 'total_profit'],
      title: 'Product Performance Ranking',
      reasoning: 'Rule-based fallback query ranking products by revenue and profit.',
      provider: 'rule-based-fallback',
    };
  }

  if ((q.includes('region') || q.includes('area') || q.includes('territory')) && map.regionCol) {
    const dir = q.includes('lowest') || q.includes('worst') || q.includes('bottom') ? 'ASC' : 'DESC';
    return {
      sql: `SELECT "${map.regionCol}" AS region, ROUND(SUM(${rev}), 2) AS total_revenue, ROUND(SUM(${prof}), 2) AS total_profit, COUNT(*) AS orders FROM ${t} GROUP BY "${map.regionCol}" ORDER BY total_revenue ${dir} LIMIT 20`,
      chartType: 'bar',
      xKey: 'region',
      yKeys: ['total_revenue', 'total_profit'],
      title: 'Regional Revenue & Profit Breakdown',
      reasoning: 'Rule-based fallback query grouping financial metrics by region.',
      provider: 'rule-based-fallback',
    };
  }

  if ((q.includes('customer') || q.includes('client') || q.includes('buyer')) && map.customerCol) {
    return {
      sql: `SELECT "${map.customerCol}" AS customer, ROUND(SUM(${rev}), 2) AS total_revenue, ROUND(SUM(${prof}), 2) AS total_profit, COUNT(*) AS orders FROM ${t} GROUP BY "${map.customerCol}" ORDER BY total_revenue DESC LIMIT 10`,
      chartType: 'bar',
      xKey: 'customer',
      yKeys: ['total_revenue', 'total_profit'],
      title: 'Top 10 Customers by Revenue',
      reasoning: 'Rule-based fallback query identifying highest-value customers.',
      provider: 'rule-based-fallback',
    };
  }

  if (q.includes('category') && map.categoryCol) {
    return {
      sql: `SELECT "${map.categoryCol}" AS category, ROUND(SUM(${rev}), 2) AS total_revenue, ROUND(SUM(${prof}), 2) AS total_profit, COUNT(*) AS orders FROM ${t} GROUP BY "${map.categoryCol}" ORDER BY total_revenue DESC LIMIT 12`,
      chartType: 'pie',
      xKey: 'category',
      yKeys: ['total_revenue'],
      title: 'Revenue Share by Category',
      reasoning: 'Rule-based fallback query summarizing category contribution.',
      provider: 'rule-based-fallback',
    };
  }

  return {
    sql: `SELECT COUNT(*) AS total_orders, ROUND(SUM(${rev}), 2) AS total_revenue, ROUND(SUM(${prof}), 2) AS total_profit, ROUND(AVG(${rev}), 2) AS avg_order_value FROM ${t} LIMIT 10`,
    chartType: 'table',
    xKey: 'total_orders',
    yKeys: ['total_revenue', 'total_profit'],
    title: 'Overall Business Performance Summary',
    reasoning: 'Rule-based fallback summary query across the active dataset.',
    provider: 'rule-based-fallback',
  };
}

function buildRuleBasedExplanation(
  question: string,
  rows: Record<string, unknown>[]
): { answer: string; measuredFacts: string[]; recommendations: string[] } {
  if (rows.length === 0) {
    return {
      answer: `No matching records were returned for "${question}".`,
      measuredFacts: ['Query returned 0 rows.'],
      recommendations: ['Try broadening your filter criteria or verifying the active dataset columns.'],
    };
  }

  const first = rows[0];
  const keys = Object.keys(first);
  const measuredFacts = rows.slice(0, 4).map((r) =>
    keys
      .slice(0, 4)
      .map((k) => `${k}: ${typeof r[k] === 'number' ? Number(r[k]).toLocaleString('en-IN') : String(r[k])}`)
      .join(' · ')
  );

  return {
    answer: `Executed read-only SQL query and retrieved ${rows.length} record(s) from the active dataset. Rule-based explanation is shown because GEMINI_API_KEY is not configured in server secrets.`,
    measuredFacts,
    recommendations: [
      'Review the chart and SQL inspector below to inspect exact segment distributions.',
      'Open Revenue Forecasting or Anomaly Detection for predictive modeling on this dataset.',
    ],
  };
}

function buildStatisticalInsights(payload: {
  datasetName: string;
  kpis: Record<string, number>;
  topProducts: unknown[];
  regionalPerformance: unknown[];
  monthlyPerformance: unknown[];
  anomalies: unknown[];
}): GeneratedInsightItem[] {
  const insights: GeneratedInsightItem[] = [];
  const kpis = payload.kpis;
  const products = payload.topProducts as Array<{ name: string; revenue: number; profit: number; marginPct: number }>;
  const regions = payload.regionalPerformance as Array<{ region: string; revenue: number; profit: number; sharePct: number }>;
  const anomalies = payload.anomalies as Array<{ label: string; explanation: string; severity: string }>;

  insights.push({
    category: 'revenue',
    title: kpis.revenueGrowthPct >= 0 ? 'Positive Recent Revenue Momentum' : 'Recent Revenue Contraction',
    measuredFact: `Total Revenue is ₹${Number(kpis.totalRevenue || 0).toLocaleString('en-IN')} with ${kpis.revenueGrowthPct}% period-over-period growth and ${kpis.profitMarginPct}% overall margin.`,
    interpretation:
      kpis.revenueGrowthPct >= 0
        ? 'Trailing-period order volume and basket value show sustained expansion.'
        : 'Recent period revenue trailed the prior baseline window.',
    recommendation:
      kpis.revenueGrowthPct >= 0
        ? 'Scale inventory allocation for top-margin lines ahead of peak seasonal demand.'
        : 'Audit regional discounting and customer reorder cadence in underperforming segments.',
    severity: kpis.revenueGrowthPct >= 0 ? 'positive' : 'warning',
  });

  if (products.length > 0) {
    const top = products[0];
    insights.push({
      category: 'product',
      title: `Top Revenue Driver: ${top.name}`,
      measuredFact: `${top.name} generated ₹${top.revenue.toLocaleString('en-IN')} in revenue and ₹${top.profit.toLocaleString('en-IN')} in profit (${top.marginPct}% margin).`,
      interpretation: 'Concentrated demand around flagship SKUs anchors gross profit contribution.',
      recommendation: 'Bundle complementary high-margin accessories with this flagship product to lift AOV.',
      severity: 'positive',
    });
  }

  if (regions.length > 1) {
    const best = regions[0];
    const lowest = regions[regions.length - 1];
    insights.push({
      category: 'region',
      title: `Regional Concentration & Gap (${best.region} vs ${lowest.region})`,
      measuredFact: `${best.region} leads with ₹${best.revenue.toLocaleString('en-IN')} (${best.sharePct}% share), while ${lowest.region} accounts for ₹${lowest.revenue.toLocaleString('en-IN')} (${lowest.sharePct}%).`,
      interpretation: 'Geographic revenue distribution is skewed toward primary territories with lower penetration in trailing regions.',
      recommendation: `Evaluate territory coverage and freight/discount structure in ${lowest.region} to improve unit economics.`,
      severity: 'neutral',
    });
  }

  if (anomalies.length > 0) {
    const firstAnom = anomalies[0];
    insights.push({
      category: 'anomaly',
      title: `${anomalies.length} Statistical Anomalies Flagged`,
      measuredFact: `Top flagged signal (${firstAnom.label}): ${firstAnom.explanation}`,
      interpretation: 'Outliers represent either high-value enterprise bulk orders or margin-eroding discount events.',
      recommendation: 'Institute an automated approval threshold for discounts above 25% to prevent negative-margin orders.',
      severity: 'warning',
    });
  }

  return insights;
}

export interface User {
  id: number;
  email: string;
  name: string;
  organization: string;
  role: 'analyst' | 'admin' | 'demo';
  defaultForecastHorizon: number;
  defaultRowLimit: number;
  createdAt: string;
}

export interface Dataset {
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

export interface DatasetColumn {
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

export interface DashboardData {
  dataset: {
    id: number;
    name: string;
    isDemo: boolean;
    rowCount: number;
    columnCount: number;
    qualityScore: number;
  };
  kpis: {
    totalRevenue: number;
    totalProfit: number;
    totalOrders: number;
    totalQuantity: number;
    averageOrderValue: number;
    profitMarginPct: number;
    revenueGrowthPct: number;
  };
  monthlyPerformance: Array<{
    month: string;
    revenue: number;
    profit: number;
    orders: number;
  }>;
  topProducts: Array<{
    name: string;
    category: string;
    revenue: number;
    profit: number;
    orders: number;
    marginPct: number;
  }>;
  regionalPerformance: Array<{
    region: string;
    revenue: number;
    profit: number;
    orders: number;
    sharePct: number;
  }>;
  categoryBreakdown: Array<{
    category: string;
    revenue: number;
    profit: number;
    orders: number;
    sharePct: number;
  }>;
  recentUploads: Array<Partial<Dataset> & { id: number; name: string; created_at: string }>;
  recentConversations: Array<{ id: number; title: string; dataset_id: number | null; updated_at: string }>;
}

export type ChartKind = 'bar' | 'line' | 'area' | 'pie' | 'scatter' | 'table';

export interface ChatChartConfig {
  chartType: ChartKind;
  xKey: string;
  yKeys: string[];
  title: string;
  reasoning?: string;
  provider?: 'gemini' | 'rule-based-fallback';
}

export interface ChatMessageItem {
  id?: number;
  role: 'user' | 'assistant';
  content: string;
  sql?: string | null;
  chartConfig?: ChatChartConfig | null;
  rows?: Record<string, unknown>[];
  measuredFacts?: string[];
  recommendations?: string[];
  executionTimeMs?: number | null;
  provider?: 'gemini' | 'rule-based-fallback';
  createdAt?: string;
}

export interface ConversationSummary {
  id: number;
  user_id: number;
  dataset_id: number | null;
  dataset_name?: string;
  title: string;
  message_count?: number;
  created_at: string;
  updated_at: string;
}

export interface ForecastResponse {
  datasetId: number;
  datasetName: string;
  horizonMonths: number;
  modelName: string;
  validation: {
    holdoutPeriods: number;
    rmse: number;
    mae: number;
    mapePct: number;
  };
  limitations: string[];
  series: Array<{
    period: string;
    actual: number | null;
    predicted: number;
    lowerBound: number;
    upperBound: number;
    isForecast: boolean;
  }>;
}

export interface AnomalyResponse {
  datasetId: number;
  datasetName: string;
  method: string;
  baselineMedianSales: number;
  anomalyCount: number;
  anomalies: Array<{
    id: string;
    scope: 'order' | 'monthly_period';
    label: string;
    date: string;
    actualValue: number;
    expectedRange: string;
    anomalyScore: number;
    zScore: number;
    severity: 'high' | 'medium';
    explanation: string;
  }>;
}

export interface SegmentationResponse {
  datasetId: number;
  datasetName: string;
  algorithm: string;
  k: number;
  totalCustomers: number;
  segments: Array<{
    segmentId: number;
    label: string;
    color: string;
    customerCount: number;
    avgRevenue: number;
    avgOrders: number;
    avgRecencyDays: number;
    totalRevenue: number;
  }>;
  customers: Array<{
    customer: string;
    orders: number;
    totalRevenue: number;
    totalProfit: number;
    avgOrderValue: number;
    recencyDays: number;
    segment: string;
    color: string;
  }>;
}

export interface BusinessInsightItem {
  category: string;
  title: string;
  measuredFact: string;
  interpretation: string;
  recommendation: string;
  severity: 'positive' | 'neutral' | 'warning';
}

export interface ReportRecord {
  id: number;
  user_id: number;
  dataset_id: number;
  title: string;
  summary_json: string;
  created_at: string;
}

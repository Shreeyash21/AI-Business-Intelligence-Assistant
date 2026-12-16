import { db } from '../db/adapter.ts';
import { getUserDatasetOrThrow, resolveSemanticColumns } from '../services/analyticsEngine.ts';

export interface ForecastPoint {
  period: string;
  actual: number | null;
  predicted: number;
  lowerBound: number;
  upperBound: number;
  isForecast: boolean;
}

export interface ForecastOutput {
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
  series: ForecastPoint[];
}

export async function runRevenueForecast(
  userId: number,
  datasetId?: number,
  horizonMonths = 6
): Promise<ForecastOutput> {
  const safeHorizon = Math.max(1, Math.min(18, Math.round(horizonMonths)));
  const { dataset, columns } = await getUserDatasetOrThrow(userId, datasetId);
  const map = resolveSemanticColumns(columns);
  if (!map.dateCol || !map.revenueCol) {
    throw new Error('Dataset requires both a date column and a numeric revenue/sales column for forecasting.');
  }

  const { rows } = await db.executeReadOnlyUserQuery(`SELECT * FROM "${dataset.table_name}" LIMIT 25000`);
  const monthlyTotals = new Map<string, number>();

  for (const r of rows) {
    const rawDate = r[map.dateCol];
    const rev = Number(r[map.revenueCol] ?? 0);
    if (!rawDate || !Number.isFinite(rev)) continue;
    const month = String(rawDate).slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(month)) continue;
    monthlyTotals.set(month, (monthlyTotals.get(month) ?? 0) + rev);
  }

  const sorted = Array.from(monthlyTotals.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([period, val]) => ({ period, val: Number(val.toFixed(2)) }));

  if (sorted.length < 4) {
    throw new Error('At least 4 monthly periods are required to fit and validate a time-series forecast.');
  }

  // Fit Seasonal-Trend Linear Regression: y_t = (a + b*t) * seasonalIndex[month]
  const fitAndPredict = (train: Array<{ period: string; val: number }>) => {
    const n = train.length;
    let sumT = 0;
    let sumY = 0;
    let sumTT = 0;
    let sumTY = 0;
    for (let t = 0; t < n; t++) {
      sumT += t;
      sumY += train[t].val;
      sumTT += t * t;
      sumTY += t * train[t].val;
    }
    const denom = n * sumTT - sumT * sumT;
    const slope = denom !== 0 ? (n * sumTY - sumT * sumY) / denom : 0;
    const intercept = (sumY - slope * sumT) / n;

    // Compute seasonal ratios by calendar month (01..12) when >= 12 points exist
    const seasonalRatios = new Map<number, number[]>();
    for (let t = 0; t < n; t++) {
      const trend = Math.max(1, intercept + slope * t);
      const monthNum = Number(train[t].period.slice(5, 7));
      const ratio = train[t].val / trend;
      const arr = seasonalRatios.get(monthNum) ?? [];
      arr.push(ratio);
      seasonalRatios.set(monthNum, arr);
    }

    const seasonalIndex = new Map<number, number>();
    if (n >= 12) {
      for (const [m, arr] of seasonalRatios.entries()) {
        const avg = arr.reduce((s, v) => s + v, 0) / arr.length;
        seasonalIndex.set(m, Math.max(0.65, Math.min(1.5, avg)));
      }
    }

    const predictAt = (t: number, monthNum: number) => {
      const base = Math.max(0, intercept + slope * t);
      const sFactor = seasonalIndex.get(monthNum) ?? 1;
      return base * sFactor;
    };

    return { predictAt, slope, intercept };
  };

  // Holdout validation on last 2..4 months
  const holdoutCount = Math.min(4, Math.max(2, Math.floor(sorted.length * 0.2)));
  const trainSlice = sorted.slice(0, sorted.length - holdoutCount);
  const testSlice = sorted.slice(sorted.length - holdoutCount);

  const valModel = fitAndPredict(trainSlice);
  let sqErr = 0;
  let absErr = 0;
  let apeSum = 0;

  for (let i = 0; i < testSlice.length; i++) {
    const t = trainSlice.length + i;
    const monthNum = Number(testSlice[i].period.slice(5, 7));
    const pred = valModel.predictAt(t, monthNum);
    const actual = testSlice[i].val;
    const err = actual - pred;
    sqErr += err * err;
    absErr += Math.abs(err);
    if (actual > 0) apeSum += Math.abs(err) / actual;
  }

  const rmse = Number(Math.sqrt(sqErr / testSlice.length).toFixed(2));
  const mae = Number((absErr / testSlice.length).toFixed(2));
  const mapePct = Number(((apeSum / testSlice.length) * 100).toFixed(1));

  // Refit on full series for forward projection
  const fullModel = fitAndPredict(sorted);
  const residuals: number[] = sorted.map((pt, t) => {
    const monthNum = Number(pt.period.slice(5, 7));
    return pt.val - fullModel.predictAt(t, monthNum);
  });
  const residualStd = Math.sqrt(
    residuals.reduce((s, r) => s + r * r, 0) / Math.max(1, residuals.length - 2)
  );

  const series: ForecastPoint[] = sorted.map((pt, t) => {
    const monthNum = Number(pt.period.slice(5, 7));
    const fitted = Number(fullModel.predictAt(t, monthNum).toFixed(2));
    return {
      period: pt.period,
      actual: pt.val,
      predicted: fitted,
      lowerBound: Number(Math.max(0, fitted - 1.96 * residualStd).toFixed(2)),
      upperBound: Number((fitted + 1.96 * residualStd).toFixed(2)),
      isForecast: false,
    };
  });

  const lastPeriod = sorted[sorted.length - 1].period;
  let [curYear, curMonth] = lastPeriod.split('-').map(Number);

  for (let h = 1; h <= safeHorizon; h++) {
    curMonth += 1;
    if (curMonth > 12) {
      curMonth = 1;
      curYear += 1;
    }
    const nextPeriod = `${curYear}-${String(curMonth).padStart(2, '0')}`;
    const t = sorted.length - 1 + h;
    const pred = Number(fullModel.predictAt(t, curMonth).toFixed(2));
    const interval = 1.96 * Math.max(residualStd, rmse) * Math.sqrt(1 + h * 0.18);
    series.push({
      period: nextPeriod,
      actual: null,
      predicted: pred,
      lowerBound: Number(Math.max(0, pred - interval).toFixed(2)),
      upperBound: Number((pred + interval).toFixed(2)),
      isForecast: true,
    });
  }

  const output: ForecastOutput = {
    datasetId: dataset.id,
    datasetName: dataset.name,
    horizonMonths: safeHorizon,
    modelName: 'Seasonal-Decomposed Linear Trend (Holdout Validated)',
    validation: {
      holdoutPeriods: holdoutCount,
      rmse,
      mae,
      mapePct,
    },
    limitations: [
      `Backtested across the most recent ${holdoutCount} held-out months (MAPE ${mapePct}%).`,
      'Forecasts assume historical seasonal cadence and trend continuity; macroeconomic shocks, pricing shifts, or stockouts are not modeled.',
      '95% confidence bands widen across longer forecast horizons to reflect compounding uncertainty.',
    ],
    series,
  };

  await db.execute(
    'INSERT INTO forecast_results (user_id, dataset_id, horizon_months, model_name, metrics_json, series_json) VALUES (?, ?, ?, ?, ?, ?)',
    [userId, dataset.id, safeHorizon, output.modelName, JSON.stringify(output.validation), JSON.stringify(output.series)]
  );

  return output;
}

export interface DetectedAnomaly {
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
}

function median(nums: number[]): number {
  if (nums.length === 0) return 0;
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

export async function runAnomalyDetection(userId: number, datasetId?: number) {
  const { dataset, columns } = await getUserDatasetOrThrow(userId, datasetId);
  const map = resolveSemanticColumns(columns);
  if (!map.revenueCol) {
    throw new Error('Dataset needs at least one numeric sales/revenue column for anomaly detection.');
  }

  const { rows } = await db.executeReadOnlyUserQuery(`SELECT * FROM "${dataset.table_name}" LIMIT 25000`);
  const salesValues = rows
    .map((r) => Number(r[map.revenueCol!] ?? 0))
    .filter((v) => Number.isFinite(v));

  const medSales = median(salesValues);
  const madSales = Math.max(1, median(salesValues.map((v) => Math.abs(v - medSales))));

  const profitValues = map.profitCol
    ? rows.map((r) => Number(r[map.profitCol!] ?? 0)).filter((v) => Number.isFinite(v))
    : [];
  const medProfit = median(profitValues);
  const madProfit = Math.max(1, median(profitValues.map((v) => Math.abs(v - medProfit))));

  const anomalies: DetectedAnomaly[] = [];

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const sales = Number(r[map.revenueCol!] ?? 0);
    const profit = map.profitCol ? Number(r[map.profitCol] ?? 0) : 0;
    const modZSales = (0.6745 * (sales - medSales)) / madSales;
    const modZProfit = map.profitCol ? (0.6745 * (profit - medProfit)) / madProfit : 0;
    const margin = sales > 0 && map.profitCol ? profit / sales : 0;

    const compositeScore = Math.min(0.99, Math.max(Math.abs(modZSales), Math.abs(modZProfit)) / 10);
    const isHighSalesSpike = modZSales > 4.5;
    const isLossOutlier = Boolean(map.profitCol && (profit < -250 || (sales > 1000 && margin < -0.1)));

    if (isHighSalesSpike || isLossOutlier) {
      const orderLabel = map.orderIdCol && r[map.orderIdCol] ? String(r[map.orderIdCol]) : `Row #${i + 1}`;
      const customerName = map.customerCol && r[map.customerCol] ? String(r[map.customerCol]) : 'Account';
      const productName = map.productCol && r[map.productCol] ? String(r[map.productCol]) : 'Transaction';
      const dateStr = map.dateCol && r[map.dateCol] ? String(r[map.dateCol]) : 'N/A';

      const reasons: string[] = [];
      if (isHighSalesSpike) {
        reasons.push(
          `Sales (₹${sales.toLocaleString('en-IN')}) exceeded baseline median (₹${medSales.toLocaleString('en-IN')}) by +${modZSales.toFixed(1)} MAD z-score units.`
        );
      }
      if (isLossOutlier) {
        reasons.push(
          `Negative profit of ₹${profit.toLocaleString('en-IN')} (${(margin * 100).toFixed(1)}% margin) diverges sharply from positive baseline margins.`
        );
      }

      anomalies.push({
        id: `ord-${i}`,
        scope: 'order',
        label: `${orderLabel} · ${customerName} (${productName})`,
        date: dateStr,
        actualValue: isLossOutlier && !isHighSalesSpike ? Number(profit.toFixed(2)) : Number(sales.toFixed(2)),
        expectedRange: `₹${Math.max(0, Math.round(medSales - 2 * madSales)).toLocaleString('en-IN')} – ₹${Math.round(medSales + 3 * madSales).toLocaleString('en-IN')}`,
        anomalyScore: Number(Math.max(0.65, compositeScore).toFixed(2)),
        zScore: Number((isLossOutlier && !isHighSalesSpike ? modZProfit : modZSales).toFixed(2)),
        severity: Math.abs(modZSales) > 7 || profit < -1000 ? 'high' : 'medium',
        explanation: reasons.join(' '),
      });
    }
  }

  // Monthly aggregate anomalies
  if (map.dateCol) {
    const monthly = new Map<string, number>();
    for (const r of rows) {
      const d = r[map.dateCol];
      if (!d) continue;
      const m = String(d).slice(0, 7);
      monthly.set(m, (monthly.get(m) ?? 0) + Number(r[map.revenueCol!] ?? 0));
    }
    const monthVals = Array.from(monthly.values());
    const medM = median(monthVals);
    const madM = Math.max(1, median(monthVals.map((v) => Math.abs(v - medM))));
    for (const [m, val] of monthly.entries()) {
      const z = (0.6745 * (val - medM)) / madM;
      if (Math.abs(z) >= 2.6) {
        anomalies.push({
          id: `month-${m}`,
          scope: 'monthly_period',
          label: `Monthly Revenue Surge (${m})`,
          date: m,
          actualValue: Number(val.toFixed(2)),
          expectedRange: `₹${Math.round(medM - 2 * madM).toLocaleString('en-IN')} – ₹${Math.round(medM + 2 * madM).toLocaleString('en-IN')}`,
          anomalyScore: Number(Math.min(0.98, Math.abs(z) / 5).toFixed(2)),
          zScore: Number(z.toFixed(2)),
          severity: Math.abs(z) >= 3.2 ? 'high' : 'medium',
          explanation: `Monthly total revenue (₹${Math.round(val).toLocaleString('en-IN')}) deviated by ${z > 0 ? '+' : ''}${z.toFixed(1)} MAD z-score from the typical monthly median (₹${Math.round(medM).toLocaleString('en-IN')}).`,
        });
      }
    }
  }

  anomalies.sort((a, b) => b.anomalyScore - a.anomalyScore);
  const topAnomalies = anomalies.slice(0, 25);

  await db.execute(
    'INSERT INTO anomaly_results (user_id, dataset_id, method, anomaly_count, results_json) VALUES (?, ?, ?, ?, ?)',
    [userId, dataset.id, 'Modified Z-Score (MAD) + Margin Outlier Composite', topAnomalies.length, JSON.stringify(topAnomalies)]
  );

  return {
    datasetId: dataset.id,
    datasetName: dataset.name,
    method: 'Modified Z-Score (MAD) & Margin Outlier Scoring',
    baselineMedianSales: Number(medSales.toFixed(2)),
    anomalyCount: topAnomalies.length,
    anomalies: topAnomalies,
  };
}

export async function runCustomerSegmentation(userId: number, datasetId?: number, k = 4) {
  const clustersCount = Math.max(2, Math.min(6, Math.round(k)));
  const { dataset, columns } = await getUserDatasetOrThrow(userId, datasetId);
  const map = resolveSemanticColumns(columns);

  if (!map.customerCol || !map.revenueCol) {
    throw new Error('Dataset requires customer and revenue columns for K-Means customer segmentation.');
  }

  const { rows } = await db.executeReadOnlyUserQuery(`SELECT * FROM "${dataset.table_name}" LIMIT 25000`);

  // Find latest date for recency calculation
  let maxDateMs = 0;
  if (map.dateCol) {
    for (const r of rows) {
      const ms = Date.parse(String(r[map.dateCol] ?? ''));
      if (!Number.isNaN(ms) && ms > maxDateMs) maxDateMs = ms;
    }
  }
  if (maxDateMs === 0) maxDateMs = Date.now();

  const custAgg = new Map<
    string,
    { customer: string; orders: number; totalRevenue: number; totalProfit: number; lastMs: number }
  >();

  for (const r of rows) {
    const cust = String(r[map.customerCol] ?? '').trim();
    if (!cust) continue;
    const rev = Number(r[map.revenueCol] ?? 0);
    const prof = map.profitCol ? Number(r[map.profitCol] ?? 0) : 0;
    const ms = map.dateCol ? Date.parse(String(r[map.dateCol] ?? '')) : maxDateMs;
    const entry = custAgg.get(cust) ?? {
      customer: cust,
      orders: 0,
      totalRevenue: 0,
      totalProfit: 0,
      lastMs: 0,
    };
    entry.orders += 1;
    entry.totalRevenue += Number.isFinite(rev) ? rev : 0;
    entry.totalProfit += Number.isFinite(prof) ? prof : 0;
    if (!Number.isNaN(ms) && ms > entry.lastMs) entry.lastMs = ms;
    custAgg.set(cust, entry);
  }

  const customers = Array.from(custAgg.values()).map((c) => ({
    customer: c.customer,
    orders: c.orders,
    totalRevenue: Number(c.totalRevenue.toFixed(2)),
    totalProfit: Number(c.totalProfit.toFixed(2)),
    avgOrderValue: Number((c.totalRevenue / Math.max(1, c.orders)).toFixed(2)),
    recencyDays: Math.max(0, Math.round((maxDateMs - (c.lastMs || maxDateMs)) / (1000 * 60 * 60 * 24))),
  }));

  if (customers.length < clustersCount) {
    throw new Error(`Need at least ${clustersCount} unique customers to form ${clustersCount} clusters.`);
  }

  // Standardize 3 features: [recencyDays (inverted), orders, totalRevenue]
  const features = customers.map((c) => [c.recencyDays, c.orders, c.totalRevenue]);
  const means = [0, 1, 2].map((dim) => features.reduce((s, f) => s + f[dim], 0) / features.length);
  const stds = [0, 1, 2].map((dim) => {
    const v = features.reduce((s, f) => s + (f[dim] - means[dim]) ** 2, 0) / features.length;
    return Math.max(1e-6, Math.sqrt(v));
  });
  const norm = features.map((f) => [0, 1, 2].map((d) => (f[d] - means[d]) / stds[d]));

  // Deterministic spread initialization (sorted by revenue)
  const sortedIdx = customers
    .map((c, idx) => ({ idx, rev: c.totalRevenue }))
    .sort((a, b) => b.rev - a.rev)
    .map((x) => x.idx);

  const centroids: number[][] = [];
  for (let c = 0; c < clustersCount; c++) {
    const pick = sortedIdx[Math.min(sortedIdx.length - 1, Math.floor((c * sortedIdx.length) / clustersCount))];
    centroids.push([...norm[pick]]);
  }

  const assignments = new Array<number>(customers.length).fill(0);
  for (let iter = 0; iter < 40; iter++) {
    let changed = false;
    for (let i = 0; i < norm.length; i++) {
      let bestC = 0;
      let bestDist = Infinity;
      for (let c = 0; c < clustersCount; c++) {
        const d =
          (norm[i][0] - centroids[c][0]) ** 2 +
          (norm[i][1] - centroids[c][1]) ** 2 +
          (norm[i][2] - centroids[c][2]) ** 2;
        if (d < bestDist) {
          bestDist = d;
          bestC = c;
        }
      }
      if (assignments[i] !== bestC) {
        assignments[i] = bestC;
        changed = true;
      }
    }
    if (!changed && iter > 0) break;

    for (let c = 0; c < clustersCount; c++) {
      const members = norm.filter((_, idx) => assignments[idx] === c);
      if (members.length === 0) continue;
      centroids[c] = [0, 1, 2].map((d) => members.reduce((s, m) => s + m[d], 0) / members.length);
    }
  }

  // Summarize clusters & assign meaningful labels sorted by avg revenue
  const rawClusters = Array.from({ length: clustersCount }, (_, c) => {
    const members = customers.filter((_, idx) => assignments[idx] === c);
    const avgRevenue = members.length ? members.reduce((s, m) => s + m.totalRevenue, 0) / members.length : 0;
    const avgOrders = members.length ? members.reduce((s, m) => s + m.orders, 0) / members.length : 0;
    const avgRecency = members.length ? members.reduce((s, m) => s + m.recencyDays, 0) / members.length : 0;
    const totalSegmentRevenue = members.reduce((s, m) => s + m.totalRevenue, 0);
    return {
      rawId: c,
      count: members.length,
      avgRevenue: Number(avgRevenue.toFixed(2)),
      avgOrders: Number(avgOrders.toFixed(1)),
      avgRecencyDays: Number(avgRecency.toFixed(0)),
      totalRevenue: Number(totalSegmentRevenue.toFixed(2)),
      members,
    };
  })
    .filter((cl) => cl.count > 0)
    .sort((a, b) => b.avgRevenue - a.avgRevenue);

  const labelPalette = [
    'Enterprise Champions',
    'Loyal Core Accounts',
    'Growth Potential',
    'Occasional Buyers',
    'At-Risk / Dormant',
    'Low-Frequency Tail',
  ];
  const colorPalette = ['#6366F1', '#10B981', '#0EA5E9', '#F59E0B', '#EF4444', '#8B5CF6'];

  const clusterMeta = new Map<number, { label: string; color: string }>();
  const segments = rawClusters.map((cl, rank) => {
    const label = labelPalette[rank] ?? `Segment ${rank + 1}`;
    const color = colorPalette[rank % colorPalette.length];
    clusterMeta.set(cl.rawId, { label, color });
    return {
      segmentId: rank + 1,
      label,
      color,
      customerCount: cl.count,
      avgRevenue: cl.avgRevenue,
      avgOrders: cl.avgOrders,
      avgRecencyDays: cl.avgRecencyDays,
      totalRevenue: cl.totalRevenue,
    };
  });

  const points = customers.map((c, idx) => {
    const meta = clusterMeta.get(assignments[idx]) ?? { label: 'Segment', color: '#6366F1' };
    return {
      ...c,
      segment: meta.label,
      color: meta.color,
    };
  });

  return {
    datasetId: dataset.id,
    datasetName: dataset.name,
    algorithm: 'K-Means Clustering on Standardized RFM Features',
    k: segments.length,
    totalCustomers: customers.length,
    segments,
    customers: points.sort((a, b) => b.totalRevenue - a.totalRevenue),
  };
}

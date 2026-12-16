import { db, type DbDataset, type DbDatasetColumn } from '../db/adapter.ts';

export interface ResolvedColumnMap {
  dateCol: string | null;
  revenueCol: string | null;
  profitCol: string | null;
  quantityCol: string | null;
  productCol: string | null;
  regionCol: string | null;
  categoryCol: string | null;
  customerCol: string | null;
  orderIdCol: string | null;
}

export function resolveSemanticColumns(columns: DbDatasetColumn[]): ResolvedColumnMap {
  const findByRoleOrName = (roles: string[], namePattern: RegExp, allowedTypes?: string[]): string | null => {
    const byRole = columns.find(
      (c) => roles.includes(c.semantic_role) && (!allowedTypes || allowedTypes.includes(c.data_type))
    );
    if (byRole) return byRole.column_name;
    const byName = columns.find(
      (c) => namePattern.test(c.column_name) && (!allowedTypes || allowedTypes.includes(c.data_type))
    );
    return byName ? byName.column_name : null;
  };

  const numericTypes = ['number', 'integer'];

  return {
    dateCol: findByRoleOrName(['date'], /date|month|period|created/, ['date', 'text']),
    revenueCol: findByRoleOrName(['revenue'], /sales|revenue|amount|total|price/, numericTypes) ??
      columns.find((c) => numericTypes.includes(c.data_type))?.column_name ??
      null,
    profitCol: findByRoleOrName(['profit'], /profit|margin|income|net/, numericTypes),
    quantityCol: findByRoleOrName(['quantity'], /qty|quantity|units|count/, numericTypes),
    productCol: findByRoleOrName(['product'], /product|item|sku|service/),
    regionCol: findByRoleOrName(['region'], /region|country|state|territory|city/),
    categoryCol: findByRoleOrName(['category'], /category|segment|department/),
    customerCol: findByRoleOrName(['customer'], /customer|client|buyer|account/),
    orderIdCol: findByRoleOrName(['identifier'], /order_id|invoice|transaction/),
  };
}

export async function getUserDatasetOrThrow(userId: number, datasetId?: number): Promise<{
  dataset: DbDataset;
  columns: DbDatasetColumn[];
}> {
  let dataset: DbDataset | null = null;
  if (datasetId) {
    dataset = await db.queryOne<DbDataset>(
      'SELECT * FROM datasets WHERE id = ? AND user_id = ?',
      [datasetId, userId]
    );
  } else {
    dataset = await db.queryOne<DbDataset>(
      'SELECT * FROM datasets WHERE user_id = ? ORDER BY updated_at DESC, id DESC LIMIT 1',
      [userId]
    );
  }
  if (!dataset) {
    throw new Error('Dataset not found or access denied.');
  }
  const columns = await db.queryAll<DbDatasetColumn>(
    'SELECT * FROM dataset_columns WHERE dataset_id = ? ORDER BY id ASC',
    [dataset.id]
  );
  return { dataset, columns };
}

export async function computeDashboardAnalytics(userId: number, datasetId?: number) {
  const { dataset, columns } = await getUserDatasetOrThrow(userId, datasetId);
  const map = resolveSemanticColumns(columns);
  const table = `"${dataset.table_name}"`;

  // Fetch all rows via read-only executor (safe, isolated table)
  const { rows } = await db.executeReadOnlyUserQuery(`SELECT * FROM ${table} LIMIT 25000`);

  let totalRevenue = 0;
  let totalProfit = 0;
  let totalQuantity = 0;
  const orderIds = new Set<string>();

  const monthlyMap = new Map<string, { month: string; revenue: number; profit: number; orders: number }>();
  const productMap = new Map<string, { name: string; category: string; revenue: number; profit: number; orders: number }>();
  const regionMap = new Map<string, { region: string; revenue: number; profit: number; orders: number }>();
  const categoryMap = new Map<string, { category: string; revenue: number; profit: number; orders: number }>();

  for (let idx = 0; idx < rows.length; idx++) {
    const r = rows[idx];
    const rev = map.revenueCol ? Number(r[map.revenueCol] ?? 0) : 0;
    const prof = map.profitCol ? Number(r[map.profitCol] ?? 0) : 0;
    const qty = map.quantityCol ? Number(r[map.quantityCol] ?? 1) : 1;

    if (Number.isFinite(rev)) totalRevenue += rev;
    if (Number.isFinite(prof)) totalProfit += prof;
    if (Number.isFinite(qty)) totalQuantity += qty;

    const orderKey = map.orderIdCol && r[map.orderIdCol] ? String(r[map.orderIdCol]) : String(idx);
    orderIds.add(orderKey);

    if (map.dateCol && r[map.dateCol]) {
      const rawDate = String(r[map.dateCol]);
      const month = rawDate.length >= 7 ? rawDate.slice(0, 7) : rawDate;
      const cur = monthlyMap.get(month) ?? { month, revenue: 0, profit: 0, orders: 0 };
      cur.revenue += Number.isFinite(rev) ? rev : 0;
      cur.profit += Number.isFinite(prof) ? prof : 0;
      cur.orders += 1;
      monthlyMap.set(month, cur);
    }

    if (map.productCol && r[map.productCol]) {
      const prod = String(r[map.productCol]);
      const cat = map.categoryCol && r[map.categoryCol] ? String(r[map.categoryCol]) : 'General';
      const cur = productMap.get(prod) ?? { name: prod, category: cat, revenue: 0, profit: 0, orders: 0 };
      cur.revenue += Number.isFinite(rev) ? rev : 0;
      cur.profit += Number.isFinite(prof) ? prof : 0;
      cur.orders += 1;
      productMap.set(prod, cur);
    }

    if (map.regionCol && r[map.regionCol]) {
      const reg = String(r[map.regionCol]);
      const cur = regionMap.get(reg) ?? { region: reg, revenue: 0, profit: 0, orders: 0 };
      cur.revenue += Number.isFinite(rev) ? rev : 0;
      cur.profit += Number.isFinite(prof) ? prof : 0;
      cur.orders += 1;
      regionMap.set(reg, cur);
    }

    if (map.categoryCol && r[map.categoryCol]) {
      const cat = String(r[map.categoryCol]);
      const cur = categoryMap.get(cat) ?? { category: cat, revenue: 0, profit: 0, orders: 0 };
      cur.revenue += Number.isFinite(rev) ? rev : 0;
      cur.profit += Number.isFinite(prof) ? prof : 0;
      cur.orders += 1;
      categoryMap.set(cat, cur);
    }
  }

  const totalOrders = orderIds.size || rows.length;
  const averageOrderValue = totalOrders > 0 ? totalRevenue / totalOrders : 0;
  const profitMarginPct = totalRevenue > 0 ? (totalProfit / totalRevenue) * 100 : 0;

  const monthlyPerformance = Array.from(monthlyMap.values())
    .sort((a, b) => a.month.localeCompare(b.month))
    .map((m) => ({
      ...m,
      revenue: Number(m.revenue.toFixed(2)),
      profit: Number(m.profit.toFixed(2)),
    }));

  // Compute Revenue Growth (latest 3 months vs preceding 3 months, or latest month vs previous)
  let revenueGrowthPct = 0;
  if (monthlyPerformance.length >= 6) {
    const recent3 = monthlyPerformance.slice(-3).reduce((s, m) => s + m.revenue, 0);
    const prev3 = monthlyPerformance.slice(-6, -3).reduce((s, m) => s + m.revenue, 0);
    revenueGrowthPct = prev3 > 0 ? ((recent3 - prev3) / prev3) * 100 : 0;
  } else if (monthlyPerformance.length >= 2) {
    const last = monthlyPerformance[monthlyPerformance.length - 1].revenue;
    const prev = monthlyPerformance[monthlyPerformance.length - 2].revenue;
    revenueGrowthPct = prev > 0 ? ((last - prev) / prev) * 100 : 0;
  }

  const topProducts = Array.from(productMap.values())
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 10)
    .map((p) => ({
      ...p,
      revenue: Number(p.revenue.toFixed(2)),
      profit: Number(p.profit.toFixed(2)),
      marginPct: p.revenue > 0 ? Number(((p.profit / p.revenue) * 100).toFixed(1)) : 0,
    }));

  const regionalPerformance = Array.from(regionMap.values())
    .sort((a, b) => b.revenue - a.revenue)
    .map((reg) => ({
      ...reg,
      revenue: Number(reg.revenue.toFixed(2)),
      profit: Number(reg.profit.toFixed(2)),
      sharePct: totalRevenue > 0 ? Number(((reg.revenue / totalRevenue) * 100).toFixed(1)) : 0,
    }));

  const categoryBreakdown = Array.from(categoryMap.values())
    .sort((a, b) => b.revenue - a.revenue)
    .map((c) => ({
      ...c,
      revenue: Number(c.revenue.toFixed(2)),
      profit: Number(c.profit.toFixed(2)),
      sharePct: totalRevenue > 0 ? Number(((c.revenue / totalRevenue) * 100).toFixed(1)) : 0,
    }));

  const recentUploads = await db.queryAll<DbDataset>(
    'SELECT id, name, original_filename, row_count, column_count, quality_score, is_demo, created_at FROM datasets WHERE user_id = ? ORDER BY created_at DESC LIMIT 5',
    [userId]
  );

  const recentConversations = await db.queryAll(
    'SELECT id, title, dataset_id, updated_at FROM conversations WHERE user_id = ? ORDER BY updated_at DESC LIMIT 5',
    [userId]
  );

  return {
    dataset: {
      id: dataset.id,
      name: dataset.name,
      isDemo: Boolean(dataset.is_demo),
      rowCount: dataset.row_count,
      columnCount: dataset.column_count,
      qualityScore: dataset.quality_score,
    },
    columnMapping: map,
    kpis: {
      totalRevenue: Number(totalRevenue.toFixed(2)),
      totalProfit: Number(totalProfit.toFixed(2)),
      totalOrders,
      totalQuantity,
      averageOrderValue: Number(averageOrderValue.toFixed(2)),
      profitMarginPct: Number(profitMarginPct.toFixed(1)),
      revenueGrowthPct: Number(revenueGrowthPct.toFixed(1)),
    },
    monthlyPerformance,
    topProducts,
    regionalPerformance,
    categoryBreakdown,
    recentUploads,
    recentConversations,
  };
}

export async function comparePeriods(params: {
  userId: number;
  datasetId: number;
  periodAStart: string;
  periodAEnd: string;
  periodBStart: string;
  periodBEnd: string;
}) {
  const { dataset, columns } = await getUserDatasetOrThrow(params.userId, params.datasetId);
  const map = resolveSemanticColumns(columns);
  if (!map.dateCol) {
    throw new Error('Selected dataset does not contain a date column for period comparison.');
  }

  const { rows } = await db.executeReadOnlyUserQuery(`SELECT * FROM "${dataset.table_name}" LIMIT 25000`);

  const summarize = (start: string, end: string) => {
    let revenue = 0;
    let profit = 0;
    let orders = 0;
    for (const r of rows) {
      const d = String(r[map.dateCol!] ?? '');
      if (d >= start && d <= end) {
        revenue += map.revenueCol ? Number(r[map.revenueCol] ?? 0) : 0;
        profit += map.profitCol ? Number(r[map.profitCol] ?? 0) : 0;
        orders += 1;
      }
    }
    return {
      start,
      end,
      revenue: Number(revenue.toFixed(2)),
      profit: Number(profit.toFixed(2)),
      orders,
      aov: orders > 0 ? Number((revenue / orders).toFixed(2)) : 0,
    };
  };

  const periodA = summarize(params.periodAStart, params.periodAEnd);
  const periodB = summarize(params.periodBStart, params.periodBEnd);

  return {
    periodA,
    periodB,
    deltas: {
      revenueDeltaPct: periodA.revenue > 0 ? Number((((periodB.revenue - periodA.revenue) / periodA.revenue) * 100).toFixed(1)) : 0,
      profitDeltaPct: periodA.profit > 0 ? Number((((periodB.profit - periodA.profit) / periodA.profit) * 100).toFixed(1)) : 0,
      ordersDeltaPct: periodA.orders > 0 ? Number((((periodB.orders - periodA.orders) / periodA.orders) * 100).toFixed(1)) : 0,
    },
  };
}

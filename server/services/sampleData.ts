export interface SuperstoreRow {
  order_id: string;
  order_date: string;
  customer_id: string;
  customer_name: string;
  segment: string;
  product_name: string;
  category: string;
  region: string;
  sales: number;
  profit: number;
  quantity: number;
  discount: number;
}

const PRODUCTS = [
  { name: 'ProBook Enterprise Laptop 16"', category: 'Technology', basePrice: 1480, margin: 0.24 },
  { name: 'UltraWide 34" Studio Display', category: 'Technology', basePrice: 680, margin: 0.21 },
  { name: 'CloudSync Mesh Router Pro', category: 'Technology', basePrice: 310, margin: 0.28 },
  { name: 'LaserJet Wireless Multifunction', category: 'Technology', basePrice: 440, margin: 0.19 },
  { name: 'Acoustic ANC Conference Headset', category: 'Technology', basePrice: 220, margin: 0.31 },
  { name: 'Ergonomic Executive Task Chair', category: 'Furniture', basePrice: 540, margin: 0.17 },
  { name: 'Motorized Standing Desk 60"', category: 'Furniture', basePrice: 790, margin: 0.18 },
  { name: 'Modular Conference Table 8-Seat', category: 'Furniture', basePrice: 1250, margin: 0.12 },
  { name: 'Acoustic Lounge Partition', category: 'Furniture', basePrice: 390, margin: 0.15 },
  { name: 'Steel Locking Lateral File Cabinet', category: 'Furniture', basePrice: 330, margin: 0.14 },
  { name: 'Archival Thermal Paper Case', category: 'Office Supplies', basePrice: 68, margin: 0.36 },
  { name: 'Heavy-Duty Micro-Cut Shredder', category: 'Office Supplies', basePrice: 195, margin: 0.26 },
  { name: 'Magnetic Glass Whiteboard 4x6', category: 'Office Supplies', basePrice: 245, margin: 0.29 },
  { name: 'Refillable Executive Pen Set', category: 'Office Supplies', basePrice: 54, margin: 0.41 },
  { name: 'Smart Label Thermal Printer', category: 'Office Supplies', basePrice: 165, margin: 0.33 },
];

const REGIONS = [
  { name: 'West', weight: 0.34, marginAdj: 0.03 },
  { name: 'East', weight: 0.29, marginAdj: 0.01 },
  { name: 'Central', weight: 0.22, marginAdj: -0.02 },
  { name: 'South', weight: 0.15, marginAdj: -0.04 },
];

const CUSTOMERS = [
  { id: 'CUST-101', name: 'Northstar Logistics Group', segment: 'Enterprise', tier: 'whale' },
  { id: 'CUST-102', name: 'Meridian Health Partners', segment: 'Enterprise', tier: 'whale' },
  { id: 'CUST-103', name: 'Vanguard Retail Holdings', segment: 'Enterprise', tier: 'whale' },
  { id: 'CUST-104', name: 'Cobalt Financial Systems', segment: 'Enterprise', tier: 'whale' },
  { id: 'CUST-105', name: 'Apex BioLabs Corp', segment: 'Corporate', tier: 'loyal' },
  { id: 'CUST-106', name: 'Stratos Aerospace Inc', segment: 'Enterprise', tier: 'whale' },
  { id: 'CUST-107', name: 'Horizon Civil Engineering', segment: 'Corporate', tier: 'loyal' },
  { id: 'CUST-108', name: 'Silverline Manufacturing', segment: 'Corporate', tier: 'loyal' },
  { id: 'CUST-109', name: 'Pacific Coast Architecture', segment: 'Corporate', tier: 'loyal' },
  { id: 'CUST-110', name: 'Redwood Cloud Advisory', segment: 'Corporate', tier: 'loyal' },
  { id: 'CUST-111', name: 'Summit Legal Associates', segment: 'Corporate', tier: 'regular' },
  { id: 'CUST-112', name: 'Atlas Freight Solutions', segment: 'Corporate', tier: 'loyal' },
  { id: 'CUST-113', name: 'Keystone Property Trust', segment: 'Corporate', tier: 'regular' },
  { id: 'CUST-114', name: 'Brighton Digital Media', segment: 'Small Business', tier: 'regular' },
  { id: 'CUST-115', name: 'Oakridge Design Studio', segment: 'Small Business', tier: 'regular' },
  { id: 'CUST-116', name: 'Harborview Supply Co', segment: 'Small Business', tier: 'regular' },
  { id: 'CUST-117', name: 'Clearwater Dental Network', segment: 'Small Business', tier: 'loyal' },
  { id: 'CUST-118', name: 'Cascade Solar Partners', segment: 'Corporate', tier: 'regular' },
  { id: 'CUST-119', name: 'Beacon Hill Consulting', segment: 'Small Business', tier: 'occasional' },
  { id: 'CUST-120', name: 'Ironwood Construction LLC', segment: 'Small Business', tier: 'occasional' },
  { id: 'CUST-121', name: 'Crestview Accounting', segment: 'Small Business', tier: 'occasional' },
  { id: 'CUST-122', name: 'Pinehurst Hospitality', segment: 'Small Business', tier: 'occasional' },
  { id: 'CUST-123', name: 'Metro Urban Planners', segment: 'Small Business', tier: 'occasional' },
  { id: 'CUST-124', name: 'Delta Precision Tools', segment: 'Corporate', tier: 'regular' },
  { id: 'CUST-125', name: 'Solstice Wellness Group', segment: 'Small Business', tier: 'at_risk' },
  { id: 'CUST-126', name: 'Riverbend Packaging', segment: 'Small Business', tier: 'at_risk' },
  { id: 'CUST-127', name: 'Granite State Hardware', segment: 'Small Business', tier: 'at_risk' },
  { id: 'CUST-128', name: 'Oakmont Logistics Co', segment: 'Small Business', tier: 'at_risk' },
];

// Deterministic PRNG for reproducible enterprise sample dataset
function createRng(seed = 42109) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

export function generateSampleSuperstoreRows(): SuperstoreRow[] {
  const rand = createRng(202612);
  const rows: SuperstoreRow[] = [];
  let orderCounter = 1001;

  // 24 months: Jan 2025 -> Dec 2026
  const startYear = 2025;
  for (let m = 0; m < 24; m++) {
    const year = startYear + Math.floor(m / 12);
    const monthIdx = m % 12; // 0..11
    // Trend + Q4 seasonality
    const trendFactor = 1 + m * 0.024;
    const seasonalFactor = monthIdx === 10 || monthIdx === 11 ? 1.32 : monthIdx === 0 ? 0.88 : 1.0;
    const ordersInMonth = Math.round(13 * seasonalFactor + (rand() * 4 - 1));

    for (let i = 0; i < ordersInMonth; i++) {
      const day = Math.min(28, Math.max(1, Math.floor(rand() * 28) + 1));
      const orderDate = `${year}-${String(monthIdx + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

      // Pick customer biased by tier
      const rCust = rand();
      let pool = CUSTOMERS;
      if (rCust < 0.42) pool = CUSTOMERS.filter((c) => c.tier === 'whale');
      else if (rCust < 0.75) pool = CUSTOMERS.filter((c) => c.tier === 'loyal' || c.tier === 'regular');
      else if (m > 16) pool = CUSTOMERS.filter((c) => c.tier !== 'at_risk');
      const customer = pool[Math.floor(rand() * pool.length)];

      // Pick region by weight
      const rReg = rand();
      let region = REGIONS[0];
      let acc = 0;
      for (const reg of REGIONS) {
        acc += reg.weight;
        if (rReg <= acc) {
          region = reg;
          break;
        }
      }

      const product = PRODUCTS[Math.floor(rand() * PRODUCTS.length)];
      const quantity = customer.tier === 'whale' ? Math.floor(rand() * 5) + 2 : Math.floor(rand() * 4) + 1;
      const discount = rand() < 0.22 ? Number((0.05 + rand() * 0.15).toFixed(2)) : 0;

      const sales = Number((product.basePrice * quantity * trendFactor * (1 - discount)).toFixed(2));
      const effectiveMargin = product.margin + region.marginAdj - discount * 0.85;
      const profit = Number((sales * effectiveMargin).toFixed(2));

      rows.push({
        order_id: `ORD-${year}-${orderCounter++}`,
        order_date: orderDate,
        customer_id: customer.id,
        customer_name: customer.name,
        segment: customer.segment,
        product_name: product.name,
        category: product.category,
        region: region.name,
        sales,
        profit,
        quantity,
        discount,
      });
    }
  }

  // Inject 3 realistic business anomalies for ML Anomaly Detection & Insights
  rows.push({
    order_id: 'ORD-2026-9901',
    order_date: '2026-08-19',
    customer_id: 'CUST-101',
    customer_name: 'Northstar Logistics Group',
    segment: 'Enterprise',
    product_name: 'ProBook Enterprise Laptop 16"',
    category: 'Technology',
    region: 'West',
    sales: 28450.0,
    profit: 6980.0,
    quantity: 18,
    discount: 0.05,
  });

  rows.push({
    order_id: 'ORD-2026-9902',
    order_date: '2026-10-11',
    customer_id: 'CUST-103',
    customer_name: 'Vanguard Retail Holdings',
    segment: 'Enterprise',
    product_name: 'Modular Conference Table 8-Seat',
    category: 'Furniture',
    region: 'South',
    sales: 9420.0,
    profit: -2450.0,
    quantity: 11,
    discount: 0.42,
  });

  rows.push({
    order_id: 'ORD-2026-9903',
    order_date: '2026-11-24',
    customer_id: 'CUST-102',
    customer_name: 'Meridian Health Partners',
    segment: 'Enterprise',
    product_name: 'UltraWide 34" Studio Display',
    category: 'Technology',
    region: 'East',
    sales: 21800.0,
    profit: 4910.0,
    quantity: 28,
    discount: 0.08,
  });

  return rows.sort((a, b) => a.order_date.localeCompare(b.order_date));
}

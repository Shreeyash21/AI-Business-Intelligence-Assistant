import PDFDocument from 'pdfkit';
import type { DbReport } from '../db/adapter.ts';

export interface ReportSummaryPayload {
  datasetName: string;
  generatedAt: string;
  kpis: {
    totalRevenue: number;
    totalProfit: number;
    totalOrders: number;
    averageOrderValue: number;
    profitMarginPct: number;
    revenueGrowthPct: number;
  };
  topProducts: Array<{ name: string; category: string; revenue: number; profit: number; marginPct: number }>;
  regionalPerformance: Array<{ region: string; revenue: number; profit: number; sharePct: number }>;
  forecastSummary?: {
    modelName: string;
    mapePct: number;
    nextThreeMonthsTotal: number;
  };
  anomalyCount?: number;
  insights: Array<{ title: string; measuredFact: string; recommendation: string }>;
}

function sanitizePdfText(text: string): string {
  return text.replace(/₹\s*/g, 'Rs. ');
}

function formatInrPdf(val: number): string {
  return `Rs. ${Number(val || 0).toLocaleString('en-IN')}`;
}

export function renderReportPdfBuffer(report: DbReport): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const data = JSON.parse(report.summary_json) as ReportSummaryPayload;
    const doc = new PDFDocument({ margin: 48, size: 'A4' });
    const chunks: Buffer[] = [];

    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    // Header
    doc.fontSize(20).fillColor('#0F172A').text(sanitizePdfText(report.title), { align: 'left' });
    doc
      .fontSize(10)
      .fillColor('#475569')
      .text(`Dataset: ${data.datasetName}  |  Generated: ${new Date(data.generatedAt).toUTCString()}`);
    doc.moveDown(1);
    doc.moveTo(48, doc.y).lineTo(547, doc.y).strokeColor('#CBD5E1').stroke();
    doc.moveDown(1);

    // KPI Summary
    doc.fontSize(13).fillColor('#0F172A').text('1. Executive KPI Summary');
    doc.moveDown(0.4);
    const kpiLines = [
      `Total Revenue: ${formatInrPdf(data.kpis.totalRevenue)}`,
      `Total Profit: ${formatInrPdf(data.kpis.totalProfit)} (${data.kpis.profitMarginPct}% margin)`,
      `Total Orders: ${data.kpis.totalOrders.toLocaleString('en-IN')}`,
      `Average Order Value: ${formatInrPdf(data.kpis.averageOrderValue)}`,
      `Period Revenue Growth: ${data.kpis.revenueGrowthPct}%`,
    ];
    doc.fontSize(10).fillColor('#1E293B');
    for (const line of kpiLines) {
      doc.text(`•  ${line}`);
    }
    doc.moveDown(1);

    // Regional Performance
    if (data.regionalPerformance.length > 0) {
      doc.fontSize(13).fillColor('#0F172A').text('2. Regional Revenue & Profit Breakdown');
      doc.moveDown(0.4);
      doc.fontSize(10).fillColor('#1E293B');
      for (const reg of data.regionalPerformance) {
        doc.text(
          `${reg.region}: Revenue ${formatInrPdf(reg.revenue)} (${reg.sharePct}%)  |  Profit ${formatInrPdf(reg.profit)}`
        );
      }
      doc.moveDown(1);
    }

    // Top Products
    if (data.topProducts.length > 0) {
      doc.fontSize(13).fillColor('#0F172A').text('3. Top Performing Products');
      doc.moveDown(0.4);
      doc.fontSize(10).fillColor('#1E293B');
      for (const prod of data.topProducts.slice(0, 6)) {
        doc.text(
          `${prod.name} (${prod.category}) — Revenue ${formatInrPdf(prod.revenue)} | Profit ${formatInrPdf(prod.profit)} (${prod.marginPct}%)`
        );
      }
      doc.moveDown(1);
    }

    // Forecasting & Anomalies
    if (data.forecastSummary) {
      doc.fontSize(13).fillColor('#0F172A').text('4. Predictive Forecasting & Risk Signals');
      doc.moveDown(0.4);
      doc.fontSize(10).fillColor('#1E293B');
      doc.text(`Model: ${data.forecastSummary.modelName}`);
      doc.text(`Holdout Validation MAPE: ${data.forecastSummary.mapePct}%`);
      doc.text(
        `Projected Next 3-Month Revenue: ${formatInrPdf(data.forecastSummary.nextThreeMonthsTotal)}`
      );
      if (typeof data.anomalyCount === 'number') {
        doc.text(`Flagged Statistical Anomalies: ${data.anomalyCount}`);
      }
      doc.moveDown(1);
    }

    // AI Insights
    if (data.insights.length > 0) {
      doc.fontSize(13).fillColor('#0F172A').text('5. Grounded Business Insights & Recommendations');
      doc.moveDown(0.4);
      for (const ins of data.insights) {
        doc.fontSize(11).fillColor('#0F172A').text(sanitizePdfText(ins.title));
        doc.fontSize(9.5).fillColor('#334155').text(`Measured Fact: ${sanitizePdfText(ins.measuredFact)}`);
        doc.fontSize(9.5).fillColor('#334155').text(`Recommendation: ${sanitizePdfText(ins.recommendation)}`);
        doc.moveDown(0.5);
      }
    }

    doc.end();
  });
}

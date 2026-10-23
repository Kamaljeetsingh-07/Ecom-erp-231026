import { apiError, requireCompanyAdmin, requireGlobalAdmin, requireSession } from '@/lib/server-auth';
import { NextResponse } from "next/server";
import { GoogleGenerativeAI } from "@google/generative-ai";
import { ensureSchema, query } from "@/lib/mysql"; 

// =====================================================
// ENV CONFIG
// =====================================================
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.6-flash";

if (!GEMINI_API_KEY) {
  throw new Error("Missing .env values. Please add GEMINI_API_KEY");
}

const genAI = new GoogleGenerativeAI(GEMINI_API_KEY);
const model = genAI.getGenerativeModel({ model: GEMINI_MODEL });

// =====================================================
// FULL ERP DATABASE SCHEMA (UPDATED)
// =====================================================
const ERP_SCHEMA = `
This is an ERP database for Prayag Polymers.

TABLES & COLUMNS:
1. companies: id, name, code, created_at
2. skus (Products): id, company_id, sku_code, prayag_code, description, color, product_type, product_series, product_segment, current_mrp, current_selling_price
3. price_history: id, sku_id, company_id, price_type, price_value, effective_from, effective_to
4. cms_content: id, sku_id, company_id, platform, content
5. images: id, sku_id, company_id, platform, storage_path, file_name, file_size, mime_type, sort_order
6. product_types: id, name
7. product_series: id, name
8. product_segments: id, name
9. vendors: id, company_id, name, address, phone, gstin
10. purchase_items: id, company_id, item_code, hsn_code, description, color, default_mrp
11. purchase_entries (Invoices/Bills): id, company_id, purchase_date, invoice_number, vendor_id, purchase_item_id, quantity, mrp, purchase_rate, basic_value, insurance_rate, insurance_amount, other_charges, cash_discount, taxable_value, tax_rate, tax_amount, grand_total
12. vendor_payments: id, company_id, vendor_id, payment_date, invoice_number, invoice_date, amount, payment_method, reference_number, notes
13. vendor_opening_balances: id, company_id, vendor_id, opening_date, amount, balance_type, notes
14. vendor_debit_notes: id, company_id, vendor_id, debit_note_date, debit_note_number, invoice_number, invoice_date, amount, reason, status
15. vendor_credit_notes: id, company_id, vendor_id, debit_note_id, credit_note_date, credit_note_number, invoice_number, invoice_date, amount, refund_received, refund_date, notes
16. parties (Customer/party master): id, company_id, name, contact_person, phone, email, gstin, address, opening_balance
17. payment_receipts (Payments received): id, company_id, party_id, receipt_date, receipt_number, invoice_number, amount, payment_method, reference_number, notes
18. stock_requirements (Procurement tracker): id, company_id, vendor_id, requirement_number, requirement_date, notes
19. stock_requirement_lines: id, company_id, requirement_id, sku_id, sku_code, stock_on_hand, required_quantity, notes
20. procurement_orders: id, company_id, requirement_id, vendor_id, order_number, order_date, notes
21. procurement_documents: id, company_id, requirement_id, document_type, document_number, document_date, linked_order_ids, amount, notes
22. material_receipts: id, company_id, requirement_id, receipt_number, received_date, notes
23. material_receipt_lines: id, company_id, receipt_id, requirement_line_id, received_quantity, notes
24. sales_orders (Ecommerce Sales): id, company_id, order_index, platform, order_id, order_date, order_status, fulfillment, sku_code, product_name, quantity, total_bill_amount, total_received_amount, state, product_type, product_segment, sync_batch_id

RELATIONSHIPS (Foreign Keys):
- skus.company_id = companies.id
- price_history.sku_id = skus.id
- cms_content.sku_id = skus.id
- images.sku_id = skus.id
- vendors.company_id = companies.id
- purchase_items.company_id = companies.id
- purchase_entries.vendor_id = vendors.id
- purchase_entries.purchase_item_id = purchase_items.id
- vendor_payments.vendor_id = vendors.id
- vendor_opening_balances.vendor_id = vendors.id
- vendor_debit_notes.vendor_id = vendors.id
- vendor_credit_notes.vendor_id = vendors.id
- vendor_credit_notes.debit_note_id = vendor_debit_notes.id
- payment_receipts.party_id = parties.id
- sales_orders.company_id = companies.id
- stock_requirements.vendor_id = vendors.id
- stock_requirement_lines.requirement_id = stock_requirements.id
- stock_requirement_lines.sku_id = skus.id
- procurement_orders.requirement_id = stock_requirements.id
- procurement_orders.vendor_id = vendors.id
- procurement_documents.requirement_id = stock_requirements.id
- material_receipts.requirement_id = stock_requirements.id
- material_receipt_lines.receipt_id = material_receipts.id
- material_receipt_lines.requirement_line_id = stock_requirement_lines.id

BUSINESS RULES:
- sales_orders: order_status = 'Sales' (sold), 'Sale Return' (returned), 'Cancel' (cancelled).
- purchase_entries: Use this to calculate total purchases or stock bought. Invoice level adjustments (basic_value, insurance_amount, etc.) are at line level.
- vendors: Use this to get vendor names for purchases, payments, and procurements.
- skus: Master data for products.
- procurement flow: stock_requirements -> procurement_orders -> material_receipts -> material_receipt_lines.
- payment_receipts: Incoming payments recorded against parties; use parties.name for party-wise receipt reports.
`;

// =====================================================
// HELPER FUNCTIONS
// =====================================================
function cleanAIText(text = "") {
  return String(text)
    .replace(/```json/gi, "")
    .replace(/```sql/gi, "")
    .replace(/```/g, "")
    .trim();
}

function extractJson(text = "") {
  const cleaned = cleanAIText(text);
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start !== -1 && end !== -1 && end > start) {
      const possibleJson = cleaned.slice(start, end + 1);
      return JSON.parse(possibleJson);
    }
    throw new Error("AI returned invalid JSON");
  }
}

async function askGemini(prompt: string) {
  const result = await model.generateContent(prompt);
  const response = result.response;
  return cleanAIText(response.text());
}

function toNumber(value: any) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  const cleaned = String(value)
    .replace(/,/g, "")
    .replace(/₹/g, "")
    .replace(/%/g, "")
    .trim();
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

function isDateLike(value: any) {
  if (!value) return false;
  const date = new Date(value);
  return !Number.isNaN(date.getTime());
}

// ALLOWED_TABLES Updated with ALL newly added schema tables
const ALLOWED_TABLES = new Set([
  'companies', 'skus', 'price_history', 'cms_content', 'images', 
  'product_types', 'product_series', 'product_segments', 
  'vendors', 'purchase_items', 'purchase_entries', 'vendor_payments', 
  'vendor_opening_balances', 'vendor_debit_notes', 'vendor_credit_notes', 
  'sales_orders', 'parties', 'payment_receipts', 
  'stock_requirements', 'stock_requirement_lines', 'procurement_orders', 
  'procurement_documents', 'material_receipts', 'material_receipt_lines'
]);

function validateAndCleanSQL(sql: string, companyIds: string[]) {
  if (!sql) throw new Error("AI did not generate SQL");

  let cleanedSQL = cleanAIText(sql)
    .replace(/;+\s*$/g, "")
    .trim();

  if (!cleanedSQL) throw new Error("Generated SQL is empty");
  if (cleanedSQL.includes(";")) throw new Error("Multiple SQL statements are not allowed");
  if (/--|\/\*|\*\//.test(cleanedSQL)) throw new Error("SQL comments are not allowed");

  if (/\b(?:app_users|app_sessions|user_company_access|information_schema|performance_schema|mysql|sys|LOAD_FILE|SLEEP|BENCHMARK|INTO|OUTFILE|DUMPFILE)\b|@/i.test(cleanedSQL)) throw new Error('The report query used a restricted SQL operation.');
  const upperSQL = cleanedSQL.toUpperCase();
  if (!/^SELECT\b/.test(upperSQL)) {
    throw new Error("Only SELECT queries are allowed");
  }

  const blockedKeywords = [
    "INSERT", "UPDATE", "DELETE", "DROP", "ALTER", "CREATE",
    "TRUNCATE", "GRANT", "REVOKE", "MERGE", "CALL", "DO", "EXECUTE", "COPY",
  ];

  for (const keyword of blockedKeywords) {
    const regex = new RegExp(`\\b${keyword}\\b`, "i");
    if (regex.test(cleanedSQL)) {
      throw new Error(`Unsafe SQL keyword blocked: ${keyword}`);
    }
  }

  const tableMatches = Array.from(cleanedSQL.matchAll(/\b(?:FROM|JOIN)\s+`?([a-zA-Z0-9_]+)`?/gi));
  if (!tableMatches.length || tableMatches.some((match) => !ALLOWED_TABLES.has(match[1].toLowerCase()))) {
    throw new Error("The report query used a table that is not available in this ERP");
  }
  if (companyIds.length && companyIds.some((companyId) => !cleanedSQL.includes(companyId))) {
    throw new Error("Report query did not apply the requested company scope");
  }

  if (!/\bLIMIT\b/i.test(cleanedSQL)) {
    cleanedSQL = `${cleanedSQL} LIMIT 500`;
  }

  return cleanedSQL;
}

function buildDataProfile(data: any[]) {
  if (!Array.isArray(data) || data.length === 0) {
    return { rowCount: 0, columns: [], numericColumns: [], textColumns: [], dateColumns: [], sampleRows: [] };
  }

  const columns = Object.keys(data[0]);
  const numericColumns = [];
  const textColumns = [];
  const dateColumns = [];

  for (const col of columns) {
    const values = data.map((row) => row[col]).filter((value) => value !== null && value !== undefined && value !== "");
    const numericCount = values.filter((value) => toNumber(value) !== null).length;
    const dateCount = values.filter((value) => isDateLike(value)).length;

    if (values.length > 0 && numericCount / values.length >= 0.6) {
      numericColumns.push(col);
    } else if (values.length > 0 && dateCount / values.length >= 0.6) {
      dateColumns.push(col);
    } else {
      textColumns.push(col);
    }
  }

  return { rowCount: data.length, columns, numericColumns, textColumns, dateColumns, sampleRows: data.slice(0, 25) };
}

function normalizeCharts(charts: any[]) {
  const allowedTypes = ["bar", "line", "pie", "doughnut"];
  if (!Array.isArray(charts)) return [];

  return charts
    .slice(0, 4)
    .map((chart) => {
      if (!chart || typeof chart !== "object") return null;
      const type = allowedTypes.includes(chart.type) ? chart.type : "bar";
      const labels = Array.isArray(chart.labels) ? chart.labels.slice(0, 30).map(String) : [];
      const datasets = Array.isArray(chart.datasets)
        ? chart.datasets
            .slice(0, 3)
            .map((ds: any) => ({
              label: String(ds.label || "Value"),
              data: Array.isArray(ds.data) ? ds.data.slice(0, labels.length).map((v: any) => toNumber(v) || 0) : [],
            }))
            .filter((ds: any) => ds.data.length > 0)
        : [];

      if (labels.length === 0 || datasets.length === 0) return null;
      return { title: String(chart.title || "AI Generated Chart"), type, labels, datasets };
    })
    .filter(Boolean);
}

function buildFallbackCharts(data: any[]) {
  if (!Array.isArray(data) || data.length === 0) return [];
  const columns = Object.keys(data[0]);
  const numericColumns = columns.filter((col) => data.some((row) => toNumber(row[col]) !== null));

  let labelColumn = columns.find((col) => !numericColumns.includes(col)) || columns[0];
  let valueColumn = numericColumns[0];

  if (!valueColumn) return [];

  const grouped = new Map();
  for (const row of data) {
    const label = row[labelColumn] == null || row[labelColumn] === "" ? "Blank" : String(row[labelColumn]);
    const value = toNumber(row[valueColumn]) || 0;
    grouped.set(label, (grouped.get(label) || 0) + value);
  }

  const sorted = Array.from(grouped.entries()).sort((a, b) => b[1] - a[1]).slice(0, 30);
  if (sorted.length === 0) return [];

  return [
    {
      title: `${valueColumn} by ${labelColumn}`,
      type: "bar",
      labels: sorted.map((item) => item[0]),
      datasets: [{ label: valueColumn, data: sorted.map((item) => Number(item[1].toFixed(2))) }],
    },
  ];
}

function formatAIReport(aiJson: any, fallbackText = "") {
  if (!aiJson || typeof aiJson !== "object") return fallbackText || "Analysis generated successfully.";
  const parts = [];
  if (aiJson.summary) parts.push(`Summary\n${aiJson.summary}`);
  if (Array.isArray(aiJson.keyInsights) && aiJson.keyInsights.length > 0) {
    parts.push(`Key Insights\n${aiJson.keyInsights.map((item: string, index: number) => `${index + 1}.${item}`).join("\n")}`);
  }
  if (Array.isArray(aiJson.recommendations) && aiJson.recommendations.length > 0) {
    parts.push(`Recommendations\n${aiJson.recommendations.map((item: string, index: number) => `${index + 1}.${item}`).join("\n")}`);
  }
  if (aiJson.warning) parts.push(`Note\n${aiJson.warning}`);
  return parts.join("\n\n").trim() || fallbackText || "Analysis generated successfully.";
}

// =====================================================
// NEXT.JS API ROUTE (POST)
// =====================================================
export async function POST(req: Request) {
  try {
    const actor = await requireSession(req);
    requireGlobalAdmin(actor);
    await ensureSchema();
    const body = await req.json();
    const { naturalLanguageQuery, companyIds: suppliedCompanyIds, combinedCompanies } = body;
    const companyIds = Array.isArray(suppliedCompanyIds) ? suppliedCompanyIds.map(String).filter((id) => /^[a-f0-9-]{36}$/i.test(id)).slice(0, 10) : [];

    companyIds.forEach((id) => requireCompanyAdmin(actor, id));
    if (!naturalLanguageQuery) {
      return NextResponse.json({ error: "Natural language query is required" }, { status: 400 });
    }
    if (!companyIds.length) {
      return NextResponse.json({ error: "Select a company before generating a report" }, { status: 400 });
    }

    // =====================================================
    // STEP 1: AI SQL GENERATING (SCHEMA AWARE)
    // =====================================================
    const companyScope = companyIds.length
      ? combinedCompanies
        ? `Use only these company IDs: ${companyIds.map((id) => `'${id}'`).join(', ')}. Filter every company-scoped business table with company_id IN (...) and include companies.name AS company_name in the result so the merged report is traceable.`
        : `Use only company ID '${companyIds[0]}'. Filter every company-scoped business table with company_id = '${companyIds[0]}'.`
      : 'No company scope was supplied; return an error rather than querying data.';

    const sqlGenerationPrompt = `
You are an expert MySQL database analyst for an ERP system.

Return only valid JSON. Do not return markdown or backticks.

Return format:
{
  "sql": "SELECT ..."
}

Strict SQL safety rules:
1. Only generate one SELECT query (do not use CTE/WITH queries).
2. Never generate INSERT, UPDATE, DELETE, DROP, ALTER, CREATE.
3. Use MySQL syntax ONLY. Do NOT use PostgreSQL specific functions.
4. Do not put semicolon at the end.
5. Maximum LIMIT should be 500.
6. For date analysis use MySQL functions like DATE_FORMAT().
7. USE JOINS IF NECESSARY to answer the query based on the schema provided.
8. ${companyScope}
9. Never query app_users, user_company_access, audit_log, information_schema or any unlisted table.

Database Schema Context:
${ERP_SCHEMA}

User natural language query:
${naturalLanguageQuery}
`;

    const sqlAIText = await askGemini(sqlGenerationPrompt);
    const sqlJson = extractJson(sqlAIText);
    
    const generatedSQL = validateAndCleanSQL(sqlJson.sql, companyIds);

    console.log("Generated SQL (MySQL):", generatedSQL);

    // =====================================================
    // STEP 2: MYSQL DATABASE EXECUTION
    // =====================================================
    let resultData;
    
    try {
      const [rows] = await query(generatedSQL);
      resultData = rows;
    } catch (dbErr: any) {
      console.error("Actual MySQL Error:", dbErr);
      return NextResponse.json(
        { error: `Database query failed: ${dbErr.message}`, details: dbErr.message, generatedSQL },
        { status: 500 }
      );
    }

    const rows = Array.isArray(resultData) ? resultData : [];
    console.log(`Database returned ${rows.length} rows.`);

    if (rows.length === 0) {
      return NextResponse.json({
        data: [],
        aiResult: "Query executed successfully, but no data was returned.",
        charts: [],
        generatedSQL,
      });
    }

    // =====================================================
    // STEP 3: AI ANALYSIS + CHARTS
    // =====================================================
    const dataProfile = buildDataProfile(rows);

    const analysisPrompt = `
You are an expert ERP and ecommerce sales data analyst. Produce decision-ready reporting, not just a data description.

Your job:
1. Analyze the database result.
2. Explain business patterns in simple language.
3. Create useful Chart.js chart configurations from the given data.
4. Give practical business insights based only on the provided result.
5. When data has multiple company_name values, compare companies fairly and call out the leading and lagging company.
6. Mention material data limitations when the result cannot support a conclusion.

Important rules:
- Return only valid JSON.
- No markdown, no backticks.
- Maximum 4 charts. Allowed types: bar, line, pie, doughnut.
- Maximum 30 labels in one chart.

Return JSON strictly in this structure:
{
  "summary": "simple business-friendly summary",
  "keyInsights": ["insight 1", "insight 2"],
  "recommendations": ["rec 1", "rec 2"],
  "warning": "",
  "charts": [
    {
      "title": "Chart title",
      "type": "bar",
      "labels": ["A", "B", "C"],
      "datasets": [{ "label": "Value", "data": [10, 20, 30] }]
    }
  ]
}

User question: ${naturalLanguageQuery}
Data profile: ${JSON.stringify(dataProfile, null, 2)}
Database result snippet: ${JSON.stringify(rows.slice(0, 50), null, 2)}
`;

    let aiProcessedResult = "";
    let charts = [];

    try {
      const analysisAIText = await askGemini(analysisPrompt);
      const analysisJson = extractJson(analysisAIText);

      aiProcessedResult = formatAIReport(analysisJson, analysisAIText);

      const rawCharts = Array.isArray(analysisJson.charts)
        ? analysisJson.charts
        : analysisJson.chart
        ? [analysisJson.chart]
        : [];

      charts = normalizeCharts(rawCharts);
      if (charts.length === 0) charts = buildFallbackCharts(rows);
    } catch (analysisError: any) {
      console.error("AI Analysis Parse Error:", analysisError.message);
      aiProcessedResult = "Data fetched successfully, but AI analysis failed to format.";
      charts = buildFallbackCharts(rows);
    }

    // =====================================================
    // FINAL RESPONSE
    // =====================================================
    return NextResponse.json({
      data: rows,
      aiResult: aiProcessedResult,
      charts,
      generatedSQL,
    });
  } catch (err: any) {
    if (err?.status) return apiError(err);
    console.error("Server Error:", err);
    return NextResponse.json(
      { error: err.message || "An error occurred while processing the request" },
      { status: 500 }
    );
  }
}

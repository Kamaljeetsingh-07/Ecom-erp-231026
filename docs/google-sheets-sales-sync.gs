/**
 * One-time setup. Replace the URL, company code and long random token.
 * Use the public HTTPS URL of the deployed ERP; Apps Script cannot call localhost.
 */
function setMysqlSalesSyncConfig() {
  PropertiesService.getScriptProperties().setProperties({
    ERP_SALES_SYNC_URL: 'https://your-erp-domain.com/api/sales/sync',
    ERP_COMPANY_CODE: 'PRY',
    ERP_SALES_SYNC_TOKEN: 'replace-with-the-server-sales-sync-token'
  });
}

function syncGoogleSheetToMysql() {
  const props = PropertiesService.getScriptProperties();
  const url = props.getProperty('ERP_SALES_SYNC_URL');
  const companyCode = props.getProperty('ERP_COMPANY_CODE');
  const syncToken = props.getProperty('ERP_SALES_SYNC_TOKEN');
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('DATA');
  const batchSize = 500;

  if (!url || !companyCode || !syncToken) throw new Error('Run setMysqlSalesSyncConfig() first.');
  if (!sheet) throw new Error('Sheet "DATA" was not found.');

  const rawValues = sheet.getDataRange().getValues();
  const displayValues = sheet.getDataRange().getDisplayValues();
  if (rawValues.length < 2) throw new Error('No sales data found below the header row.');

  const headers = displayValues[0].map(normalizeHeader);
  const records = [];
  for (let rowIndex = 1; rowIndex < rawValues.length; rowIndex++) {
    if (displayValues[rowIndex].every(value => String(value).trim() === '')) continue;
    const record = { order_index: rowIndex };
    headers.forEach((header, columnIndex) => {
      const raw = rawValues[rowIndex][columnIndex];
      const display = displayValues[rowIndex][columnIndex];
      if (header === 'order_date') record[header] = formatDate(raw, display);
      else if (['quantity', 'total_bill_amount', 'total_received_amount'].includes(header)) record[header] = numberValue(raw, display);
      else record[header] = cleanText(raw, display);
    });
    if (record.order_id && record.sku_code) records.push(record);
  }
  if (!records.length) throw new Error('No valid rows found: Order ID and SKU Code are mandatory.');

  // One sync ID lets the ERP remove stale rows only after every batch succeeds.
  const syncId = Utilities.getUuid().replace(/-/g, '');
  for (let start = 0; start < records.length; start += batchSize) {
    postSalesBatch(url, syncToken, {
      companyCode: companyCode,
      syncId: syncId,
      records: records.slice(start, start + batchSize),
      finalize: false
    });
  }
  const finalResponse = postSalesBatch(url, syncToken, { companyCode: companyCode, syncId: syncId, records: [], finalize: true });
  Logger.log(`Sales sync complete. ${records.length} records uploaded; ${finalResponse.data.removedStaleRows} stale rows removed.`);
}

function postSalesBatch(url, token, payload) {
  let lastError = '';
  for (let attempt = 1; attempt <= 3; attempt++) {
    const response = UrlFetchApp.fetch(url, {
      method: 'post',
      contentType: 'application/json',
      headers: { 'x-sales-sync-token': token },
      payload: JSON.stringify(payload),
      muteHttpExceptions: true
    });
    const code = response.getResponseCode();
    const body = response.getContentText();
    if (code >= 200 && code < 300) return JSON.parse(body);
    lastError = `HTTP ${code}: ${body}`;
    if (attempt < 3) Utilities.sleep(2000);
  }
  throw new Error(`Sales sync batch failed after 3 attempts. ${lastError}`);
}

function normalizeHeader(header) {
  const normalized = String(header || '').trim().toLowerCase().replace(/[\s-]+/g, '_').replace(/[^a-z0-9_]/g, '_').replace(/_+/g, '_').replace(/^_+|_+$/g, '');
  const aliases = {
    fulfilment: 'fulfillment', fulfillment: 'fulfillment', orderid: 'order_id', order_no: 'order_id', order_number: 'order_id',
    sku: 'sku_code', total_bill_amt: 'total_bill_amount', total_received_amt: 'total_received_amount'
  };
  return aliases[normalized] || normalized;
}

function cleanText(raw, display) {
  const value = raw !== '' && raw !== null && raw !== undefined ? raw : display;
  const text = String(value || '').trim();
  return text || null;
}

function numberValue(raw, display) {
  if (raw === '' || raw === null || raw === undefined) return 0;
  if (typeof raw === 'number') return raw;
  const number = Number(String(display || raw).replace(/,/g, '').replace(/[^0-9.-]/g, ''));
  return isNaN(number) ? 0 : number;
}

function formatDate(raw, display) {
  const tz = Session.getScriptTimeZone();
  if (raw instanceof Date && !isNaN(raw.getTime())) return Utilities.formatDate(raw, tz, 'yyyy-MM-dd');
  const text = String(display || raw || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const parts = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (parts) {
    const year = Number(parts[3]) < 100 ? 2000 + Number(parts[3]) : Number(parts[3]);
    return Utilities.formatDate(new Date(year, Number(parts[2]) - 1, Number(parts[1])), tz, 'yyyy-MM-dd');
  }
  const parsed = new Date(text);
  return isNaN(parsed.getTime()) ? null : Utilities.formatDate(parsed, tz, 'yyyy-MM-dd');
}

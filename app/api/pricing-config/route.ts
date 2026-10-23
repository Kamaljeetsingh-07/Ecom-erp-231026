import { logActivity } from '@/lib/activity-log';
import { apiError, requireCompany, requireSession } from '@/lib/server-auth';
import { NextResponse } from 'next/server';
import { ensureSchema, query, transaction } from '@/lib/mysql';

const asNumber = (value: unknown, field: string, { min = 0, max = 1000000 }: { min?: number; max?: number } = {}) => {
  const number = Number(value);
  if (!Number.isFinite(number) || number < min || number > max) {
    throw new Error(`${field} must be a number between ${min} and ${max}`);
  }
  return number;
};

const optionalNumber = (value: unknown, field: string, limits?: { min?: number; max?: number }) =>
  value === undefined || value === null || value === '' ? null : asNumber(value, field, limits);

/** Keep a compact, predictable policy document in the JSON column. */
function validatePricingConfig(raw: unknown) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Invalid pricing configuration');
  const config = raw as Record<string, unknown>;
  const percentage = (field: string) => asNumber(config[field], field, { max: 100 });

  const referralRules = config.referralRules === undefined ? undefined : (() => {
    if (!Array.isArray(config.referralRules) || config.referralRules.length > 100) throw new Error('Referral rules must contain at most 100 items');
    return config.referralRules.map((rule, index) => {
      if (!rule || typeof rule !== 'object') throw new Error(`Referral rule ${index + 1} is invalid`);
      const item = rule as Record<string, unknown>;
      const name = String(item.name ?? '').trim().slice(0, 100);
      const keywords = String(item.keywords ?? '').trim().slice(0, 2000);
      if (!name || !keywords) throw new Error(`Referral rule ${index + 1} needs a name and product-type keywords`);
      const minAmount = optionalNumber(item.minAmount, `Referral rule ${index + 1} minimum`);
      const maxAmount = optionalNumber(item.maxAmount, `Referral rule ${index + 1} maximum`);
      if (minAmount !== null && maxAmount !== null && minAmount > maxAmount) throw new Error(`Referral rule ${index + 1} minimum cannot exceed maximum`);
      return { name, keywords, percent: asNumber(item.percent, `Referral rule ${index + 1} percent`, { max: 100 }), minAmount: minAmount ?? undefined, maxAmount };
    });
  })();

  const closingFeeTiers = config.closingFeeTiers === undefined ? undefined : (() => {
    if (!Array.isArray(config.closingFeeTiers) || config.closingFeeTiers.length === 0 || config.closingFeeTiers.length > 50) throw new Error('Closing fee slabs must contain 1 to 50 items');
    return config.closingFeeTiers.map((tier, index) => {
      if (!tier || typeof tier !== 'object') throw new Error(`Closing fee slab ${index + 1} is invalid`);
      const item = tier as Record<string, unknown>;
      return { upTo: optionalNumber(item.upTo, `Closing fee slab ${index + 1} upper limit`), fee: asNumber(item.fee, `Closing fee slab ${index + 1} fee`) };
    });
  })();

  const weightFeeRules = config.weightFeeRules === undefined ? undefined : (() => {
    if (!Array.isArray(config.weightFeeRules) || config.weightFeeRules.length === 0 || config.weightFeeRules.length > 50) throw new Error('Weight fee slabs must contain 1 to 50 items');
    return config.weightFeeRules.map((rule, index) => {
      if (!rule || typeof rule !== 'object') throw new Error(`Weight fee slab ${index + 1} is invalid`);
      const item = rule as Record<string, unknown>;
      return {
        upTo: optionalNumber(item.upTo, `Weight fee slab ${index + 1} upper limit`),
        baseFee: asNumber(item.baseFee, `Weight fee slab ${index + 1} base fee`),
        includedWeightKg: asNumber(item.includedWeightKg, `Weight fee slab ${index + 1} included weight`),
        additionalUnitKg: asNumber(item.additionalUnitKg, `Weight fee slab ${index + 1} extra weight unit`, { min: 0.001, max: 1000000 }),
        additionalFee: asNumber(item.additionalFee, `Weight fee slab ${index + 1} extra fee`),
      };
    });
  })();

  return {
    amazonDiscount: percentage('amazonDiscount'),
    amazonMargin: percentage('amazonMargin'),
    amazonPacking: percentage('amazonPacking'),
    amazonReturn: percentage('amazonReturn'),
    amazonMarketing: percentage('amazonMarketing'),
    flipkartDiscount: percentage('flipkartDiscount'),
    flipkartMargin: percentage('flipkartMargin'),
    referralMinimumOrderValue: asNumber(config.referralMinimumOrderValue, 'Referral minimum order value'),
    referralDefaultPercent: asNumber(config.referralDefaultPercent, 'Referral default percent', { max: 100 }),
    referralRules,
    closingFeeTiers,
    weightFeeRules,
  };
}

// GET /api/pricing-config?company_id=xxx
export async function GET(request: Request) {
  try {
    const actor = await requireSession(request);
    await ensureSchema();
    const { searchParams } = new URL(request.url);
    const companyId = searchParams.get('company_id');

    if (!companyId) {
      return NextResponse.json({ error: 'Missing company_id' }, { status: 400 });
    }

    requireCompany(actor, companyId, 'company_settings');
    const [rows] = await query<any>(
      'SELECT pricing_config FROM company_settings WHERE company_id = ? LIMIT 1',
      [companyId]
    );

    if (rows.length === 0) {
      return NextResponse.json({ data: null });
    }

    let config = rows[0].pricing_config;
    // MySQL JSON column may return string or object
    if (typeof config === 'string') {
      try { config = JSON.parse(config); } catch { config = null; }
    }

    return NextResponse.json({ data: config });
  } catch (error: any) {
    if (error?.status) return apiError(error);
    console.error('[api/pricing-config] GET Error:', error);
    return NextResponse.json({ error: error.message || 'Failed to load config' }, { status: 500 });
  }
}

// POST /api/pricing-config  body: { company_id, config }
export async function POST(request: Request) {
  try {
    const actor = await requireSession(request);
    await ensureSchema();
    const body = await request.json();
    const { company_id, config } = body;

    if (!company_id || !config) {
      return NextResponse.json({ error: 'Missing company_id or config' }, { status: 400 });
    }

    requireCompany(actor, company_id, 'company_settings', true);
    let validatedConfig;
    try {
      validatedConfig = validatePricingConfig(config);
    } catch (error: any) {
      return NextResponse.json({ error: error.message || 'Invalid pricing configuration' }, { status: 400 });
    }
    const configJson = JSON.stringify(validatedConfig);

    // UPSERT: Insert or update if already exists
    await transaction(async (connection) => {
    await connection.execute(
      `INSERT INTO company_settings (company_id, pricing_config)
       VALUES (?, ?)
       ON DUPLICATE KEY UPDATE pricing_config = VALUES(pricing_config), updated_at = CURRENT_TIMESTAMP`,
      [company_id, configJson]
    );

    await logActivity(connection, actor, company_id, 'company_settings', 'update', 'Pricing policy');
    });
    return NextResponse.json({ data: validatedConfig, success: true });
  } catch (error: any) {
    if (error?.status) return apiError(error);
    console.error('[api/pricing-config] POST Error:', error);
    return NextResponse.json({ error: error.message || 'Failed to save config' }, { status: 500 });
  }
}

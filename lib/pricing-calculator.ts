export interface FlipkartPricingData {
  id: string;
  sku_code: string;
  prayag_code: string;
  color: string;
  product_type: string;
  description: string;
  prayag_mrp: number;
  purchaseCost: number;
  gstPurchase: number;
  landedCost: number;
  marginPercent: number;
  marginAmount: number;
  totalCostWithMargin: number;
  roundedSellingPrice: number;
}

export function computeFlipkartRow(
  row: any,
  globalDiscount: number = 50,
  flipkartMarginPercent: number = 20
): FlipkartPricingData {
  const prayagMrp = Number(row.prayag_mrp ?? row.current_mrp ?? 0);
  const purchaseCost = Number((prayagMrp * (1 - globalDiscount / 100)).toFixed(2));
  const gstPurchase = Number((purchaseCost * 0.18).toFixed(2));
  const landedCost = Number((purchaseCost + gstPurchase).toFixed(2));
  
  const marginAmount = Number((landedCost * (flipkartMarginPercent / 100)).toFixed(2));
  const totalCostWithMargin = Number((landedCost + marginAmount).toFixed(2));
  const roundedSellingPrice = roundToSellingPrice(totalCostWithMargin);

  return {
    id: row.id,
    sku_code: row.sku_code,
    prayag_code: row.prayag_code || '—',
    color: row.color || '—',
    product_type: row.product_type || '—',
    description: row.description || '—',
    prayag_mrp: prayagMrp,
    purchaseCost,
    gstPurchase,
    landedCost,
    marginPercent: flipkartMarginPercent,
    marginAmount,
    totalCostWithMargin,
    roundedSellingPrice,
  };
}

export interface SkuPricingData {
  id: string;
  sku_code: string;
  prayag_code: string;
  color: string;
  product_type: string;
  product_series: string;
  product_segment: string;
  description: string;
  prayag_mrp: number;
  weight_kg: number;
  purchase_discount: number;

  // --- Calculated Cost Columns ---
  purchaseCost: number;
  referralFees: number;
  closingFees: number;
  weightFees: number;
  sumOfCost: number;
  margin: number;
  packing: number;
  returnCost: number;
  marketingCost: number;
  purchaseCostPlusMargin: number; // Column S: Purchase Cost + Margin + Overheads

  // --- Calculated GST Breakdown (18% each) ---
  gstPurchaseCost: number;
  gstMargin: number;
  gstPacking: number;
  gstReturn: number;
  gstMarketing: number;
  gstReferral: number;
  gstClosing: number;
  gstWeight: number;
  totalInputGst: number; // Column AC: Input GST

  // --- Final Outputs ---
  sumOfBoth: number; // Column AE: Sum of S + AC
  roundedSellingPrice: number; // Column AF: Round of Selling Price
}

export type ReferralFeeRule = {
  name: string;
  /** Comma-separated product-type terms. The first matching rule wins. */
  keywords: string;
  percent: number;
  minAmount?: number;
  maxAmount?: number | null;
};

export type ClosingFeeTier = { upTo: number | null; fee: number };

/**
 * A weight rule can either be a flat fee (additionalFee = 0), or add a fee for
 * each started `additionalUnitKg` after `includedWeightKg`.
 */
export type WeightFeeRule = {
  upTo: number | null;
  baseFee: number;
  includedWeightKg: number;
  additionalUnitKg: number;
  additionalFee: number;
};

const DEFAULT_REFERRAL_RULES: ReferralFeeRule[] = [
  { name: 'Standard fittings', keywords: 'bib cock, pillar cock, health faucet, connection pipe, angle cock, overhead shower, pressmatic taps, bottle trap, waste coupling, sink cock, sink mixer, wall mixer, stop cock, basin mixer, towel rail, washing machine tap, towel ring, floor trap, hand shower', percent: 12 },
  { name: 'Accessories', keywords: 'waste pipe, jet spray, soap dispenser, connection tube, towel rack, peg set, robe hook, push cock', percent: 13.5 },
  { name: 'Low-fee category', keywords: 'cistern, tefflon tape, sink, seat cover, cleaner', percent: 8 },
  { name: 'Cabinet & shelf', keywords: 'cabinet, shelf', percent: 13 },
  { name: 'Premium accessories', keywords: 'toilet paper holder, soap dish', percent: 18 },
  { name: 'Brush holder', keywords: 'brush holder', percent: 15 },
  { name: 'Ball cock & garden pipe', keywords: 'ball cock, garden pipe', percent: 10 },
  { name: 'Geyser up to ₹5,000', keywords: 'geyser', percent: 8, maxAmount: 5000 },
  { name: 'Geyser above ₹5,000', keywords: 'geyser', percent: 9, minAmount: 5000.01 },
];

const DEFAULT_CLOSING_FEE_TIERS: ClosingFeeTier[] = [
  { upTo: 300, fee: 2 },
  { upTo: 500, fee: 23 },
  { upTo: 1000, fee: 48 },
  { upTo: null, fee: 79 },
];

const DEFAULT_WEIGHT_FEE_RULES: WeightFeeRule[] = [
  { upTo: 0.5, baseFee: 55, includedWeightKg: 0.5, additionalUnitKg: 1, additionalFee: 0 },
  { upTo: 1, baseFee: 75, includedWeightKg: 1, additionalUnitKg: 1, additionalFee: 0 },
  { upTo: 2, baseFee: 112, includedWeightKg: 2, additionalUnitKg: 1, additionalFee: 0 },
  { upTo: 5, baseFee: 112, includedWeightKg: 2, additionalUnitKg: 1, additionalFee: 34 },
  { upTo: null, baseFee: 214, includedWeightKg: 5, additionalUnitKg: 1, additionalFee: 18 },
];

export interface AmazonFeeConfig {
  referralMinimumOrderValue?: number;
  referralDefaultPercent?: number;
  referralRules?: ReferralFeeRule[];
  closingFeeTiers?: ClosingFeeTier[];
  weightFeeRules?: WeightFeeRule[];
}

export const DEFAULT_AMAZON_FEE_CONFIG: Required<AmazonFeeConfig> = {
  referralMinimumOrderValue: 1000,
  referralDefaultPercent: 12,
  referralRules: DEFAULT_REFERRAL_RULES,
  closingFeeTiers: DEFAULT_CLOSING_FEE_TIERS,
  weightFeeRules: DEFAULT_WEIGHT_FEE_RULES,
};

/** Return a fresh copy so UI edits never mutate the defaults shared by calculations. */
export function createDefaultAmazonFeeConfig(): Required<AmazonFeeConfig> {
  return JSON.parse(JSON.stringify(DEFAULT_AMAZON_FEE_CONFIG));
}

function numberOr(value: unknown, fallback: number) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function configuredFeeConfig(config: AmazonFeeConfig = {}): Required<AmazonFeeConfig> {
  const defaults = createDefaultAmazonFeeConfig();
  return {
    referralMinimumOrderValue: Math.max(0, numberOr(config.referralMinimumOrderValue, defaults.referralMinimumOrderValue)),
    referralDefaultPercent: Math.max(0, numberOr(config.referralDefaultPercent, defaults.referralDefaultPercent)),
    referralRules: Array.isArray(config.referralRules) ? config.referralRules : defaults.referralRules,
    closingFeeTiers: Array.isArray(config.closingFeeTiers) ? config.closingFeeTiers : defaults.closingFeeTiers,
    weightFeeRules: Array.isArray(config.weightFeeRules) ? config.weightFeeRules : defaults.weightFeeRules,
  };
}

// 1. Referral fee — category and percentage rules are configured by the admin.
export function getAmazonReferralFee(productType: string, purchaseCost: number, config: AmazonFeeConfig = {}): number {
  const policy = configuredFeeConfig(config);
  const cost = Math.max(0, numberOr(purchaseCost, 0));
  if (cost <= policy.referralMinimumOrderValue) return 0;

  const type = (productType || '').trim().toLowerCase();
  const matchingRule = policy.referralRules.find((rule) => {
    const terms = String(rule.keywords || '').split(',').map((term) => term.trim().toLowerCase()).filter(Boolean);
    const min = numberOr(rule.minAmount, 0);
    const max = rule.maxAmount == null ? Infinity : numberOr(rule.maxAmount, Infinity);
    return terms.some((term) => type.includes(term)) && cost >= min && cost <= max;
  });

  return cost * (numberOr(matchingRule?.percent, policy.referralDefaultPercent) / 100);
}

// 2. Closing fee — first tier whose upper limit includes the order value applies.
export function getAmazonClosingFee(purchaseCost: number, config: AmazonFeeConfig = {}): number {
  const tiers = configuredFeeConfig(config).closingFeeTiers;
  const cost = Math.max(0, numberOr(purchaseCost, 0));
  const tier = tiers.find((item) => item.upTo == null || cost <= numberOr(item.upTo, Infinity));
  return Math.max(0, numberOr(tier?.fee, 0));
}

// 3. Weight handling fee — selectable flat or per-started-kg bands.
export function getAmazonWeightFee(weightKg: number, config: AmazonFeeConfig = {}): number {
  const rules = configuredFeeConfig(config).weightFeeRules;
  const weight = Math.max(0.05, numberOr(weightKg, 0.5));
  const rule = rules.find((item) => item.upTo == null || weight <= numberOr(item.upTo, Infinity));
  if (!rule) return 0;
  const baseFee = Math.max(0, numberOr(rule.baseFee, 0));
  const additionalFee = Math.max(0, numberOr(rule.additionalFee, 0));
  const unit = Math.max(0.001, numberOr(rule.additionalUnitKg, 1));
  const included = Math.max(0, numberOr(rule.includedWeightKg, 0));
  return baseFee + Math.ceil(Math.max(0, weight - included) / unit) * additionalFee;
}

// 4. Psychological Rounding (Ends with 9 or 0, like ₹269, ₹339, ₹849)
export function roundToSellingPrice(val: number): number {
  const rounded = Math.round(val);
  const remainder = rounded % 10;
  if (remainder === 9) return rounded;
  if (remainder <= 4) return rounded - remainder - 1; // 271 -> 269
  return rounded + (9 - remainder); // 275 -> 279
}

// 5. Complete Engine Row Compute
export interface AmazonPricingConfig {
  marginPercent?: number;
  packingPercent?: number;
  returnPercent?: number;
  marketingPercent?: number;
  referralMinimumOrderValue?: number;
  referralDefaultPercent?: number;
  referralRules?: ReferralFeeRule[];
  closingFeeTiers?: ClosingFeeTier[];
  weightFeeRules?: WeightFeeRule[];
}

export function computeAmazonRow(
  row: any,
  globalDiscount: number = 50,
  config: AmazonPricingConfig = {}
): SkuPricingData {
  const {
    marginPercent = 20,
    packingPercent = 6,
    returnPercent = 18.9,
    marketingPercent = 14.5,
  } = config;

  const prayagMrp = Number(row.prayag_mrp ?? row.current_mrp ?? 0);
  const weightKg = Number(row.weight_kg) > 0 ? Number(row.weight_kg) : 0.5;
  const discount = Number(row.purchase_discount ?? globalDiscount ?? 50);

  // Column J: Purchase Cost
  const purchaseCost = Number((prayagMrp * (1 - discount / 100)).toFixed(2));

  // Column K, L, M
  const referralFees = Number(getAmazonReferralFee(row.product_type || '', purchaseCost, config).toFixed(2));
  const closingFees = Number(getAmazonClosingFee(purchaseCost, config).toFixed(2));
  const weightFees = Number(getAmazonWeightFee(weightKg, config).toFixed(2));

  // Column N: Sum of Cost = J + K + L + M
  const sumOfCost = Number((purchaseCost + referralFees + closingFees + weightFees).toFixed(2));

  // Column O, P, Q, R (Percentages on Purchase Cost J) — NOW CONFIGURABLE
  const margin = Number((purchaseCost * (marginPercent / 100)).toFixed(2));
  const packing = Number((packingPercent).toFixed(2));
  const returnCost = Number((purchaseCost * (returnPercent / 100)).toFixed(2));
  const marketingCost = Number((purchaseCost * (marketingPercent / 100)).toFixed(2));

  // Column S: Purchase Cost + Margin + Overheads = J + O + P + Q + R
  const purchaseCostPlusMargin = Number((purchaseCost + referralFees + closingFees + weightFees + margin + packing + returnCost + marketingCost).toFixed(2));

  // --- GST Columns (18% on each component) ---
  const gstRate = 0.18;
  const gstPurchaseCost = Number((purchaseCost * gstRate).toFixed(2)); // Col U
  const gstMargin = Number((margin * gstRate).toFixed(2));             // Col V
  const gstPacking = Number((packing * gstRate).toFixed(2));           // Col W
  const gstReturn = Number((returnCost * gstRate).toFixed(2));         // Col X
  const gstMarketing = Number((marketingCost * gstRate).toFixed(2));   // Col Y
  const gstReferral = Number((referralFees * gstRate).toFixed(2));     // Col Z
  const gstClosing = Number((closingFees * gstRate).toFixed(2));       // Col AA
  const gstWeight = Number((weightFees * gstRate).toFixed(2));         // Col AB

  // Column AC: Total Input GST
  const totalInputGst = Number(
    (gstPurchaseCost + gstMargin + gstPacking + gstReturn + gstMarketing + gstReferral + gstClosing + gstWeight).toFixed(2)
  );

  // Column AE: Sum of both S + AC
  const sumOfBoth = Number((purchaseCostPlusMargin + totalInputGst).toFixed(2));

  // Column AF: Round of Selling Price
  const roundedSellingPrice = roundToSellingPrice(sumOfBoth);

  return {
    id: row.id,
    sku_code: row.sku_code,
    prayag_code: row.prayag_code || '—',
    color: row.color || '—',
    product_type: row.product_type || '—',
    product_series: row.product_series || '—',
    product_segment: row.product_segment || '—',
    description: row.description || '—',
    prayag_mrp: prayagMrp,
    weight_kg: weightKg,
    purchase_discount: discount,
    purchaseCost,
    referralFees,
    closingFees,
    weightFees,
    sumOfCost,
    margin,
    packing,
    returnCost,
    marketingCost,
    purchaseCostPlusMargin,
    gstPurchaseCost,
    gstMargin,
    gstPacking,
    gstReturn,
    gstMarketing,
    gstReferral,
    gstClosing,
    gstWeight,
    totalInputGst,
    sumOfBoth,
    roundedSellingPrice,
  };
}

type SupabaseLikeError = { message: string };

class QueryBuilder {
  private filters: Array<{ column: string; operator: 'eq' | 'is'; value: unknown }> = [];
  private orderBy: { column: string; ascending: boolean } | null = null;
  private limitValue: number | null = null;
  private columns = '*';
  private singleMode = false;
  private maybeSingleMode = false;
  private countRequested = false;
  private operation: 'select' | 'insert' | 'update' | 'delete' = 'select';
  private values: Record<string, unknown> | null = null;

  private keepaliveRequest = false;

  constructor(private table: string) {}

  keepalive() {
    this.keepaliveRequest = true;
    return this;
  }

  select(columns = '*', options?: { count?: string; head?: boolean }) {
    this.columns = columns;
    this.countRequested = options?.count === 'exact';
    return this;
  }

  eq(column: string, value: unknown) {
    this.filters.push({ column, operator: 'eq', value });
    return this;
  }

  is(column: string, value: unknown) {
    this.filters.push({ column, operator: 'is', value });
    return this;
  }

  order(column: string, options?: { ascending?: boolean }) {
    this.orderBy = { column, ascending: options?.ascending !== false };
    return this;
  }

  limit(value: number) {
    this.limitValue = value;
    return this;
  }

  insert(values: Record<string, unknown>) {
    this.operation = 'insert';
    this.values = values;
    return this;
  }

  update(values: Record<string, unknown>) {
    this.operation = 'update';
    this.values = values;
    return this;
  }

  delete() {
    this.operation = 'delete';
    return this;
  }

  single() {
    this.singleMode = true;
    return this;
  }

  maybeSingle() {
    this.maybeSingleMode = true;
    return this;
  }

  async execute() {
    const body = JSON.stringify({
      table: this.table, operation: this.operation, columns: this.columns,
      values: this.values, filters: this.filters, order: this.orderBy,
      limit: this.limitValue, single: this.singleMode, maybeSingle: this.maybeSingleMode,
    });
    const response = await fetch('/api/db', {
      method: 'POST',
      // Browsers reject keepalive bodies over 64 KiB. Large drafts still save normally.
      keepalive: this.keepaliveRequest && new TextEncoder().encode(body).byteLength < 60000,
      headers: { 'Content-Type': 'application/json' },
      body,
    });

    const result = await response.json();
    if (!response.ok || result.error) {
      return { data: null, error: { message: result.error || 'Database request failed' } as SupabaseLikeError, count: null };
    }

    return { data: result.data, error: null, count: this.countRequested && Array.isArray(result.data) ? result.data.length : null };
  }

  then<TResult1 = any, TResult2 = never>(
    onFulfilled?: ((value: { data: any; error: SupabaseLikeError | null; count: number | null }) => TResult1 | PromiseLike<TResult1>) | null,
    onRejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ) {
    return this.execute().then(onFulfilled, onRejected);
  }
}

class AuthController {
  private listeners = new Set<(event: string, session: any) => void>();

  private emit(event: string, session: any) {
    this.listeners.forEach((listener) => listener(event, session));
  }

  async getSession() {
    if (typeof window !== 'undefined') window.localStorage.removeItem('erp_local_session');
    const response = await fetch('/api/auth', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ operation: 'getSession' }), cache: 'no-store' });
    const result = await response.json();
    return { data: { session: response.ok ? result.session : null }, error: null };
  }

  async signInWithPassword({ email, password }: { email: string; password: string }) {
    const response = await fetch('/api/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ operation: 'signIn', email, password }),
    });
    const result = await response.json();
    if (!response.ok || result.error) {
      return { data: { user: null }, error: { message: result.error || 'Login failed' } as SupabaseLikeError };
    }
    this.emit('SIGNED_IN', result.session);
    return { data: { user: result.user }, error: null };
  }

  async signUp({ email, password, fullName }: { email: string; password: string; fullName?: string }) {
    const response = await fetch('/api/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ operation: 'signUp', email, password, fullName }),
    });
    const result = await response.json();
    if (!response.ok || result.error) {
      return { data: { user: null }, error: { message: result.error || 'Sign up failed' } as SupabaseLikeError };
    }
    this.emit('SIGNED_IN', result.session);
    return { data: { user: result.user }, error: null };
  }

  async signOut() {
    const response = await fetch('/api/auth', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ operation: 'signOut' }) });
    if (!response.ok) return { error: { message: 'Sign out failed. Please retry.' } };
    if (typeof window !== 'undefined') window.localStorage.removeItem('erp_local_session');
    this.emit('SIGNED_OUT', null);
    return { error: null };
  }

  onAuthStateChange(callback: (event: string, session: any) => void) {
    this.listeners.add(callback);
    return { data: { subscription: { unsubscribe: () => this.listeners.delete(callback) } } };
  }
}

class StorageBucket {
  constructor(private bucket: string) {}

  async upload(path: string, file: File, options?: { cacheControl?: string; upsert?: boolean }) {
    const formData = new FormData();
    formData.append('path', path);
    formData.append('file', file);
    const response = await fetch('/api/storage', {
      method: 'POST',
      body: formData,
    });
    const result = await response.json();
    return { data: result.data, error: response.ok ? null : { message: result.error || 'Upload failed' } };
  }

  async remove(paths: string[]) {
    const response = await fetch('/api/storage', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ paths }),
    });
    const result = await response.json();
    return { data: result.data, error: response.ok ? null : { message: result.error || 'Delete failed' } };
  }

  getPublicUrl(path: string) {
    // Agar path me already /uploads/ ya uploads/ hai toh strip karein
    const cleanPath = path.replace(/^\/?(uploads\/)?/, '');
    return { data: { publicUrl: `/uploads/${cleanPath}` } };
  }
}


class LocalSupabaseClient {
  auth = new AuthController();
  storage = { from: (bucket: string) => new StorageBucket(bucket) };

  from(table: string) {
    return new QueryBuilder(table);
  }
}

export const supabase = new LocalSupabaseClient();

export type Company = {
  id: string;
  name: string;
  code: string;
};

export type CompanySettings = {
  company_id: string;
  pricing_config: {
    amazonDiscount: number;
    amazonMargin: number;
    amazonPacking: number;
    amazonReturn: number;
    amazonMarketing: number;
    flipkartDiscount: number;
    flipkartMargin: number;
    referralMinimumOrderValue: number;
    referralDefaultPercent: number;
    referralRules: Array<{
      name: string;
      keywords: string;
      percent: number;
      minAmount?: number;
      maxAmount?: number | null;
    }>;
    closingFeeTiers: Array<{ upTo: number | null; fee: number }>;
    weightFeeRules: Array<{
      upTo: number | null;
      baseFee: number;
      includedWeightKg: number;
      additionalUnitKg: number;
      additionalFee: number;
    }>;
  } | null;
  updated_at: string;
};

// Flexible role type — allow arbitrary role strings (e.g. 'manager', 'data_viewer')
export type UserRole = string;

export type UserAccess = {
  user_id: string;
  company_id: string;
  company_name: string;
  company_code: string;
  role: UserRole;
  can_switch_company: boolean;
};

export type Sku = {
  id: string;
  company_id: string;
  sku_code: string;
  prayag_code: string | null;
  description: string | null;
  color: string | null;
  product_type: string | null;
  sub_type: string | null;
  product_series: string | null;
  product_segment: string | null;
  current_mrp: number | null;
  current_selling_price: number | null;
  is_enabled: boolean;
  amazon_status?: 'active' | 'inactive' | 'unknown';
  flipkart_status?: 'active' | 'inactive' | 'unknown';
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type PriceHistory = {
  id: string;
  sku_id: string;
  company_id: string;
  price_type: 'MRP' | 'Selling Price';
  price_value: number;
  effective_from: string;
  effective_to: string | null;
  changed_by: string | null;
  changed_on: string;
};

export type Vendor = {
  id: string;
  company_id: string;
  name: string;
  address: string | null;
  phone: string | null;
  gstin: string | null;
};

export type Party = {
  id: string;
  company_id: string;
  name: string;
  contact_person: string | null;
  phone: string | null;
  email: string | null;
  gstin: string | null;
  address: string | null;
  opening_balance: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type PaymentReceipt = {
  id: string;
  company_id: string;
  party_id: string;
  receipt_date: string;
  receipt_number: string;
  invoice_number: string | null;
  amount: number;
  payment_method: string;
  reference_number: string | null;
  notes: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type StockRequirement = { id: string; company_id: string; vendor_id: string | null; requirement_number: string; requirement_date: string; notes: string | null; created_by: string | null; created_at: string; updated_at: string; };
export type StockRequirementLine = { id: string; company_id: string; requirement_id: string; sku_id: string; sku_code: string; stock_on_hand: number; required_quantity: number; notes: string | null; };
export type ProcurementOrder = { id: string; company_id: string; requirement_id: string; vendor_id: string | null; order_number: string; order_date: string; notes: string | null; };
export type ProcurementDocument = { id: string; company_id: string; requirement_id: string; document_type: 'pi' | 'sales_invoice'; document_number: string; document_date: string; linked_order_ids: string[] | string | null; amount: number | null; notes: string | null; };
export type MaterialReceipt = { id: string; company_id: string; requirement_id: string; receipt_number: string | null; received_date: string; notes: string | null; };
export type MaterialReceiptLine = { id: string; company_id: string; receipt_id: string; requirement_line_id: string; received_quantity: number; notes: string | null; };

export type PurchaseItem = {
  id: string;
  company_id: string;
  item_code: string;
  hsn_code: string | null;
  description: string | null;
  color: string | null;
  default_mrp: number | null;
};

export type PurchaseEntry = {
  id: string;
  company_id: string;
  purchase_date: string;
  invoice_number: string;
  vendor_id: string;
  purchase_item_id: string;
  quantity: number;
  mrp: number;
  purchase_rate: number;
  basic_value: number;
  insurance_rate: number;
  insurance_amount: number;
  other_charges: number;
  cash_discount: number;
  taxable_value: number;
  tax_rate: number;
  tax_amount: number;
  grand_total: number;
  created_by: string | null;
  created_at: string;
};

export type VendorPayment = {
  id: string;
  company_id: string;
  vendor_id: string;
  payment_date: string;
  invoice_number: string | null;
  invoice_date: string | null;
  amount: number;
  payment_method: string;
  reference_number: string | null;
  notes: string | null;
  created_by: string | null;
  created_at: string;
};

export type VendorOpeningBalance = {
  id: string;
  company_id: string;
  vendor_id: string;
  opening_date: string;
  amount: number;
  balance_type: 'payable' | 'advance';
  notes: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type VendorDebitNote = {
  id: string;
  company_id: string;
  vendor_id: string;
  debit_note_date: string;
  debit_note_number: string;
  invoice_number: string | null;
  invoice_date: string | null;
  amount: number;
  reason: string | null;
  status: string;
  created_by: string | null;
  created_at: string;
};

export type VendorCreditNote = {
  id: string;
  company_id: string;
  vendor_id: string;
  debit_note_id: string | null;
  credit_note_date: string;
  credit_note_number: string;
  invoice_number: string | null;
  invoice_date: string | null;
  amount: number;
  refund_received: boolean | number;
  refund_date: string | null;
  notes: string | null;
  created_by: string | null;
  created_at: string;
};

export type SalesOrder = {
  id: string;
  company_id: string;
  order_index: number | null;
  platform: string | null;
  order_id: string;
  order_date: string | null;
  order_status: string | null;
  fulfillment: string | null;
  sku_code: string;
  product_name: string | null;
  quantity: number;
  total_bill_amount: number;
  total_received_amount: number;
  state: string | null;
  product_type: string | null;
  product_segment: string | null;
  synced_at: string;
  created_at: string;
  updated_at: string;
};

export type CmsContent = {
  id: string;
  sku_id: string;
  company_id: string;
  platform: string;
  content: Record<string, string>;
  updated_by: string | null;
  updated_at: string;
};

export type CmsReview = {
  id: string;
  sku_id: string;
  company_id: string;
  platform: string;
  approval_status: 'pending' | 'approved' | 'disapproved';
  approval_remarks: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
};



export type ImageRecord = {
  id: string;
  sku_id: string;
  company_id: string;
  platform: 'amazon' |'a_amazon' | 'content' | 'aimage_content' |'raw_photo';
  storage_path: string;
  file_name: string | null;
  file_size: number | null;
  mime_type: string | null;
  sort_order: number;
  uploaded_by: string | null;
  uploaded_at: string;
  approval_status: 'pending' | 'approved' | 'disapproved';
  approval_remarks: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  image_content?: string | null;
  aimage_content?: string | null;
};

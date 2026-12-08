import { getDb, type Db } from "@/server/db/connection";
import { newId } from "@/server/db/ids";
import { nowIso } from "@/lib/date";
import type { DiscountType } from "@/domain/document-math";

export interface TaxRateRow {
  id: string;
  organization_id: string;
  name: string;
  rate_bps: number;
  is_default: number;
  is_active: number;
  created_at: string;
}

export interface InvoiceSettingsRow {
  id: string;
  organization_id: string;
  default_terms: string | null;
  payment_instructions: string | null;
  default_due_days: number;
  default_quotation_validity_days: number;
  default_tax_rate_id: string | null;
  updated_at: string;
}

export interface SequenceRow {
  id: string;
  organization_id: string;
  sequence_key: string;
  prefix: string;
  next_number: number;
  padding: number;
  updated_at: string;
}

export interface DocumentItemRow {
  id: string;
  product_service_id: string | null;
  description: string;
  quantity_milli: number;
  unit_price_minor: number;
  discount_type: DiscountType;
  discount_value: number;
  discount_minor: number;
  tax_rate_id: string | null;
  tax_name: string | null;
  tax_rate_bps: number;
  tax_minor: number;
  line_total_minor: number;
  sort_order: number;
}

export interface QuotationRow {
  id: string;
  organization_id: string;
  customer_id: string;
  quotation_number: string;
  status: string;
  issue_date: string;
  expiry_date: string | null;
  currency: string;
  notes: string | null;
  terms: string | null;
  subtotal_minor: number;
  line_discount_minor: number;
  discount_type: DiscountType;
  discount_value: number;
  discount_minor: number;
  tax_minor: number;
  total_minor: number;
  source_deal_id: string | null;
  converted_invoice_id: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface QuotationItemRow extends DocumentItemRow {
  quotation_id: string;
}

export interface InvoiceRow {
  id: string;
  organization_id: string;
  customer_id: string;
  invoice_number: string;
  status: string;
  issue_date: string;
  due_date: string | null;
  currency: string;
  notes: string | null;
  payment_instructions: string | null;
  terms: string | null;
  subtotal_minor: number;
  line_discount_minor: number;
  discount_type: DiscountType;
  discount_value: number;
  discount_minor: number;
  tax_minor: number;
  total_minor: number;
  paid_minor: number;
  balance_minor: number;
  source_quotation_id: string | null;
  source_deal_id: string | null;
  issued_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface InvoiceItemRow extends DocumentItemRow {
  invoice_id: string;
}

export interface PaymentRow {
  id: string;
  organization_id: string;
  invoice_id: string;
  payment_date: string;
  amount_minor: number;
  currency: string;
  method: string;
  reference: string | null;
  notes: string | null;
  status: string;
  voided_at: string | null;
  void_reason: string | null;
  created_by: string | null;
  created_at: string;
}

export interface InvoiceStatusHistoryRow {
  id: string;
  organization_id: string;
  invoice_id: string;
  from_status: string | null;
  to_status: string;
  note: string | null;
  changed_by: string | null;
  created_at: string;
}

/* -------------------------------- tax rates ------------------------------ */

export function listTaxRates(organizationId: string, db: Db = getDb()): TaxRateRow[] {
  return db
    .prepare(
      "SELECT * FROM tax_rates WHERE organization_id = ? AND is_active = 1 ORDER BY name",
    )
    .all(organizationId) as TaxRateRow[];
}

export function createTaxRate(
  organizationId: string,
  input: { name: string; rateBps: number; isDefault?: boolean },
  db: Db = getDb(),
): TaxRateRow {
  const rate: TaxRateRow = {
    id: newId("tax"),
    organization_id: organizationId,
    name: input.name.trim(),
    rate_bps: input.rateBps,
    is_default: input.isDefault ? 1 : 0,
    is_active: 1,
    created_at: nowIso(),
  };
  db.prepare(
    `INSERT INTO tax_rates (id, organization_id, name, rate_bps, is_default, is_active, created_at)
     VALUES (@id, @organization_id, @name, @rate_bps, @is_default, @is_active, @created_at)`,
  ).run(rate);
  return rate;
}

export function getTaxRate(
  organizationId: string,
  id: string,
  db: Db = getDb(),
): TaxRateRow | null {
  return (
    (db
      .prepare("SELECT * FROM tax_rates WHERE organization_id = ? AND id = ?")
      .get(organizationId, id) as TaxRateRow | undefined) ?? null
  );
}

/* --------------------------- settings & sequences ------------------------ */

export function getInvoiceSettings(
  organizationId: string,
  db: Db = getDb(),
): InvoiceSettingsRow | null {
  return (
    (db
      .prepare("SELECT * FROM invoice_settings WHERE organization_id = ?")
      .get(organizationId) as InvoiceSettingsRow | undefined) ?? null
  );
}

export function upsertInvoiceSettings(
  organizationId: string,
  input: {
    defaultTerms?: string | null;
    paymentInstructions?: string | null;
    defaultDueDays: number;
    defaultQuotationValidityDays: number;
    defaultTaxRateId?: string | null;
  },
  db: Db = getDb(),
): void {
  db.prepare(
    `INSERT INTO invoice_settings
       (id, organization_id, default_terms, payment_instructions, default_due_days,
        default_quotation_validity_days, default_tax_rate_id, updated_at)
     VALUES (@id, @organization_id, @default_terms, @payment_instructions, @default_due_days,
             @default_quotation_validity_days, @default_tax_rate_id, @updated_at)
     ON CONFLICT (organization_id) DO UPDATE SET
       default_terms = excluded.default_terms,
       payment_instructions = excluded.payment_instructions,
       default_due_days = excluded.default_due_days,
       default_quotation_validity_days = excluded.default_quotation_validity_days,
       default_tax_rate_id = excluded.default_tax_rate_id,
       updated_at = excluded.updated_at`,
  ).run({
    id: newId("iset"),
    organization_id: organizationId,
    default_terms: input.defaultTerms ?? null,
    payment_instructions: input.paymentInstructions ?? null,
    default_due_days: input.defaultDueDays,
    default_quotation_validity_days: input.defaultQuotationValidityDays,
    default_tax_rate_id: input.defaultTaxRateId ?? null,
    updated_at: nowIso(),
  });
}

export function getSequence(
  organizationId: string,
  sequenceKey: "invoice" | "quotation",
  db: Db = getDb(),
): SequenceRow | null {
  return (
    (db
      .prepare(
        "SELECT * FROM invoice_sequences WHERE organization_id = ? AND sequence_key = ?",
      )
      .get(organizationId, sequenceKey) as SequenceRow | undefined) ?? null
  );
}

export function upsertSequence(
  organizationId: string,
  sequenceKey: "invoice" | "quotation",
  input: { prefix: string; nextNumber: number; padding: number },
  db: Db = getDb(),
): void {
  db.prepare(
    `INSERT INTO invoice_sequences
       (id, organization_id, sequence_key, prefix, next_number, padding, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (organization_id, sequence_key) DO UPDATE SET
       prefix = excluded.prefix,
       next_number = excluded.next_number,
       padding = excluded.padding,
       updated_at = excluded.updated_at`,
  ).run(
    newId("seq"),
    organizationId,
    sequenceKey,
    input.prefix,
    input.nextNumber,
    input.padding,
    nowIso(),
  );
}

/* -------------------------------- quotations ----------------------------- */

export function insertQuotation(
  quotation: Omit<QuotationRow, "id" | "created_at" | "updated_at">,
  db: Db = getDb(),
): QuotationRow {
  const timestamp = nowIso();
  const row: QuotationRow = {
    ...quotation,
    id: newId("quo"),
    created_at: timestamp,
    updated_at: timestamp,
  };
  db.prepare(
    `INSERT INTO quotations
       (id, organization_id, customer_id, quotation_number, status, issue_date, expiry_date,
        currency, notes, terms, subtotal_minor, line_discount_minor, discount_type, discount_value,
        discount_minor, tax_minor, total_minor, source_deal_id, converted_invoice_id, created_by,
        created_at, updated_at)
     VALUES (@id, @organization_id, @customer_id, @quotation_number, @status, @issue_date, @expiry_date,
             @currency, @notes, @terms, @subtotal_minor, @line_discount_minor, @discount_type, @discount_value,
             @discount_minor, @tax_minor, @total_minor, @source_deal_id, @converted_invoice_id, @created_by,
             @created_at, @updated_at)`,
  ).run(row);
  return row;
}

export function updateQuotation(
  organizationId: string,
  id: string,
  patch: Partial<QuotationRow>,
  db: Db = getDb(),
): void {
  const keys = Object.keys(patch).filter((key) => key !== "id" && key !== "organization_id");
  if (keys.length === 0) return;
  const assignments = keys.map((key) => `${key} = @${key}`).join(", ");
  db.prepare(
    `UPDATE quotations SET ${assignments}, updated_at = @updated_at
     WHERE organization_id = @organization_id AND id = @id`,
  ).run({
    ...patch,
    id,
    organization_id: organizationId,
    updated_at: nowIso(),
  });
}

export function getQuotation(
  organizationId: string,
  id: string,
  db: Db = getDb(),
): QuotationRow | null {
  return (
    (db
      .prepare("SELECT * FROM quotations WHERE organization_id = ? AND id = ?")
      .get(organizationId, id) as QuotationRow | undefined) ?? null
  );
}

export function listQuotations(
  organizationId: string,
  filters: { status?: string; customerId?: string; search?: string } = {},
  db: Db = getDb(),
): QuotationRow[] {
  const params: unknown[] = [organizationId];
  let sql = "SELECT * FROM quotations WHERE organization_id = ?";
  if (filters.status) {
    sql += " AND status = ?";
    params.push(filters.status);
  }
  if (filters.customerId) {
    sql += " AND customer_id = ?";
    params.push(filters.customerId);
  }
  if (filters.search?.trim()) {
    sql += " AND quotation_number LIKE ?";
    params.push(`%${filters.search.trim()}%`);
  }
  sql += " ORDER BY issue_date DESC, created_at DESC";
  return db.prepare(sql).all(...params) as QuotationRow[];
}

export function listQuotationItems(quotationId: string, db: Db = getDb()): QuotationItemRow[] {
  return db
    .prepare("SELECT * FROM quotation_items WHERE quotation_id = ? ORDER BY sort_order")
    .all(quotationId) as QuotationItemRow[];
}

export function replaceQuotationItems(
  quotationId: string,
  items: Omit<QuotationItemRow, "id" | "quotation_id">[],
  db: Db = getDb(),
): void {
  db.prepare("DELETE FROM quotation_items WHERE quotation_id = ?").run(quotationId);
  const insert = db.prepare(
    `INSERT INTO quotation_items
       (id, quotation_id, product_service_id, description, quantity_milli, unit_price_minor,
        discount_type, discount_value, discount_minor, tax_rate_id, tax_name, tax_rate_bps,
        tax_minor, line_total_minor, sort_order)
     VALUES (@id, @quotation_id, @product_service_id, @description, @quantity_milli, @unit_price_minor,
             @discount_type, @discount_value, @discount_minor, @tax_rate_id, @tax_name, @tax_rate_bps,
             @tax_minor, @line_total_minor, @sort_order)`,
  );
  items.forEach((item, index) => {
    insert.run({
      ...item,
      id: newId("qit"),
      quotation_id: quotationId,
      sort_order: item.sort_order ?? index,
    });
  });
}

/* --------------------------------- invoices ------------------------------ */

export function insertInvoice(
  invoice: Omit<InvoiceRow, "id" | "created_at" | "updated_at">,
  db: Db = getDb(),
): InvoiceRow {
  const timestamp = nowIso();
  const row: InvoiceRow = {
    ...invoice,
    id: newId("inv"),
    created_at: timestamp,
    updated_at: timestamp,
  };
  db.prepare(
    `INSERT INTO invoices
       (id, organization_id, customer_id, invoice_number, status, issue_date, due_date, currency,
        notes, payment_instructions, terms, subtotal_minor, line_discount_minor, discount_type,
        discount_value, discount_minor, tax_minor, total_minor, paid_minor, balance_minor,
        source_quotation_id, source_deal_id, issued_at, created_by, created_at, updated_at)
     VALUES (@id, @organization_id, @customer_id, @invoice_number, @status, @issue_date, @due_date, @currency,
             @notes, @payment_instructions, @terms, @subtotal_minor, @line_discount_minor, @discount_type,
             @discount_value, @discount_minor, @tax_minor, @total_minor, @paid_minor, @balance_minor,
             @source_quotation_id, @source_deal_id, @issued_at, @created_by, @created_at, @updated_at)`,
  ).run(row);
  return row;
}

export function updateInvoice(
  organizationId: string,
  id: string,
  patch: Partial<InvoiceRow>,
  db: Db = getDb(),
): void {
  const keys = Object.keys(patch).filter((key) => key !== "id" && key !== "organization_id");
  if (keys.length === 0) return;
  const assignments = keys.map((key) => `${key} = @${key}`).join(", ");
  db.prepare(
    `UPDATE invoices SET ${assignments}, updated_at = @updated_at
     WHERE organization_id = @organization_id AND id = @id`,
  ).run({
    ...patch,
    id,
    organization_id: organizationId,
    updated_at: nowIso(),
  });
}

export function getInvoice(
  organizationId: string,
  id: string,
  db: Db = getDb(),
): InvoiceRow | null {
  return (
    (db
      .prepare("SELECT * FROM invoices WHERE organization_id = ? AND id = ?")
      .get(organizationId, id) as InvoiceRow | undefined) ?? null
  );
}

export function listInvoices(
  organizationId: string,
  filters: {
    status?: string;
    customerId?: string;
    search?: string;
    from?: string;
    to?: string;
  } = {},
  db: Db = getDb(),
): InvoiceRow[] {
  const params: unknown[] = [organizationId];
  let sql = "SELECT * FROM invoices WHERE organization_id = ?";
  if (filters.status) {
    sql += " AND status = ?";
    params.push(filters.status);
  }
  if (filters.customerId) {
    sql += " AND customer_id = ?";
    params.push(filters.customerId);
  }
  if (filters.search?.trim()) {
    sql += " AND invoice_number LIKE ?";
    params.push(`%${filters.search.trim()}%`);
  }
  if (filters.from) {
    sql += " AND issue_date >= ?";
    params.push(filters.from);
  }
  if (filters.to) {
    sql += " AND issue_date <= ?";
    params.push(filters.to);
  }
  sql += " ORDER BY issue_date DESC, created_at DESC";
  return db.prepare(sql).all(...params) as InvoiceRow[];
}

export function listInvoiceItems(invoiceId: string, db: Db = getDb()): InvoiceItemRow[] {
  return db
    .prepare("SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY sort_order")
    .all(invoiceId) as InvoiceItemRow[];
}

export function replaceInvoiceItems(
  invoiceId: string,
  items: Omit<InvoiceItemRow, "id" | "invoice_id">[],
  db: Db = getDb(),
): void {
  db.prepare("DELETE FROM invoice_items WHERE invoice_id = ?").run(invoiceId);
  const insert = db.prepare(
    `INSERT INTO invoice_items
       (id, invoice_id, product_service_id, description, quantity_milli, unit_price_minor,
        discount_type, discount_value, discount_minor, tax_rate_id, tax_name, tax_rate_bps,
        tax_minor, line_total_minor, sort_order)
     VALUES (@id, @invoice_id, @product_service_id, @description, @quantity_milli, @unit_price_minor,
             @discount_type, @discount_value, @discount_minor, @tax_rate_id, @tax_name, @tax_rate_bps,
             @tax_minor, @line_total_minor, @sort_order)`,
  );
  items.forEach((item, index) => {
    insert.run({
      ...item,
      id: newId("iit"),
      invoice_id: invoiceId,
      sort_order: item.sort_order ?? index,
    });
  });
}

export function recordInvoiceStatusChange(
  input: {
    organizationId: string;
    invoiceId: string;
    fromStatus: string | null;
    toStatus: string;
    note?: string | null;
    changedBy?: string | null;
  },
  db: Db = getDb(),
): void {
  db.prepare(
    `INSERT INTO invoice_status_history
       (id, organization_id, invoice_id, from_status, to_status, note, changed_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    newId("ish"),
    input.organizationId,
    input.invoiceId,
    input.fromStatus,
    input.toStatus,
    input.note ?? null,
    input.changedBy ?? null,
    nowIso(),
  );
}

export function listInvoiceStatusHistory(
  invoiceId: string,
  db: Db = getDb(),
): InvoiceStatusHistoryRow[] {
  return db
    .prepare("SELECT * FROM invoice_status_history WHERE invoice_id = ? ORDER BY created_at DESC")
    .all(invoiceId) as InvoiceStatusHistoryRow[];
}

/* --------------------------------- payments ------------------------------ */

export function insertPayment(
  payment: Omit<PaymentRow, "id" | "created_at" | "status" | "voided_at" | "void_reason">,
  db: Db = getDb(),
): PaymentRow {
  const row: PaymentRow = {
    ...payment,
    id: newId("pay"),
    status: "recorded",
    voided_at: null,
    void_reason: null,
    created_at: nowIso(),
  };
  db.prepare(
    `INSERT INTO invoice_payments
       (id, organization_id, invoice_id, payment_date, amount_minor, currency, method, reference,
        notes, status, voided_at, void_reason, created_by, created_at)
     VALUES (@id, @organization_id, @invoice_id, @payment_date, @amount_minor, @currency, @method,
             @reference, @notes, @status, @voided_at, @void_reason, @created_by, @created_at)`,
  ).run(row);
  return row;
}

export function listPayments(
  organizationId: string,
  filters: { invoiceId?: string; customerId?: string; from?: string; to?: string } = {},
  db: Db = getDb(),
): PaymentRow[] {
  const params: unknown[] = [organizationId];
  let sql = "SELECT p.* FROM invoice_payments p";
  if (filters.customerId) {
    sql += " JOIN invoices i ON i.id = p.invoice_id";
  }
  sql += " WHERE p.organization_id = ?";
  if (filters.invoiceId) {
    sql += " AND p.invoice_id = ?";
    params.push(filters.invoiceId);
  }
  if (filters.customerId) {
    sql += " AND i.customer_id = ?";
    params.push(filters.customerId);
  }
  if (filters.from) {
    sql += " AND p.payment_date >= ?";
    params.push(filters.from);
  }
  if (filters.to) {
    sql += " AND p.payment_date <= ?";
    params.push(filters.to);
  }
  sql += " ORDER BY p.payment_date DESC, p.created_at DESC";
  return db.prepare(sql).all(...params) as PaymentRow[];
}

export function getPayment(
  organizationId: string,
  id: string,
  db: Db = getDb(),
): PaymentRow | null {
  return (
    (db
      .prepare("SELECT * FROM invoice_payments WHERE organization_id = ? AND id = ?")
      .get(organizationId, id) as PaymentRow | undefined) ?? null
  );
}

export function voidPayment(
  organizationId: string,
  id: string,
  reason: string,
  db: Db = getDb(),
): void {
  db.prepare(
    `UPDATE invoice_payments
     SET status = 'void', voided_at = ?, void_reason = ?
     WHERE organization_id = ? AND id = ? AND status = 'recorded'`,
  ).run(nowIso(), reason, organizationId, id);
}

export function sumRecordedPayments(invoiceId: string, db: Db = getDb()): number {
  const row = db
    .prepare(
      `SELECT COALESCE(SUM(amount_minor), 0) AS total FROM invoice_payments
       WHERE invoice_id = ? AND status = 'recorded'`,
    )
    .get(invoiceId) as { total: number };
  return row.total;
}

import Link from "next/link";
import { notFound } from "next/navigation";
import { requireOrganization } from "@/server/session";
import {
  getInvoice,
  listInvoiceItems,
  listInvoiceStatusHistory,
  listPayments,
  listTaxRates,
} from "@/server/repositories/invoicer";
import { getCustomer, listCustomers, listProducts } from "@/server/repositories/shared";
import {
  changeInvoiceStatusAction,
  duplicateInvoiceAction,
  issueInvoiceAction,
  recordPaymentAction,
  updateInvoiceAction,
  voidPaymentAction,
} from "@/server/actions/invoicer";
import { PAYMENT_METHODS } from "@/server/services/invoicer";
import { effectiveInvoiceStatus, INVOICE_STATUS_TRANSITIONS, type InvoiceStatus } from "@/domain/document-math";
import { formatMoney, minorToMajorString } from "@/lib/money";
import { formatDate, formatDateTime, todayDateString } from "@/lib/date";
import { formatQuantity } from "@/lib/quantity";
import { feedback, type SearchParams } from "@/lib/feedback";
import { DocumentEditor, type LineDraft } from "@/components/document-editor";
import { SubmitButton } from "@/components/submit-button";
import { Card, EmptyState, Feedback, Field, PageHeader, StatusBadge } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function InvoiceDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { organization } = await requireOrganization();
  const { id } = await params;
  const { notice, error } = feedback(await searchParams);
  const invoice = getInvoice(organization.id, id);
  if (!invoice) notFound();

  const today = todayDateString(organization.timezone);
  const items = listInvoiceItems(invoice.id);
  const payments = listPayments(organization.id, { invoiceId: invoice.id });
  const history = listInvoiceStatusHistory(invoice.id);
  const customer = getCustomer(organization.id, invoice.customer_id);
  const status = effectiveInvoiceStatus(invoice, today);
  const transitions = INVOICE_STATUS_TRANSITIONS[invoice.status as InvoiceStatus] ?? [];
  const canRecordPayment =
    !["draft", "cancelled", "void"].includes(invoice.status) && invoice.balance_minor > 0;

  const initialLines: LineDraft[] = items.map((item) => ({
    productId: item.product_service_id ?? "",
    description: item.description,
    quantity: formatQuantity(item.quantity_milli),
    unitPrice: minorToMajorString(item.unit_price_minor, invoice.currency),
    discountType: item.discount_type,
    discountValue:
      item.discount_type === "percent"
        ? String(item.discount_value / 100)
        : minorToMajorString(item.discount_value, invoice.currency),
    taxRateId: item.tax_rate_id ?? "",
  }));

  return (
    <div className="stack">
      <PageHeader
        title={`Invoice ${invoice.invoice_number}`}
        description={`${customer?.name ?? "Customer"} · issued ${formatDate(invoice.issue_date, organization.timezone)} · due ${formatDate(invoice.due_date, organization.timezone)}`}
      >
        <StatusBadge status={status} />
        <Link className="btn btn-secondary" href={`/invoicer/invoices/${invoice.id}/print`}>
          Preview and print
        </Link>
      </PageHeader>

      <Feedback notice={notice} error={error} />

      <div className="grid grid-4">
        <div className="stat">
          <span className="stat-label">Total</span>
          <span className="stat-value">{formatMoney(invoice.total_minor, invoice.currency)}</span>
        </div>
        <div className="stat">
          <span className="stat-label">Paid</span>
          <span className="stat-value">{formatMoney(invoice.paid_minor, invoice.currency)}</span>
        </div>
        <div className="stat">
          <span className="stat-label">Balance</span>
          <span className="stat-value">{formatMoney(invoice.balance_minor, invoice.currency)}</span>
        </div>
        <div className="stat">
          <span className="stat-label">Tax</span>
          <span className="stat-value">{formatMoney(invoice.tax_minor, invoice.currency)}</span>
        </div>
      </div>

      <Card title="Line items">
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Description</th>
                <th className="num">Qty</th>
                <th className="num">Unit price</th>
                <th className="num">Discount</th>
                <th>Tax</th>
                <th className="num">Line total</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  <td>{item.description}</td>
                  <td className="num">{formatQuantity(item.quantity_milli)}</td>
                  <td className="num">{formatMoney(item.unit_price_minor, invoice.currency)}</td>
                  <td className="num">{formatMoney(item.discount_minor, invoice.currency)}</td>
                  <td>
                    {item.tax_name
                      ? `${item.tax_name} (${(item.tax_rate_bps / 100).toFixed(2)}%)`
                      : "—"}
                  </td>
                  <td className="num">{formatMoney(item.line_total_minor, invoice.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="stack" style={{ gap: "4px", maxWidth: "320px", marginLeft: "auto" }}>
          <div className="split">
            <span className="muted">Subtotal</span>
            <span>{formatMoney(invoice.subtotal_minor, invoice.currency)}</span>
          </div>
          <div className="split">
            <span className="muted">Discounts</span>
            <span>
              −{formatMoney(invoice.line_discount_minor + invoice.discount_minor, invoice.currency)}
            </span>
          </div>
          <div className="split">
            <span className="muted">Tax</span>
            <span>{formatMoney(invoice.tax_minor, invoice.currency)}</span>
          </div>
          <div className="split">
            <strong>Total</strong>
            <strong>{formatMoney(invoice.total_minor, invoice.currency)}</strong>
          </div>
        </div>
      </Card>

      <div className="grid grid-2">
        <Card title="Actions">
          <div className="row">
            {invoice.status === "draft" ? (
              <form action={issueInvoiceAction}>
                <input type="hidden" name="invoiceId" value={invoice.id} />
                <input type="hidden" name="returnTo" value={`/invoicer/invoices/${invoice.id}`} />
                <SubmitButton>Issue invoice</SubmitButton>
              </form>
            ) : null}
            <form action={duplicateInvoiceAction}>
              <input type="hidden" name="invoiceId" value={invoice.id} />
              <input type="hidden" name="returnTo" value={`/invoicer/invoices/${invoice.id}`} />
              <SubmitButton className="btn btn-secondary">Duplicate as draft</SubmitButton>
            </form>
          </div>

          {transitions.length > 0 ? (
            <form action={changeInvoiceStatusAction} className="stack">
              <input type="hidden" name="invoiceId" value={invoice.id} />
              <input type="hidden" name="returnTo" value={`/invoicer/invoices/${invoice.id}`} />
              <Field label="Change status" htmlFor="toStatus">
                <select id="toStatus" name="toStatus" className="select">
                  {transitions.map((value) => (
                    <option key={value} value={value}>
                      {value.replace("_", " ")}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Note (optional)" htmlFor="status-note">
                <input id="status-note" name="note" className="input" />
              </Field>
              <div className="row">
                <SubmitButton className="btn btn-secondary">Save status change</SubmitButton>
              </div>
            </form>
          ) : (
            <p className="muted">No further status changes are allowed from {invoice.status}.</p>
          )}
          <p className="subtle">
            Issued invoices are never rewritten. Corrections happen through status changes and
            payments so the financial history stays intact.
          </p>
        </Card>

        <Card title="Record a payment">
          {canRecordPayment ? (
            <form action={recordPaymentAction} className="stack">
              <input type="hidden" name="invoiceId" value={invoice.id} />
              <input type="hidden" name="returnTo" value={`/invoicer/invoices/${invoice.id}`} />
              <div className="form-grid">
                <Field label="Payment date" htmlFor="paymentDate">
                  <input id="paymentDate" name="paymentDate" type="date" className="input" defaultValue={today} required />
                </Field>
                <Field
                  label={`Amount (${invoice.currency})`}
                  htmlFor="amount"
                  hint={`Balance ${formatMoney(invoice.balance_minor, invoice.currency)}`}
                >
                  <input
                    id="amount"
                    name="amount"
                    className="input"
                    defaultValue={minorToMajorString(invoice.balance_minor, invoice.currency)}
                    required
                  />
                </Field>
                <Field label="Method" htmlFor="method">
                  <select id="method" name="method" className="select" defaultValue="bank_transfer">
                    {PAYMENT_METHODS.map((method) => (
                      <option key={method} value={method}>
                        {method.replace("_", " ")}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Reference" htmlFor="reference">
                  <input id="reference" name="reference" className="input" />
                </Field>
              </div>
              <Field label="Notes" htmlFor="payment-notes">
                <input id="payment-notes" name="notes" className="input" />
              </Field>
              <div className="row">
                <SubmitButton>Record payment</SubmitButton>
              </div>
            </form>
          ) : (
            <p className="muted">
              {invoice.status === "draft"
                ? "Issue the invoice before recording a payment."
                : invoice.balance_minor <= 0
                  ? "This invoice is fully paid."
                  : "Payments cannot be recorded on a cancelled or void invoice."}
            </p>
          )}
        </Card>
      </div>

      <Card title="Payments">
        {payments.length === 0 ? (
          <EmptyState title="No payments recorded" />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Method</th>
                  <th>Reference</th>
                  <th className="num">Amount</th>
                  <th>Status</th>
                  <th>Void</th>
                </tr>
              </thead>
              <tbody>
                {payments.map((payment) => (
                  <tr key={payment.id}>
                    <td>{formatDate(payment.payment_date, organization.timezone)}</td>
                    <td>{payment.method.replace("_", " ")}</td>
                    <td>{payment.reference ?? "—"}</td>
                    <td className="num">{formatMoney(payment.amount_minor, payment.currency)}</td>
                    <td>
                      <StatusBadge status={payment.status} />
                      {payment.void_reason ? <div className="subtle">{payment.void_reason}</div> : null}
                    </td>
                    <td>
                      {payment.status === "recorded" ? (
                        <form action={voidPaymentAction} className="row">
                          <input type="hidden" name="paymentId" value={payment.id} />
                          <input type="hidden" name="returnTo" value={`/invoicer/invoices/${invoice.id}`} />
                          <input
                            name="reason"
                            className="input"
                            style={{ maxWidth: "160px" }}
                            placeholder="Reason"
                            required
                            aria-label="Reason for voiding"
                          />
                          <SubmitButton className="btn btn-danger btn-sm">Void</SubmitButton>
                        </form>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {invoice.status === "draft" ? (
        <Card title="Edit draft">
          <details>
            <summary className="btn btn-secondary btn-sm">Open editor</summary>
            <div style={{ marginTop: "14px" }}>
              <DocumentEditor
                action={updateInvoiceAction}
                documentType="invoice"
                currency={invoice.currency}
                customers={listCustomers(organization.id, { limit: 500 }).map((item) => ({
                  id: item.id,
                  name: item.name,
                }))}
                products={listProducts(organization.id).map((product) => ({
                  id: product.id,
                  name: product.name,
                  default_price_minor: product.default_price_minor,
                  type: product.type,
                }))}
                taxRates={listTaxRates(organization.id)}
                defaults={{
                  customerId: invoice.customer_id,
                  issueDate: invoice.issue_date,
                  dueDate: invoice.due_date ?? "",
                  notes: invoice.notes,
                  terms: invoice.terms,
                  paymentInstructions: invoice.payment_instructions,
                  discountType: invoice.discount_type,
                  discountValue:
                    invoice.discount_type === "percent"
                      ? String(invoice.discount_value / 100)
                      : minorToMajorString(invoice.discount_value, invoice.currency),
                }}
                hidden={{ invoiceId: invoice.id, returnTo: `/invoicer/invoices/${invoice.id}` }}
                initialLines={initialLines}
                submitLabel="Save draft changes"
              />
            </div>
          </details>
        </Card>
      ) : null}

      <Card title="Status history">
        {history.length === 0 ? (
          <p className="muted">No status changes recorded.</p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>When</th>
                  <th>From</th>
                  <th>To</th>
                  <th>Note</th>
                </tr>
              </thead>
              <tbody>
                {history.map((entry) => (
                  <tr key={entry.id}>
                    <td>{formatDateTime(entry.created_at, organization.timezone)}</td>
                    <td>{entry.from_status ?? "—"}</td>
                    <td>{entry.to_status}</td>
                    <td>{entry.note ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

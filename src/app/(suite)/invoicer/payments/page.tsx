import Link from "next/link";
import { requireOrganization } from "@/server/session";
import { listInvoices, listPayments } from "@/server/repositories/invoicer";
import { getCustomer } from "@/server/repositories/shared";
import { effectiveInvoiceStatus } from "@/domain/document-math";
import { recordPaymentAction, voidPaymentAction } from "@/server/actions/invoicer";
import { PAYMENT_METHODS } from "@/server/services/invoicer";
import { formatMoney, minorToMajorString } from "@/lib/money";
import { formatDate, todayDateString } from "@/lib/date";
import { feedback, query, type SearchParams } from "@/lib/feedback";
import { SubmitButton } from "@/components/submit-button";
import { Card, EmptyState, Feedback, Field, PageHeader, Stat, StatusBadge } from "@/components/ui";

export const dynamic = "force-dynamic";

const METHODS = ["all", ...PAYMENT_METHODS];

export default async function PaymentsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { organization } = await requireOrganization();
  const params = await searchParams;
  const { notice, error } = feedback(params);
  const today = todayDateString(organization.timezone);
  const from = query(params, "from");
  const to = query(params, "to");
  const method = query(params, "method") || "all";

  const invoices = listInvoices(organization.id);
  const invoiceById = new Map(invoices.map((invoice) => [invoice.id, invoice]));
  const payments = listPayments(organization.id, {
    from: from || undefined,
    to: to || undefined,
  }).filter((payment) => method === "all" || payment.method === method);

  const payable = invoices.filter(
    (invoice) =>
      !["draft", "cancelled", "void"].includes(invoice.status) && invoice.balance_minor > 0,
  );
  const recordedMinor = payments
    .filter((payment) => payment.status === "recorded")
    .reduce((total, payment) => total + payment.amount_minor, 0);
  const voidedMinor = payments
    .filter((payment) => payment.status === "void")
    .reduce((total, payment) => total + payment.amount_minor, 0);

  return (
    <div className="stack">
      <PageHeader
        title="Payments"
        description="Payments are recorded locally. Nothing is charged or settled through a gateway."
      />

      <Feedback notice={notice} error={error} />

      <div className="grid grid-4">
        <Stat label="Recorded in view" value={formatMoney(recordedMinor, organization.currency)} />
        <Stat label="Voided in view" value={formatMoney(voidedMinor, organization.currency)} />
        <Stat label="Payments in view" value={payments.length} />
        <Stat label="Open invoices" value={payable.length} hint="With a balance" />
      </div>

      <Card title="Record a payment" description="Only issued invoices with an outstanding balance can receive a payment.">
        {payable.length === 0 ? (
          <EmptyState
            title="Nothing to pay"
            description="Issue an invoice first, then record payments against it."
          />
        ) : (
          <form action={recordPaymentAction} className="stack">
            <input type="hidden" name="returnTo" value="/invoicer/payments" />
            <div className="form-grid">
              <Field label="Invoice" htmlFor="invoiceId">
                <select id="invoiceId" name="invoiceId" className="select" required>
                  {payable.map((invoice) => (
                    <option key={invoice.id} value={invoice.id}>
                      {invoice.invoice_number} ·{" "}
                      {getCustomer(organization.id, invoice.customer_id)?.name ?? "Customer"} ·{" "}
                      balance {formatMoney(invoice.balance_minor, invoice.currency)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Payment date" htmlFor="paymentDate">
                <input id="paymentDate" name="paymentDate" type="date" className="input" defaultValue={today} required />
              </Field>
              <Field
                label={`Amount (${organization.currency})`}
                htmlFor="amount"
                hint="Full or partial. Cannot exceed the balance."
              >
                <input
                  id="amount"
                  name="amount"
                  className="input"
                  defaultValue={minorToMajorString(payable[0].balance_minor, organization.currency)}
                  required
                />
              </Field>
              <Field label="Method" htmlFor="method">
                <select id="method" name="method" className="select" defaultValue="bank_transfer">
                  {PAYMENT_METHODS.map((value) => (
                    <option key={value} value={value}>
                      {value.replace("_", " ")}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Reference" htmlFor="reference">
                <input id="reference" name="reference" className="input" />
              </Field>
              <Field label="Notes" htmlFor="payment-notes">
                <input id="payment-notes" name="notes" className="input" />
              </Field>
            </div>
            <div className="row">
              <SubmitButton>Record payment</SubmitButton>
            </div>
          </form>
        )}
      </Card>

      <Card title="Filters">
        <form method="get" className="row">
          <label className="label" htmlFor="from">
            From
          </label>
          <input id="from" name="from" type="date" className="input" style={{ maxWidth: "170px" }} defaultValue={from} />
          <label className="label" htmlFor="to">
            To
          </label>
          <input id="to" name="to" type="date" className="input" style={{ maxWidth: "170px" }} defaultValue={to} />
          <select name="method" className="select" style={{ maxWidth: "180px" }} defaultValue={method} aria-label="Method">
            {METHODS.map((value) => (
              <option key={value} value={value}>
                {value.replace("_", " ")}
              </option>
            ))}
          </select>
          <button type="submit" className="btn btn-secondary btn-sm">
            Apply
          </button>
          <Link className="btn btn-ghost btn-sm" href="/invoicer/payments">
            Clear
          </Link>
        </form>
      </Card>

      <Card title="Payment history" description="Voided payments stay visible so settled history is never erased.">
        {payments.length === 0 ? (
          <EmptyState title="No payments match" description="Record a payment, or clear the filters above." />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Invoice</th>
                  <th>Customer</th>
                  <th>Method</th>
                  <th>Reference</th>
                  <th className="num">Amount</th>
                  <th>Status</th>
                  <th>Void</th>
                </tr>
              </thead>
              <tbody>
                {payments.map((payment) => {
                  const invoice = invoiceById.get(payment.invoice_id);
                  return (
                    <tr key={payment.id}>
                      <td>{formatDate(payment.payment_date, organization.timezone)}</td>
                      <td>
                        <Link href={`/invoicer/invoices/${payment.invoice_id}`}>
                          {invoice?.invoice_number ?? "Open"}
                        </Link>
                        {invoice ? (
                          <div className="subtle">
                            {effectiveInvoiceStatus(invoice, today).replace("_", " ")}
                          </div>
                        ) : null}
                      </td>
                      <td>
                        {invoice
                          ? getCustomer(organization.id, invoice.customer_id)?.name ?? "—"
                          : "—"}
                      </td>
                      <td>{payment.method.replace("_", " ")}</td>
                      <td>{payment.reference ?? "—"}</td>
                      <td className="num">{formatMoney(payment.amount_minor, payment.currency)}</td>
                      <td>
                        <StatusBadge status={payment.status} />
                        {payment.void_reason ? (
                          <div className="subtle">Reason: {payment.void_reason}</div>
                        ) : null}
                      </td>
                      <td>
                        {payment.status === "recorded" ? (
                          <form action={voidPaymentAction} className="row">
                            <input type="hidden" name="paymentId" value={payment.id} />
                            <input type="hidden" name="returnTo" value="/invoicer/payments" />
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
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

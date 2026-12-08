import Link from "next/link";
import { notFound } from "next/navigation";
import { requireOrganization } from "@/server/session";
import { getInvoice, listInvoiceItems, listPayments } from "@/server/repositories/invoicer";
import { getBusinessProfile, getCustomer } from "@/server/repositories/shared";
import { formatMoney } from "@/lib/money";
import { formatDate } from "@/lib/date";
import { formatQuantity } from "@/lib/quantity";
import { PrintButton } from "@/components/print-button";

export const dynamic = "force-dynamic";

export default async function InvoicePrintPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { organization } = await requireOrganization();
  const { id } = await params;
  const invoice = getInvoice(organization.id, id);
  if (!invoice) notFound();

  const items = listInvoiceItems(invoice.id);
  const payments = listPayments(organization.id, { invoiceId: invoice.id }).filter(
    (payment) => payment.status === "recorded",
  );
  const customer = getCustomer(organization.id, invoice.customer_id);
  const profile = getBusinessProfile(organization.id);

  return (
    <div className="stack">
      <div className="row no-print">
        <Link className="btn btn-secondary" href={`/invoicer/invoices/${invoice.id}`}>
          Back to invoice
        </Link>
        <PrintButton />
        <span className="subtle">
          Use your browser print dialog and choose “Save as PDF” for a downloadable copy.
        </span>
      </div>

      <article className="print-sheet">
        <header className="split">
          <div>
            <h1 style={{ fontSize: "24px" }}>{profile?.legal_name ?? organization.name}</h1>
            {profile?.address ? <p className="muted">{profile.address}</p> : null}
            {profile?.email ? <p className="muted">{profile.email}</p> : null}
            {profile?.phone ? <p className="muted">{profile.phone}</p> : null}
          </div>
          <div style={{ textAlign: "right" }}>
            <h2 style={{ fontSize: "20px" }}>Invoice</h2>
            <p className="muted">{invoice.invoice_number}</p>
            <p className="muted">Issued {formatDate(invoice.issue_date, organization.timezone)}</p>
            <p className="muted">Due {formatDate(invoice.due_date, organization.timezone)}</p>
          </div>
        </header>

        <section>
          <h3 style={{ fontSize: "13px", textTransform: "uppercase", color: "#64748b" }}>Bill to</h3>
          <p>{customer?.name ?? "Customer"}</p>
          {customer?.company_name ? <p className="muted">{customer.company_name}</p> : null}
          {customer?.email ? <p className="muted">{customer.email}</p> : null}
          {customer?.phone ? <p className="muted">{customer.phone}</p> : null}
        </section>

        <table className="table">
          <thead>
            <tr>
              <th>Description</th>
              <th className="num">Qty</th>
              <th className="num">Unit price</th>
              <th className="num">Discount</th>
              <th>Tax</th>
              <th className="num">Amount</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id}>
                <td>{item.description}</td>
                <td className="num">{formatQuantity(item.quantity_milli)}</td>
                <td className="num">{formatMoney(item.unit_price_minor, invoice.currency)}</td>
                <td className="num">{formatMoney(item.discount_minor, invoice.currency)}</td>
                <td>{item.tax_name ? `${item.tax_name} ${(item.tax_rate_bps / 100).toFixed(2)}%` : "—"}</td>
                <td className="num">{formatMoney(item.line_total_minor, invoice.currency)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="stack" style={{ gap: "4px", maxWidth: "300px", marginLeft: "auto" }}>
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
          <div className="split">
            <span className="muted">Paid</span>
            <span>{formatMoney(invoice.paid_minor, invoice.currency)}</span>
          </div>
          <div className="split">
            <strong>Balance due</strong>
            <strong>{formatMoney(invoice.balance_minor, invoice.currency)}</strong>
          </div>
        </div>

        {payments.length > 0 ? (
          <section>
            <h3 style={{ fontSize: "13px", textTransform: "uppercase", color: "#64748b" }}>
              Payments received
            </h3>
            <ul className="muted" style={{ margin: 0, paddingLeft: "18px" }}>
              {payments.map((payment) => (
                <li key={payment.id}>
                  {formatDate(payment.payment_date, organization.timezone)} —{" "}
                  {formatMoney(payment.amount_minor, payment.currency)} ({payment.method.replace("_", " ")})
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {invoice.notes ? (
          <section>
            <h3 style={{ fontSize: "13px", textTransform: "uppercase", color: "#64748b" }}>Notes</h3>
            <p className="muted">{invoice.notes}</p>
          </section>
        ) : null}
        {invoice.terms ? (
          <section>
            <h3 style={{ fontSize: "13px", textTransform: "uppercase", color: "#64748b" }}>Terms</h3>
            <p className="muted">{invoice.terms}</p>
          </section>
        ) : null}
        {invoice.payment_instructions ? (
          <section>
            <h3 style={{ fontSize: "13px", textTransform: "uppercase", color: "#64748b" }}>
              Payment instructions
            </h3>
            <p className="muted">{invoice.payment_instructions}</p>
          </section>
        ) : null}
      </article>
    </div>
  );
}

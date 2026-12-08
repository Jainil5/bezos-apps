import Link from "next/link";
import { notFound } from "next/navigation";
import { requireOrganization } from "@/server/session";
import { getQuotation, listQuotationItems, listTaxRates } from "@/server/repositories/invoicer";
import { getCustomer, listCustomers, listProducts } from "@/server/repositories/shared";
import {
  convertQuotationAction,
  deleteQuotationAction,
  duplicateQuotationAction,
  setQuotationStatusAction,
  updateQuotationAction,
} from "@/server/actions/invoicer";
import { QUOTATION_STATUSES } from "@/server/services/invoicer";
import { formatMoney, minorToMajorString } from "@/lib/money";
import { formatDate, todayDateString } from "@/lib/date";
import { formatQuantity } from "@/lib/quantity";
import { feedback, type SearchParams } from "@/lib/feedback";
import { DocumentEditor, type LineDraft } from "@/components/document-editor";
import { ConfirmButton } from "@/components/confirm-button";
import { SubmitButton } from "@/components/submit-button";
import { Card, Feedback, Field, PageHeader, StatusBadge } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function QuotationDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { organization } = await requireOrganization();
  const { id } = await params;
  const { notice, error } = feedback(await searchParams);
  const quotation = getQuotation(organization.id, id);
  if (!quotation) notFound();

  const items = listQuotationItems(quotation.id);
  const customer = getCustomer(organization.id, quotation.customer_id);
  const today = todayDateString(organization.timezone);
  const editable = quotation.status === "draft";
  const convertible = !quotation.converted_invoice_id && quotation.status !== "rejected";

  const initialLines: LineDraft[] = items.map((item) => ({
    productId: item.product_service_id ?? "",
    description: item.description,
    quantity: formatQuantity(item.quantity_milli),
    unitPrice: minorToMajorString(item.unit_price_minor, quotation.currency),
    discountType: item.discount_type,
    discountValue:
      item.discount_type === "percent"
        ? String(item.discount_value / 100)
        : minorToMajorString(item.discount_value, quotation.currency),
    taxRateId: item.tax_rate_id ?? "",
  }));

  return (
    <div className="stack">
      <PageHeader
        title={`Quotation ${quotation.quotation_number}`}
        description={`${customer?.name ?? "Customer"} · issued ${formatDate(quotation.issue_date, organization.timezone)} · expires ${formatDate(quotation.expiry_date, organization.timezone)}`}
      >
        <StatusBadge status={quotation.status} />
        {quotation.converted_invoice_id ? (
          <Link className="btn btn-secondary" href={`/invoicer/invoices/${quotation.converted_invoice_id}`}>
            Open converted invoice
          </Link>
        ) : null}
      </PageHeader>

      <Feedback notice={notice} error={error} />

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
                  <td className="num">{formatMoney(item.unit_price_minor, quotation.currency)}</td>
                  <td className="num">{formatMoney(item.discount_minor, quotation.currency)}</td>
                  <td>
                    {item.tax_name ? `${item.tax_name} (${(item.tax_rate_bps / 100).toFixed(2)}%)` : "—"}
                  </td>
                  <td className="num">{formatMoney(item.line_total_minor, quotation.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="split" style={{ maxWidth: "320px", marginLeft: "auto" }}>
          <strong>Total</strong>
          <strong>{formatMoney(quotation.total_minor, quotation.currency)}</strong>
        </div>
      </Card>

      <div className="grid grid-2">
        <Card title="Status">
          {quotation.status === "converted" ? (
            <p className="muted">A converted quotation cannot change status.</p>
          ) : (
            <form action={setQuotationStatusAction} className="stack">
              <input type="hidden" name="quotationId" value={quotation.id} />
              <input type="hidden" name="returnTo" value={`/invoicer/quotations/${quotation.id}`} />
              <Field label="Set status" htmlFor="status">
                <select id="status" name="status" className="select" defaultValue={quotation.status}>
                  {QUOTATION_STATUSES.filter((status) => status !== "converted").map((status) => (
                    <option key={status} value={status}>
                      {status}
                    </option>
                  ))}
                </select>
              </Field>
              <p className="subtle">
                “Sent” records that you shared the quotation yourself. No email is sent from this app.
              </p>
              <div className="row">
                <SubmitButton className="btn btn-secondary">Save status</SubmitButton>
              </div>
            </form>
          )}
        </Card>

        <Card title="Actions">
          <div className="row">
            {convertible ? (
              <form action={convertQuotationAction} className="row">
                <input type="hidden" name="quotationId" value={quotation.id} />
                <input type="hidden" name="returnTo" value={`/invoicer/quotations/${quotation.id}`} />
                <input type="hidden" name="issueDate" value={today} />
                <SubmitButton>Convert to invoice</SubmitButton>
              </form>
            ) : null}
            <form action={duplicateQuotationAction}>
              <input type="hidden" name="quotationId" value={quotation.id} />
              <input type="hidden" name="returnTo" value={`/invoicer/quotations/${quotation.id}`} />
              <SubmitButton className="btn btn-secondary">Duplicate</SubmitButton>
            </form>
            {editable ? (
              <ConfirmButton
                action={deleteQuotationAction}
                fields={{
                  quotationId: quotation.id,
                  returnTo: "/invoicer/quotations",
                }}
                label="Delete draft"
                confirmMessage="Delete this draft quotation? This cannot be undone."
              />
            ) : null}
          </div>
          <p className="subtle">
            Converting keeps the customer and the line-item snapshots and creates a draft invoice.
          </p>
        </Card>
      </div>

      {editable ? (
        <Card title="Edit draft">
          <details>
            <summary className="btn btn-secondary btn-sm">Open editor</summary>
            <div style={{ marginTop: "14px" }}>
              <DocumentEditor
                action={updateQuotationAction}
                documentType="quotation"
                currency={quotation.currency}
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
                  customerId: quotation.customer_id,
                  issueDate: quotation.issue_date,
                  expiryDate: quotation.expiry_date ?? "",
                  notes: quotation.notes,
                  terms: quotation.terms,
                  discountType: quotation.discount_type,
                  discountValue:
                    quotation.discount_type === "percent"
                      ? String(quotation.discount_value / 100)
                      : minorToMajorString(quotation.discount_value, quotation.currency),
                }}
                hidden={{ quotationId: quotation.id, returnTo: `/invoicer/quotations/${quotation.id}` }}
                initialLines={initialLines}
                submitLabel="Save draft changes"
              />
            </div>
          </details>
        </Card>
      ) : null}
    </div>
  );
}

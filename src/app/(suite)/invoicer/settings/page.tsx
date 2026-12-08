import { requireOrganization } from "@/server/session";
import {
  getInvoiceSettings,
  getSequence,
  listTaxRates,
} from "@/server/repositories/invoicer";
import {
  createTaxRateAction,
  updateInvoiceSettingsAction,
} from "@/server/actions/shared";
import { feedback, type SearchParams } from "@/lib/feedback";
import { SubmitButton } from "@/components/submit-button";
import { Card, EmptyState, Feedback, Field, PageHeader } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function InvoicerSettingsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { organization } = await requireOrganization();
  const { notice, error } = feedback(await searchParams);
  const settings = getInvoiceSettings(organization.id);
  const taxRates = listTaxRates(organization.id);
  const invoiceSequence = getSequence(organization.id, "invoice");
  const quotationSequence = getSequence(organization.id, "quotation");

  return (
    <div className="stack">
      <PageHeader
        title="Invoicer settings"
        description="Tax names, rates and document numbering are configured here — never hardcoded."
      />

      <Feedback notice={notice} error={error} />

      <div className="grid grid-2">
        <Card title="Tax rates" description="Rates are stored in basis points, so 8.25% is 825.">
          {taxRates.length === 0 ? (
            <EmptyState title="No tax rates yet" description="Add the taxes your business charges." />
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th className="num">Rate</th>
                    <th>Default</th>
                  </tr>
                </thead>
                <tbody>
                  {taxRates.map((rate) => (
                    <tr key={rate.id}>
                      <td>{rate.name}</td>
                      <td className="num">{(rate.rate_bps / 100).toFixed(2)}%</td>
                      <td>{rate.is_default ? "Yes" : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <form action={createTaxRateAction} className="stack">
            <div className="form-grid">
              <Field label="Tax name" htmlFor="tax-name">
                <input id="tax-name" name="name" className="input" placeholder="Sales tax" required />
              </Field>
              <Field label="Rate (%)" htmlFor="ratePercent">
                <input id="ratePercent" name="ratePercent" className="input" inputMode="decimal" placeholder="8.25" required />
              </Field>
            </div>
            <label className="checkbox-row">
              <input type="checkbox" name="isDefault" />
              <span>Use as the default rate on new documents</span>
            </label>
            <div className="row">
              <SubmitButton className="btn btn-secondary">Add tax rate</SubmitButton>
            </div>
          </form>
        </Card>

        <Card title="Document defaults and numbering">
          <form action={updateInvoiceSettingsAction} className="stack">
            <div className="form-grid">
              <Field label="Default due days" htmlFor="defaultDueDays">
                <input
                  id="defaultDueDays"
                  name="defaultDueDays"
                  className="input"
                  type="number"
                  min={0}
                  defaultValue={settings?.default_due_days ?? 14}
                />
              </Field>
              <Field label="Quotation validity (days)" htmlFor="defaultQuotationValidityDays">
                <input
                  id="defaultQuotationValidityDays"
                  name="defaultQuotationValidityDays"
                  className="input"
                  type="number"
                  min={0}
                  defaultValue={settings?.default_quotation_validity_days ?? 30}
                />
              </Field>
              <Field label="Default tax rate" htmlFor="defaultTaxRateId">
                <select
                  id="defaultTaxRateId"
                  name="defaultTaxRateId"
                  className="select"
                  defaultValue={settings?.default_tax_rate_id ?? ""}
                >
                  <option value="">None</option>
                  {taxRates.map((rate) => (
                    <option key={rate.id} value={rate.id}>
                      {rate.name} ({(rate.rate_bps / 100).toFixed(2)}%)
                    </option>
                  ))}
                </select>
              </Field>
            </div>

            <Field label="Default terms" htmlFor="defaultTerms">
              <textarea id="defaultTerms" name="defaultTerms" className="textarea" rows={3} defaultValue={settings?.default_terms ?? ""} />
            </Field>
            <Field label="Payment instructions" htmlFor="paymentInstructions">
              <textarea
                id="paymentInstructions"
                name="paymentInstructions"
                className="textarea"
                rows={3}
                defaultValue={settings?.payment_instructions ?? ""}
              />
            </Field>

            <h3 className="card-title">Invoice numbering</h3>
            <div className="form-grid">
              <Field label="Prefix" htmlFor="invoicePrefix">
                <input id="invoicePrefix" name="invoicePrefix" className="input" defaultValue={invoiceSequence?.prefix ?? "INV-"} required />
              </Field>
              <Field label="Next number" htmlFor="invoiceNextNumber">
                <input
                  id="invoiceNextNumber"
                  name="invoiceNextNumber"
                  className="input"
                  type="number"
                  min={1}
                  defaultValue={invoiceSequence?.next_number ?? 1}
                  required
                />
              </Field>
              <Field label="Padding" htmlFor="invoicePadding">
                <input
                  id="invoicePadding"
                  name="invoicePadding"
                  className="input"
                  type="number"
                  min={1}
                  max={10}
                  defaultValue={invoiceSequence?.padding ?? 4}
                  required
                />
              </Field>
            </div>

            <h3 className="card-title">Quotation numbering</h3>
            <div className="form-grid">
              <Field label="Prefix" htmlFor="quotationPrefix">
                <input id="quotationPrefix" name="quotationPrefix" className="input" defaultValue={quotationSequence?.prefix ?? "QUO-"} required />
              </Field>
              <Field label="Next number" htmlFor="quotationNextNumber">
                <input
                  id="quotationNextNumber"
                  name="quotationNextNumber"
                  className="input"
                  type="number"
                  min={1}
                  defaultValue={quotationSequence?.next_number ?? 1}
                  required
                />
              </Field>
              <Field label="Padding" htmlFor="quotationPadding">
                <input
                  id="quotationPadding"
                  name="quotationPadding"
                  className="input"
                  type="number"
                  min={1}
                  max={10}
                  defaultValue={quotationSequence?.padding ?? 4}
                  required
                />
              </Field>
            </div>

            <p className="subtle">
              Next invoice: {invoiceSequence ? `${invoiceSequence.prefix}${String(invoiceSequence.next_number).padStart(invoiceSequence.padding, "0")}` : "INV-0001"} ·
              Next quotation: {quotationSequence ? `${quotationSequence.prefix}${String(quotationSequence.next_number).padStart(quotationSequence.padding, "0")}` : "QUO-0001"}
            </p>

            <div className="row">
              <SubmitButton>Save invoicer settings</SubmitButton>
            </div>
          </form>
        </Card>
      </div>
    </div>
  );
}

"use client";

import { useState } from "react";
import { computeDocumentTotals, type DiscountType } from "@/domain/document-math";
import { formatMoney, minorToMajorString, parseMoneyToMinor } from "@/lib/money";
import { parseQuantityToMilli } from "@/lib/quantity";
import { SubmitButton } from "./submit-button";

export interface LineDraft {
  productId: string;
  description: string;
  quantity: string;
  unitPrice: string;
  discountType: DiscountType;
  discountValue: string;
  taxRateId: string;
}

export interface DocumentEditorProps {
  action: (formData: FormData) => Promise<void>;
  documentType: "invoice" | "quotation";
  currency: string;
  customers: { id: string; name: string }[];
  products: { id: string; name: string; default_price_minor: number; type: string }[];
  taxRates: { id: string; name: string; rate_bps: number }[];
  defaults: {
    customerId?: string;
    issueDate: string;
    dueDate?: string;
    expiryDate?: string;
    notes?: string | null;
    terms?: string | null;
    paymentInstructions?: string | null;
    discountType?: DiscountType;
    discountValue?: string;
  };
  hidden: Record<string, string>;
  initialLines?: LineDraft[];
  submitLabel: string;
}

function emptyLine(): LineDraft {
  return {
    productId: "",
    description: "",
    quantity: "1",
    unitPrice: "0.00",
    discountType: "amount",
    discountValue: "",
    taxRateId: "",
  };
}

function safe<T>(run: () => T, fallback: T): T {
  try {
    return run();
  } catch {
    return fallback;
  }
}

export function DocumentEditor({
  action,
  documentType,
  currency,
  customers,
  products,
  taxRates,
  defaults,
  hidden,
  initialLines,
  submitLabel,
}: DocumentEditorProps) {
  const [lines, setLines] = useState<LineDraft[]>(
    initialLines && initialLines.length > 0 ? initialLines : [emptyLine()],
  );
  const [discountType, setDiscountType] = useState<DiscountType>(
    defaults.discountType ?? "amount",
  );
  const [discountValue, setDiscountValue] = useState(defaults.discountValue ?? "");

  const update = (index: number, patch: Partial<LineDraft>) => {
    setLines((current) =>
      current.map((line, position) => (position === index ? { ...line, ...patch } : line)),
    );
  };

  const totals = safe(() => {
    const prepared = lines
      .filter((line) => line.description.trim() !== "")
      .map((line) => ({
        productServiceId: line.productId || null,
        description: line.description,
        quantityMilli: safe(() => parseQuantityToMilli(line.quantity || "0"), 0),
        unitPriceMinor: safe(() => parseMoneyToMinor(line.unitPrice || "0", currency), 0),
        discountType: line.discountType,
        discountValue:
          line.discountType === "percent"
            ? Math.round(Number(line.discountValue || "0") * 100)
            : safe(() => parseMoneyToMinor(line.discountValue || "0", currency), 0),
        taxRateId: line.taxRateId || null,
        taxRateBps: taxRates.find((rate) => rate.id === line.taxRateId)?.rate_bps ?? 0,
      }));
    return computeDocumentTotals(prepared, {
      type: discountType,
      value:
        discountType === "percent"
          ? Math.round(Number(discountValue || "0") * 100)
          : safe(() => parseMoneyToMinor(discountValue || "0", currency), 0),
    });
  }, null);

  return (
    <form action={action} className="stack">
      {Object.entries(hidden).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}

      <div className="form-grid">
        <div className="field">
          <label htmlFor="customerId">Customer</label>
          <select
            id="customerId"
            name="customerId"
            className="select"
            defaultValue={defaults.customerId ?? ""}
            required
          >
            <option value="">Select a customer…</option>
            {customers.map((customer) => (
              <option key={customer.id} value={customer.id}>
                {customer.name}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="issueDate">Issue date</label>
          <input
            id="issueDate"
            name="issueDate"
            type="date"
            className="input"
            defaultValue={defaults.issueDate}
            required
          />
        </div>
        {documentType === "invoice" ? (
          <div className="field">
            <label htmlFor="dueDate">Due date</label>
            <input
              id="dueDate"
              name="dueDate"
              type="date"
              className="input"
              defaultValue={defaults.dueDate ?? ""}
            />
          </div>
        ) : (
          <div className="field">
            <label htmlFor="expiryDate">Expiry date</label>
            <input
              id="expiryDate"
              name="expiryDate"
              type="date"
              className="input"
              defaultValue={defaults.expiryDate ?? ""}
            />
          </div>
        )}
      </div>

      <div className="stack">
        <div className="split">
          <span className="label">Line items</span>
          <span className="subtle">Amounts in {currency}</span>
        </div>
        {lines.map((line, index) => (
          <div key={index} className="line-editor-row">
            <div className="stack" style={{ gap: "6px" }}>
              <select
                className="select"
                aria-label={`Catalog item for line ${index + 1}`}
                value={line.productId}
                onChange={(event) => {
                  const product = products.find((item) => item.id === event.target.value);
                  update(index, {
                    productId: event.target.value,
                    description: product ? product.name : line.description,
                    unitPrice: product
                      ? minorToMajorString(product.default_price_minor, currency)
                      : line.unitPrice,
                  });
                }}
              >
                <option value="">Custom line</option>
                {products.map((product) => (
                  <option key={product.id} value={product.id}>
                    {product.name}
                  </option>
                ))}
              </select>
              <input
                className="input"
                name="line_description"
                placeholder="Description"
                aria-label={`Description for line ${index + 1}`}
                value={line.description}
                onChange={(event) => update(index, { description: event.target.value })}
                required
              />
              <input type="hidden" name="line_productId" value={line.productId} />
            </div>
            <input
              className="input"
              name="line_quantity"
              aria-label={`Quantity for line ${index + 1}`}
              value={line.quantity}
              onChange={(event) => update(index, { quantity: event.target.value })}
              inputMode="decimal"
            />
            <input
              className="input"
              name="line_unitPrice"
              aria-label={`Unit price for line ${index + 1}`}
              value={line.unitPrice}
              onChange={(event) => update(index, { unitPrice: event.target.value })}
              inputMode="decimal"
            />
            <div className="stack" style={{ gap: "6px" }}>
              <select
                className="select"
                name="line_discountType"
                aria-label={`Discount type for line ${index + 1}`}
                value={line.discountType}
                onChange={(event) =>
                  update(index, { discountType: event.target.value as DiscountType })
                }
              >
                <option value="amount">Discount {currency}</option>
                <option value="percent">Discount %</option>
              </select>
              <input
                className="input"
                name="line_discountValue"
                aria-label={`Discount value for line ${index + 1}`}
                value={line.discountValue}
                onChange={(event) => update(index, { discountValue: event.target.value })}
                placeholder="0"
                inputMode="decimal"
              />
            </div>
            <select
              className="select"
              name="line_taxRateId"
              aria-label={`Tax for line ${index + 1}`}
              value={line.taxRateId}
              onChange={(event) => update(index, { taxRateId: event.target.value })}
            >
              <option value="">No tax</option>
              {taxRates.map((rate) => (
                <option key={rate.id} value={rate.id}>
                  {rate.name} ({(rate.rate_bps / 100).toFixed(2)}%)
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setLines((current) => current.filter((_, position) => position !== index))}
              aria-label={`Remove line ${index + 1}`}
              disabled={lines.length === 1}
            >
              ✕
            </button>
          </div>
        ))}
        <div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setLines((current) => [...current, emptyLine()])}
          >
            Add line
          </button>
        </div>
      </div>

      <div className="form-grid">
        <div className="field">
          <label htmlFor="discountType">Document discount</label>
          <div className="row">
            <select
              id="discountType"
              name="discountType"
              className="select"
              style={{ maxWidth: "160px" }}
              value={discountType}
              onChange={(event) => setDiscountType(event.target.value as DiscountType)}
            >
              <option value="amount">Amount ({currency})</option>
              <option value="percent">Percent (%)</option>
            </select>
            <input
              className="input"
              name="discountValue"
              style={{ maxWidth: "140px" }}
              value={discountValue}
              onChange={(event) => setDiscountValue(event.target.value)}
              placeholder="0"
              inputMode="decimal"
              aria-label="Document discount value"
            />
          </div>
        </div>
        <div className="field">
          <label htmlFor="notes">Notes</label>
          <input
            id="notes"
            name="notes"
            className="input"
            defaultValue={defaults.notes ?? ""}
          />
        </div>
        <div className="field">
          <label htmlFor="terms">Terms</label>
          <input
            id="terms"
            name="terms"
            className="input"
            defaultValue={defaults.terms ?? ""}
          />
        </div>
        {documentType === "invoice" ? (
          <div className="field">
            <label htmlFor="paymentInstructions">Payment instructions</label>
            <input
              id="paymentInstructions"
              name="paymentInstructions"
              className="input"
              defaultValue={defaults.paymentInstructions ?? ""}
            />
          </div>
        ) : null}
      </div>

      <div className="card" style={{ background: "var(--surface-muted)" }}>
        {totals ? (
          <div className="stack" style={{ gap: "6px" }}>
            <div className="split">
              <span className="muted">Subtotal</span>
              <span>{formatMoney(totals.subtotalMinor, currency)}</span>
            </div>
            <div className="split">
              <span className="muted">Line discounts</span>
              <span>−{formatMoney(totals.lineDiscountMinor, currency)}</span>
            </div>
            <div className="split">
              <span className="muted">Document discount</span>
              <span>−{formatMoney(totals.discountMinor, currency)}</span>
            </div>
            <div className="split">
              <span className="muted">Tax</span>
              <span>{formatMoney(totals.taxMinor, currency)}</span>
            </div>
            <div className="split">
              <strong>Total</strong>
              <strong>{formatMoney(totals.totalMinor, currency)}</strong>
            </div>
          </div>
        ) : (
          <p className="muted">Totals appear once the amounts are valid.</p>
        )}
        <p className="subtle">
          Preview only. The saved document is calculated on the server with the same rules.
        </p>
      </div>

      <div className="row">
        <SubmitButton pendingLabel="Saving…">{submitLabel}</SubmitButton>
      </div>
    </form>
  );
}

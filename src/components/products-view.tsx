import { listProducts, type ProductServiceRow } from "@/server/repositories/shared";
import { createProductAction, updateProductAction } from "@/server/actions/shared";
import { formatMoney, minorToMajorString } from "@/lib/money";
import { Badge, Card, EmptyState, Field } from "./ui";
import { SubmitButton } from "./submit-button";

export function ProductsView({
  organizationId,
  currency,
  basePath,
}: {
  organizationId: string;
  currency: string;
  basePath: string;
}) {
  const products = listProducts(organizationId, { includeInactive: true });

  return (
    <div className="stack">
      <Card
        title="Add a product or service"
        description="The catalog is shared: invoices, deals and review requests all use these records."
      >
        <form action={createProductAction} className="stack">
          <input type="hidden" name="returnTo" value={basePath} />
          <div className="form-grid">
            <Field label="Name" htmlFor="product-name">
              <input id="product-name" name="name" className="input" required />
            </Field>
            <Field label="Type" htmlFor="product-type">
              <select id="product-type" name="type" className="select" defaultValue="service">
                <option value="service">Service</option>
                <option value="product">Physical product</option>
              </select>
            </Field>
            <Field label={`Default price (${currency})`} htmlFor="product-price">
              <input id="product-price" name="price" className="input" defaultValue="0.00" required />
            </Field>
            <Field label="SKU" htmlFor="product-sku">
              <input id="product-sku" name="sku" className="input" />
            </Field>
          </div>
          <Field label="Description" htmlFor="product-description">
            <input id="product-description" name="description" className="input" />
          </Field>
          <div className="row">
            <SubmitButton>Add to catalog</SubmitButton>
          </div>
        </form>
      </Card>

      <Card title={`Catalog (${products.length})`}>
        {products.length === 0 ? (
          <EmptyState
            title="No products or services yet"
            description="Add the items you sell so invoices, deals and review requests can reuse them."
          />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Type</th>
                  <th>SKU</th>
                  <th className="num">Default price</th>
                  <th>Status</th>
                  <th>Edit</th>
                </tr>
              </thead>
              <tbody>
                {products.map((product: ProductServiceRow) => (
                  <tr key={product.id}>
                    <td>
                      {product.name}
                      {product.description ? <div className="subtle">{product.description}</div> : null}
                    </td>
                    <td>{product.type}</td>
                    <td>{product.sku ?? "—"}</td>
                    <td className="num">
                      {formatMoney(product.default_price_minor, product.currency)}
                    </td>
                    <td>
                      {product.is_active === 1 ? (
                        <Badge tone="success">Active</Badge>
                      ) : (
                        <Badge tone="muted">Inactive</Badge>
                      )}
                    </td>
                    <td>
                      <details>
                        <summary className="btn btn-ghost btn-sm">Edit</summary>
                        <form action={updateProductAction} className="stack" style={{ marginTop: "8px" }}>
                          <input type="hidden" name="returnTo" value={basePath} />
                          <input type="hidden" name="productId" value={product.id} />
                          <input name="name" className="input" defaultValue={product.name} required />
                          <select name="type" className="select" defaultValue={product.type}>
                            <option value="service">Service</option>
                            <option value="product">Physical product</option>
                          </select>
                          <input
                            name="price"
                            className="input"
                            defaultValue={minorToMajorString(
                              product.default_price_minor,
                              product.currency,
                            )}
                            required
                          />
                          <input name="sku" className="input" defaultValue={product.sku ?? ""} />
                          <input
                            name="description"
                            className="input"
                            defaultValue={product.description ?? ""}
                          />
                          <label className="checkbox-row">
                            <input
                              type="checkbox"
                              name="isActive"
                              defaultChecked={product.is_active === 1}
                            />
                            Active
                          </label>
                          <SubmitButton className="btn btn-secondary btn-sm">Save</SubmitButton>
                        </form>
                      </details>
                    </td>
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

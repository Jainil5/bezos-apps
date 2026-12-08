import Link from "next/link";
import { requireOrganization } from "@/server/session";
import {
  getCustomer,
  listBranches,
  listCustomers,
  listProducts,
} from "@/server/repositories/shared";
import {
  listRequestEntities,
  listReviewForms,
  listReviewRequests,
} from "@/server/repositories/reviews";
import { createReviewRequestAction } from "@/server/actions/reviews";
import {
  REVIEW_REQUEST_STATUSES,
  getReviewsSettings,
} from "@/server/services/reviews";
import { formatDateTime } from "@/lib/date";
import { feedback, query, type SearchParams } from "@/lib/feedback";
import { SubmitButton } from "@/components/submit-button";
import { Card, EmptyState, Feedback, Field, PageHeader, StatusBadge } from "@/components/ui";

export const dynamic = "force-dynamic";

const CHANNELS = ["link", "qr", "email", "whatsapp", "sms", "website", "embedded", "api"];
const CUSTOM_ENTITY_TYPES = ["staff", "branch_experience", "other"];

export default async function ReviewRequestsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { organization } = await requireOrganization();
  const params = await searchParams;
  const { notice, error } = feedback(params);
  const status = query(params, "status");
  const search = query(params, "search");

  const settings = getReviewsSettings(organization.id);
  const customers = listCustomers(organization.id, { limit: 500 });
  const branches = listBranches(organization.id);
  const products = listProducts(organization.id);
  const forms = listReviewForms(organization.id);
  const requests = listReviewRequests(organization.id, { status, search });
  const customerName = (id: string) => getCustomer(organization.id, id)?.name ?? "—";

  return (
    <div className="stack">
      <PageHeader
        title="Review requests"
        description="Create a request for a shared customer, then generate a link you can copy and share yourself."
      />

      <Feedback notice={notice} error={error} />

      <Card
        title="New request"
        description="Nothing is sent from this app. The link is created locally and you choose how to share it."
      >
        {customers.length === 0 ? (
          <EmptyState
            title="No customers yet"
            description="Review requests use the shared customer records. Add one in CRM or Invoicer first."
          />
        ) : (
          <form action={createReviewRequestAction} className="stack">
            <input type="hidden" name="returnTo" value="/reviews/requests" />
            <div className="form-grid">
              <Field label="Customer" htmlFor="request-customer">
                <select id="request-customer" name="customerId" className="select" required>
                  {customers.map((customer) => (
                    <option key={customer.id} value={customer.id}>
                      {customer.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Branch (optional)" htmlFor="request-branch">
                <select id="request-branch" name="branchId" className="select" defaultValue="">
                  <option value="">No branch</option>
                  {branches.map((branch) => (
                    <option key={branch.id} value={branch.id}>
                      {branch.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Form (optional)" htmlFor="request-form" hint="Defaults to the default form">
                <select id="request-form" name="formId" className="select" defaultValue="">
                  <option value="">Default form</option>
                  {forms.map((form) => (
                    <option key={form.id} value={form.id}>
                      {form.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Source" htmlFor="request-source" hint="Where this request came from">
                <input
                  id="request-source"
                  name="source"
                  className="input"
                  defaultValue={settings.defaultSource}
                />
              </Field>
              <Field label="Source reference" htmlFor="request-reference" hint="Order, appointment or ticket ID">
                <input id="request-reference" name="sourceReference" className="input" />
              </Field>
              <Field
                label="Preferred channel"
                htmlFor="request-channel"
                hint="Recorded on the request only — no message is delivered"
              >
                <select
                  id="request-channel"
                  name="channel"
                  className="select"
                  defaultValue={settings.defaultChannel}
                >
                  {CHANNELS.map((channel) => (
                    <option key={channel} value={channel}>
                      {channel}
                    </option>
                  ))}
                </select>
              </Field>
              <Field
                label="Consent reference"
                htmlFor="request-consent"
                hint="Where the customer's permission to be contacted is recorded"
              >
                <input id="request-consent" name="consentReference" className="input" />
              </Field>
            </div>

            <Field
              label="Products and services to review"
              htmlFor="request-products"
              hint="Hold Ctrl (or Cmd) to select several"
            >
              <select id="request-products" name="productServiceIds" className="select" multiple size={6}>
                {products.map((product) => (
                  <option key={product.id} value={product.id}>
                    {product.name}
                  </option>
                ))}
              </select>
            </Field>

            <Field
              label="Type for the other items"
              htmlFor="custom-entity-type"
              hint="Applies to every item listed below"
            >
              <select id="custom-entity-type" name="customEntityTypes" className="select" defaultValue="staff">
                {CUSTOM_ENTITY_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {type.replace(/_/g, " ")}
                  </option>
                ))}
              </select>
            </Field>

            <div className="form-grid">
              {[0, 1, 2].map((index) => (
                <Field
                  key={index}
                  label={`Other item ${index + 1}`}
                  htmlFor={`custom-entity-${index}`}
                  hint="Staff member, experience or anything else"
                >
                  <input id={`custom-entity-${index}`} name="customEntityNames" className="input" />
                </Field>
              ))}
            </div>

            <div className="row">
              <SubmitButton>Create request</SubmitButton>
            </div>
          </form>
        )}
      </Card>

      <Card title="Filter">
        <form method="get" className="row">
          <label className="label" htmlFor="status">
            Status
          </label>
          <select id="status" name="status" className="select" defaultValue={status} style={{ maxWidth: "200px" }}>
            <option value="">All statuses</option>
            {REVIEW_REQUEST_STATUSES.map((value) => (
              <option key={value} value={value}>
                {value.replace(/_/g, " ")}
              </option>
            ))}
          </select>
          <label className="label" htmlFor="search">
            Search
          </label>
          <input
            id="search"
            name="search"
            className="input"
            defaultValue={search}
            placeholder="Source or reference"
            style={{ maxWidth: "240px" }}
          />
          <button type="submit" className="btn btn-secondary btn-sm">
            Apply
          </button>
          {status || search ? (
            <Link className="btn btn-ghost btn-sm" href="/reviews/requests">
              Clear
            </Link>
          ) : null}
        </form>
      </Card>

      <Card title={`Requests (${requests.length})`}>
        {requests.length === 0 ? (
          <EmptyState title="No requests found" description="Create one above or clear the filters." />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Customer</th>
                  <th>Items</th>
                  <th>Source</th>
                  <th>Channel</th>
                  <th>Status</th>
                  <th>Created</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {requests.map((request) => (
                  <tr key={request.id}>
                    <td>{customerName(request.customer_id)}</td>
                    <td>
                      {listRequestEntities(request.id)
                        .map((entity) => entity.display_name)
                        .join(", ") || "—"}
                    </td>
                    <td>
                      {request.source}
                      {request.source_reference ? ` · ${request.source_reference}` : ""}
                    </td>
                    <td>{request.channel}</td>
                    <td>
                      <StatusBadge status={request.status} />
                    </td>
                    <td>{formatDateTime(request.created_at, organization.timezone)}</td>
                    <td>
                      <Link href={`/reviews/requests/${request.id}`}>Open</Link>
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

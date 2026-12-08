import Link from "next/link";
import { notFound } from "next/navigation";
import { requireOrganization } from "@/server/session";
import {
  getDeal,
  listDealItems,
  listDealStageHistory,
  listPipelineStages,
  listTasks,
} from "@/server/repositories/crm";
import { getCompany, getCustomer, listOrganizationUsers, listProducts } from "@/server/repositories/shared";
import { listInvoices, listQuotations } from "@/server/repositories/invoicer";
import {
  addDealLineItemAction,
  createDocumentFromDealAction,
  createTaskAction,
  moveDealAction,
  setDealOwnerAction,
} from "@/server/actions/crm";
import { formatMoney, minorToMajorString } from "@/lib/money";
import { formatDate, formatDateTime } from "@/lib/date";
import { formatQuantity } from "@/lib/quantity";
import { feedback, type SearchParams } from "@/lib/feedback";
import { SubmitButton } from "@/components/submit-button";
import { Card, EmptyState, Feedback, Field, PageHeader, Stat, StatusBadge } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function DealDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { organization } = await requireOrganization();
  const { id } = await params;
  const { notice, error } = feedback(await searchParams);
  const deal = getDeal(organization.id, id);
  if (!deal) notFound();

  const stages = listPipelineStages(deal.pipeline_id);
  const stageName = (stageId: string | null) =>
    stages.find((stage) => stage.id === stageId)?.name ?? "—";
  const items = listDealItems(deal.id);
  const history = listDealStageHistory(deal.id);
  const customer = deal.customer_id ? getCustomer(organization.id, deal.customer_id) : null;
  const company = deal.company_id ? getCompany(organization.id, deal.company_id) : null;
  const users = listOrganizationUsers(organization.id);
  const products = listProducts(organization.id);
  const invoices = listInvoices(organization.id).filter((invoice) => invoice.source_deal_id === deal.id);
  const quotations = listQuotations(organization.id).filter(
    (quotation) => quotation.source_deal_id === deal.id,
  );
  const tasks = listTasks(organization.id, { dealId: deal.id });

  return (
    <div className="stack">
      <PageHeader
        title={deal.title}
        description={`${customer?.name ?? "No customer linked"} · stage ${stageName(deal.stage_id)}`}
      >
        <StatusBadge status={deal.status} />
        <Link className="btn btn-secondary" href="/crm/deals">
          Back to pipeline
        </Link>
      </PageHeader>

      <Feedback notice={notice} error={error} />

      <div className="grid grid-4">
        <Stat label="Value" value={formatMoney(deal.value_minor, deal.currency)} />
        <Stat label="Probability" value={`${deal.probability}%`} />
        <Stat label="Expected close" value={formatDate(deal.expected_close_date, organization.timezone)} />
        <Stat label="Stage changes" value={history.length} />
      </div>

      <div className="grid grid-2">
        <Card title="Move stage" description="Moving to a won or lost stage closes the deal and stores the reason.">
          <form action={moveDealAction} className="stack">
            <input type="hidden" name="dealId" value={deal.id} />
            <input type="hidden" name="returnTo" value={`/crm/deals/${deal.id}`} />
            <Field label="Stage" htmlFor="stageId">
              <select id="stageId" name="stageId" className="select" defaultValue={deal.stage_id}>
                {stages.map((stage) => (
                  <option key={stage.id} value={stage.id}>
                    {stage.name}
                    {stage.is_closed_won ? " (won)" : stage.is_closed_lost ? " (lost)" : ""}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Reason" htmlFor="outcomeReason">
              <input id="outcomeReason" name="outcomeReason" className="input" defaultValue={deal.outcome_reason ?? ""} />
            </Field>
            <div className="row">
              <SubmitButton>Move deal</SubmitButton>
            </div>
          </form>
          {deal.outcome_reason ? (
            <p className="subtle">Outcome reason: {deal.outcome_reason}</p>
          ) : null}
        </Card>

        <Card title="Ownership" description="The owner must belong to this business.">
          <form action={setDealOwnerAction} className="stack">
            <input type="hidden" name="dealId" value={deal.id} />
            <input type="hidden" name="returnTo" value={`/crm/deals/${deal.id}`} />
            <Field label="Owner" htmlFor="deal-owner">
              <select
                id="deal-owner"
                name="ownerUserId"
                className="select"
                defaultValue={deal.owner_user_id ?? ""}
              >
                <option value="">Unassigned</option>
                {users.map((user) => (
                  <option key={user.id} value={user.id}>
                    {user.display_name}
                  </option>
                ))}
              </select>
            </Field>
            <div className="row">
              <SubmitButton className="btn btn-secondary">Save owner</SubmitButton>
            </div>
          </form>
          {company ? (
            <p className="subtle">
              Company: <Link href={`/crm/companies/${company.id}`}>{company.name}</Link>
            </p>
          ) : null}
          {deal.lead_id ? (
            <p className="subtle">
              Created from <Link href="/crm/leads">a converted lead</Link>.
            </p>
          ) : null}
        </Card>

        <Card title="Create in Invoicer" description="Money always lives in Invoicer. These create drafts.">
          <div className="row">
            <form action={createDocumentFromDealAction}>
              <input type="hidden" name="dealId" value={deal.id} />
              <input type="hidden" name="documentType" value="quotation" />
              <input type="hidden" name="returnTo" value={`/crm/deals/${deal.id}`} />
              <SubmitButton className="btn btn-secondary">Create quotation</SubmitButton>
            </form>
            <form action={createDocumentFromDealAction}>
              <input type="hidden" name="dealId" value={deal.id} />
              <input type="hidden" name="documentType" value="invoice" />
              <input type="hidden" name="returnTo" value={`/crm/deals/${deal.id}`} />
              <SubmitButton className="btn btn-secondary">Create invoice</SubmitButton>
            </form>
          </div>
          {!customer ? (
            <p className="muted">Link a customer to this deal before creating a document.</p>
          ) : null}
          {quotations.length > 0 || invoices.length > 0 ? (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Document</th>
                    <th>Status</th>
                    <th className="num">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {quotations.map((quotation) => (
                    <tr key={quotation.id}>
                      <td>
                        <Link href={`/invoicer/quotations/${quotation.id}`}>
                          {quotation.quotation_number}
                        </Link>
                      </td>
                      <td>
                        <StatusBadge status={quotation.status} />
                      </td>
                      <td className="num">{formatMoney(quotation.total_minor, quotation.currency)}</td>
                    </tr>
                  ))}
                  {invoices.map((invoice) => (
                    <tr key={invoice.id}>
                      <td>
                        <Link href={`/invoicer/invoices/${invoice.id}`}>{invoice.invoice_number}</Link>
                      </td>
                      <td>
                        <StatusBadge status={invoice.status} />
                      </td>
                      <td className="num">{formatMoney(invoice.total_minor, invoice.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </Card>
      </div>

      <Card title="Line items" description="Adding items updates the deal value.">
        {items.length === 0 ? (
          <EmptyState
            title="No line items"
            description="Without line items, documents are created from the deal title and value."
          />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Description</th>
                  <th className="num">Qty</th>
                  <th className="num">Unit price</th>
                  <th className="num">Amount</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id}>
                    <td>{item.description}</td>
                    <td className="num">{formatQuantity(item.quantity_milli)}</td>
                    <td className="num">{formatMoney(item.unit_price_minor, deal.currency)}</td>
                    <td className="num">{formatMoney(item.amount_minor, deal.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <form action={addDealLineItemAction} className="stack">
          <input type="hidden" name="dealId" value={deal.id} />
          <input type="hidden" name="returnTo" value={`/crm/deals/${deal.id}`} />
          <div className="form-grid">
            <Field label="Product or service" htmlFor="deal-item-product">
              <select id="deal-item-product" name="productServiceId" className="select" defaultValue="">
                <option value="">Custom line</option>
                {products.map((product) => (
                  <option key={product.id} value={product.id}>
                    {product.name} ({minorToMajorString(product.default_price_minor, product.currency)})
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Description" htmlFor="deal-item-description">
              <input id="deal-item-description" name="description" className="input" required />
            </Field>
            <Field label="Quantity" htmlFor="deal-item-quantity">
              <input id="deal-item-quantity" name="quantity" className="input" defaultValue="1" />
            </Field>
            <Field label={`Unit price (${deal.currency})`} htmlFor="deal-item-price">
              <input id="deal-item-price" name="unitPrice" className="input" defaultValue="0" />
            </Field>
          </div>
          <div className="row">
            <SubmitButton className="btn btn-secondary">Add line item</SubmitButton>
          </div>
        </form>
      </Card>

      <div className="grid grid-2">
        <Card title="Tasks">
          {tasks.length === 0 ? (
            <p className="muted">No tasks linked to this deal.</p>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Task</th>
                    <th>Due</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {tasks.map((task) => (
                    <tr key={task.id}>
                      <td>{task.title}</td>
                      <td>{formatDate(task.due_at, organization.timezone)}</td>
                      <td>
                        <StatusBadge status={task.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <form action={createTaskAction} className="stack">
            <input type="hidden" name="dealId" value={deal.id} />
            <input type="hidden" name="customerId" value={deal.customer_id ?? ""} />
            <input type="hidden" name="returnTo" value={`/crm/deals/${deal.id}`} />
            <div className="form-grid">
              <Field label="Task" htmlFor="deal-task-title">
                <input id="deal-task-title" name="title" className="input" required />
              </Field>
              <Field label="Due date" htmlFor="deal-task-due">
                <input id="deal-task-due" name="dueDate" type="date" className="input" />
              </Field>
            </div>
            <div className="row">
              <SubmitButton className="btn btn-secondary">Add task</SubmitButton>
            </div>
          </form>
        </Card>

        <Card title="Stage history">
          {history.length === 0 ? (
            <p className="muted">No stage changes recorded.</p>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>When</th>
                    <th>From</th>
                    <th>To</th>
                  </tr>
                </thead>
                <tbody>
                  {history.map((entry) => (
                    <tr key={entry.id}>
                      <td>{formatDateTime(entry.created_at, organization.timezone)}</td>
                      <td>{entry.from_stage_id ? stageName(entry.from_stage_id) : "Created"}</td>
                      <td>{stageName(entry.to_stage_id)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      {deal.notes ? (
        <Card title="Notes">
          <p>{deal.notes}</p>
        </Card>
      ) : null}
    </div>
  );
}

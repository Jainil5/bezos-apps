import Link from "next/link";
import { requireOrganization } from "@/server/session";
import {
  listCampaignRecipients,
  listCampaigns,
  listMessageTemplates,
} from "@/server/repositories/crm-comms";
import { listCustomers } from "@/server/repositories/shared";
import {
  completeCampaignAction,
  createCampaignAction,
  createTemplateAction,
} from "@/server/actions/crm";
import { formatDateTime } from "@/lib/date";
import { feedback, type SearchParams } from "@/lib/feedback";
import { SubmitButton } from "@/components/submit-button";
import { Card, EmptyState, Feedback, Field, PageHeader, StatusBadge } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function CampaignsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { organization } = await requireOrganization();
  const { notice, error } = feedback(await searchParams);
  const templates = listMessageTemplates(organization.id);
  const campaigns = listCampaigns(organization.id);
  const customers = listCustomers(organization.id, { limit: 500 });

  return (
    <div className="stack">
      <PageHeader
        title="Templates & campaigns"
        description="Campaigns are drafts with a planned audience. Nothing is sent and no delivery status exists."
      />

      <Feedback notice={notice} error={error} />

      <div className="grid grid-2">
        <Card title="New template">
          <form action={createTemplateAction} className="stack">
            <input type="hidden" name="returnTo" value="/crm/campaigns" />
            <div className="form-grid">
              <Field label="Name" htmlFor="template-name">
                <input id="template-name" name="name" className="input" required />
              </Field>
              <Field label="Channel" htmlFor="template-channel">
                <select id="template-channel" name="channel" className="select" defaultValue="email">
                  <option value="email">email</option>
                  <option value="whatsapp">whatsapp</option>
                  <option value="sms">sms</option>
                </select>
              </Field>
            </div>
            <Field label="Subject" htmlFor="template-subject">
              <input id="template-subject" name="subject" className="input" />
            </Field>
            <Field label="Body" htmlFor="template-body">
              <textarea id="template-body" name="body" className="textarea" rows={4} required />
            </Field>
            <div className="row">
              <SubmitButton className="btn btn-secondary">Save template</SubmitButton>
            </div>
          </form>
        </Card>

        <Card title="New campaign draft">
          <form action={createCampaignAction} className="stack">
            <input type="hidden" name="returnTo" value="/crm/campaigns" />
            <div className="form-grid">
              <Field label="Name" htmlFor="campaign-name">
                <input id="campaign-name" name="name" className="input" required />
              </Field>
              <Field label="Channel" htmlFor="campaign-channel">
                <select id="campaign-channel" name="channel" className="select" defaultValue="email">
                  <option value="email">email</option>
                  <option value="whatsapp">whatsapp</option>
                  <option value="sms">sms</option>
                </select>
              </Field>
              <Field label="Template" htmlFor="campaign-template">
                <select id="campaign-template" name="templateId" className="select" defaultValue="">
                  <option value="">None</option>
                  {templates.map((template) => (
                    <option key={template.id} value={template.id}>
                      {template.name}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <Field
              label="Planned audience"
              htmlFor="campaign-audience"
              hint="Hold Ctrl or Cmd to select several contacts."
            >
              <select id="campaign-audience" name="customerIds" className="select" multiple size={6}>
                {customers.map((customer) => (
                  <option key={customer.id} value={customer.id}>
                    {customer.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Notes" htmlFor="campaign-notes">
              <input id="campaign-notes" name="notes" className="input" />
            </Field>
            <div className="row">
              <SubmitButton>Save campaign draft</SubmitButton>
            </div>
          </form>
        </Card>
      </div>

      <Card title={`Templates (${templates.length})`}>
        {templates.length === 0 ? (
          <EmptyState title="No templates" description="Save a template to reuse wording." />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Channel</th>
                  <th>Subject</th>
                  <th>Body</th>
                </tr>
              </thead>
              <tbody>
                {templates.map((template) => (
                  <tr key={template.id}>
                    <td>{template.name}</td>
                    <td>{template.channel}</td>
                    <td>{template.subject ?? "—"}</td>
                    <td>{template.body}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title={`Campaigns (${campaigns.length})`}>
        {campaigns.length === 0 ? (
          <EmptyState title="No campaigns" description="Create a draft to plan an audience." />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Channel</th>
                  <th>Planned recipients</th>
                  <th>Status</th>
                  <th>Created</th>
                  <th>Mark</th>
                </tr>
              </thead>
              <tbody>
                {campaigns.map((campaign) => (
                  <tr key={campaign.id}>
                    <td>
                      <Link href={`/crm/campaigns/${campaign.id}`}>{campaign.name}</Link>
                      {campaign.notes ? <div className="subtle">{campaign.notes}</div> : null}
                    </td>
                    <td>{campaign.channel}</td>
                    <td className="num">{listCampaignRecipients(campaign.id).length}</td>
                    <td>
                      <StatusBadge status={campaign.status} />
                    </td>
                    <td>{formatDateTime(campaign.created_at, organization.timezone)}</td>
                    <td>
                      {campaign.status === "draft" ? (
                        <form action={completeCampaignAction}>
                          <input type="hidden" name="campaignId" value={campaign.id} />
                          <input type="hidden" name="returnTo" value="/crm/campaigns" />
                          <SubmitButton className="btn btn-secondary btn-sm">
                            Mark manually completed
                          </SubmitButton>
                        </form>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="subtle">
          “Manually completed” only records that you finished the campaign outside this app. It is
          not a delivery report.
        </p>
      </Card>
    </div>
  );
}

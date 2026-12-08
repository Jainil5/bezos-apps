import Link from "next/link";
import { notFound } from "next/navigation";
import { requireOrganization } from "@/server/session";
import {
  getCampaign,
  getMessageTemplate,
  listCampaignAudience,
} from "@/server/repositories/crm-comms";
import { listCustomers } from "@/server/repositories/shared";
import {
  addCampaignAudienceAction,
  completeCampaignAction,
  removeCampaignAudienceAction,
} from "@/server/actions/crm";
import { renderTemplate, TEMPLATE_PLACEHOLDERS } from "@/lib/template";
import { formatDateTime } from "@/lib/date";
import { feedback, type SearchParams } from "@/lib/feedback";
import { SubmitButton } from "@/components/submit-button";
import { Card, EmptyState, Feedback, Field, PageHeader, StatusBadge } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function CampaignDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { organization } = await requireOrganization();
  const { id } = await params;
  const { notice, error } = feedback(await searchParams);
  const campaign = getCampaign(organization.id, id);
  if (!campaign) notFound();

  const template = campaign.template_id
    ? getMessageTemplate(organization.id, campaign.template_id)
    : null;
  const audience = listCampaignAudience(campaign.id);
  const audienceIds = new Set(audience.map((member) => member.customer_id));
  const customers = listCustomers(organization.id, { limit: 500 }).filter(
    (customer) => !audienceIds.has(customer.id),
  );
  const back = `/crm/campaigns/${campaign.id}`;

  return (
    <div className="stack">
      <PageHeader
        title={campaign.name}
        description={`${campaign.channel} campaign draft · nothing is sent from this app`}
      >
        <StatusBadge status={campaign.status} />
        <Link className="btn btn-secondary" href="/crm/campaigns">
          Back to campaigns
        </Link>
      </PageHeader>

      <Feedback notice={notice} error={error} />

      {campaign.notes ? (
        <Card title="Notes">
          <p>{campaign.notes}</p>
        </Card>
      ) : null}

      <Card
        title={`Planned audience (${audience.length})`}
        description="These are planned recipients only. Adding or removing someone never sends a message."
      >
        {audience.length === 0 ? (
          <EmptyState
            title="No planned recipients"
            description="Add contacts below to plan who this campaign is for."
          />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Contact</th>
                  <th>Email</th>
                  <th>Phone</th>
                  <th>Status</th>
                  <th>Remove</th>
                </tr>
              </thead>
              <tbody>
                {audience.map((member) => (
                  <tr key={member.customer_id}>
                    <td>
                      <Link href={`/crm/contacts/${member.customer_id}`}>{member.name}</Link>
                      {member.company_name ? (
                        <div className="subtle">{member.company_name}</div>
                      ) : null}
                    </td>
                    <td>{member.email ?? "—"}</td>
                    <td>{member.phone ?? "—"}</td>
                    <td>
                      <StatusBadge status={member.status} />
                    </td>
                    <td>
                      <form action={removeCampaignAudienceAction}>
                        <input type="hidden" name="campaignId" value={campaign.id} />
                        <input type="hidden" name="customerId" value={member.customer_id} />
                        <input type="hidden" name="returnTo" value={back} />
                        <SubmitButton className="btn btn-ghost btn-sm">Remove</SubmitButton>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {customers.length === 0 ? (
          <p className="muted">Every contact is already in this audience.</p>
        ) : (
          <form action={addCampaignAudienceAction} className="row" style={{ marginTop: "12px" }}>
            <input type="hidden" name="campaignId" value={campaign.id} />
            <input type="hidden" name="returnTo" value={back} />
            <Field label="Add a contact" htmlFor="audience-customer">
              <select id="audience-customer" name="customerId" className="select" required>
                {customers.map((customer) => (
                  <option key={customer.id} value={customer.id}>
                    {customer.name}
                  </option>
                ))}
              </select>
            </Field>
            <SubmitButton className="btn btn-secondary">Add to audience</SubmitButton>
          </form>
        )}
      </Card>

      <Card
        title="Message preview"
        description={
          template
            ? `Rendered from the stored template “${template.name}”. Placeholders: ${TEMPLATE_PLACEHOLDERS.map((value) => `{{${value}}}`).join(", ")}.`
            : "This campaign has no template, so there is nothing to preview."
        }
      >
        {!template ? (
          <EmptyState
            title="No template selected"
            description="Pick a template when creating a campaign to preview the wording."
          />
        ) : audience.length === 0 ? (
          <EmptyState
            title="No recipients to preview for"
            description="Add a planned recipient to see the message they would receive."
          />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Recipient</th>
                  <th>Subject</th>
                  <th>Message</th>
                </tr>
              </thead>
              <tbody>
                {audience.map((member) => (
                  <tr key={member.customer_id}>
                    <td>{member.name}</td>
                    <td>
                      {template.subject
                        ? renderTemplate(template.subject, {
                            name: member.name,
                            email: member.email,
                            phone: member.phone,
                            company: member.company_name,
                          })
                        : "—"}
                    </td>
                    <td>
                      {renderTemplate(template.body, {
                        name: member.name,
                        email: member.email,
                        phone: member.phone,
                        company: member.company_name,
                      })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="subtle">
          This preview is generated locally from the stored template. No message has been sent.
        </p>
      </Card>

      <Card title="Campaign status">
        <p className="subtle">
          Created {formatDateTime(campaign.created_at, organization.timezone)}.
        </p>
        {campaign.status === "draft" ? (
          <form action={completeCampaignAction}>
            <input type="hidden" name="campaignId" value={campaign.id} />
            <input type="hidden" name="returnTo" value={back} />
            <SubmitButton className="btn btn-secondary">Mark manually completed</SubmitButton>
          </form>
        ) : null}
        <p className="subtle">
          “Manually completed” only records that you finished the campaign outside this app. It is
          not a delivery report.
        </p>
      </Card>
    </div>
  );
}

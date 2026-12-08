import { requireOrganization } from "@/server/session";
import { Card, PageHeader } from "@/components/ui";

export const dynamic = "force-dynamic";

const INTEGRATIONS = [
  {
    title: "Google Business Profile",
    detail:
      "Monitor public reviews, consolidate them with privately collected feedback, draft replies and track ratings over time.",
  },
  {
    title: "Facebook and other review platforms",
    detail: "Same capabilities for other supported public review sources.",
  },
  {
    title: "WhatsApp Business API",
    detail:
      "Official delivery of review requests, with consent and communication-preference tracking, opt-out handling, provider policy compliance, retry limits and delivery logs.",
  },
  {
    title: "Email and SMS providers",
    detail: "Delivery, bounces and delivery logs for review request messages.",
  },
  {
    title: "POS, ecommerce, appointment and ERP systems",
    detail: "Create review requests automatically from an order, appointment or installation.",
  },
  {
    title: "Webhooks and public API",
    detail: "Let external systems create requests and subscribe to review events.",
  },
];

export default async function ReviewsIntegrationsPage() {
  await requireOrganization();

  return (
    <div className="stack">
      <PageHeader
        title="Integrations"
        description="None of these are connected in this local release. They are listed so the plan is visible, not to imply they work."
      />

      <div className="grid grid-2">
        {INTEGRATIONS.map((integration) => (
          <Card key={integration.title} title={integration.title}>
            <div className="coming-soon">
              <p style={{ marginTop: 0 }}>{integration.detail}</p>
              <span className="badge badge-muted">Coming later</span>
            </div>
          </Card>
        ))}
      </div>

      <Card title="What works today">
        <ul className="stack" style={{ gap: "6px", margin: 0, paddingLeft: "18px" }}>
          <li>A copyable review URL for every request, generated locally.</li>
          <li>A mobile-first public review page that needs no customer account.</li>
          <li>Manual status tracking: draft, link created, opened, submitted, expired, cancelled.</li>
          <li>QR codes can be produced from the link with any QR tool — nothing is generated in-app yet.</li>
        </ul>
      </Card>

      <Card title="Fair collection">
        <p className="subtle">
          When public review platforms are connected, every customer must get the same fair
          opportunity to leave public feedback. Rating-based gating — sending only happy customers
          to public review sites — is not used and will not be added.
        </p>
      </Card>
    </div>
  );
}

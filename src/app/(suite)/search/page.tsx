import Link from "next/link";
import { requireOrganization } from "@/server/session";
import { searchWorkspace, type SearchHit } from "@/server/repositories/search";
import { query, type SearchParams } from "@/lib/feedback";
import { Card, EmptyState, PageHeader } from "@/components/ui";

export const dynamic = "force-dynamic";

const KIND_LABELS: Record<SearchHit["kind"], string> = {
  customer: "Contact",
  company: "Company",
  product: "Product or service",
  invoice: "Invoice",
  quotation: "Quotation",
  deal: "Deal",
  lead: "Lead",
  task: "Task",
  conversation: "Conversation",
  review_request: "Review request",
};

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { organization } = await requireOrganization();
  const params = await searchParams;
  const term = query(params, "q");
  const hits = term ? searchWorkspace(organization.id, term) : [];

  return (
    <div className="stack">
      <PageHeader
        title="Search"
        description="Searches the records stored for this business across Invoicer, CRM and Reviews AI."
      />

      <Card title="Find something">
        <form method="get" className="row">
          <input
            type="search"
            name="q"
            className="input"
            style={{ maxWidth: "360px" }}
            defaultValue={term}
            placeholder="Name, number, title or note"
            aria-label="Search term"
          />
          <button type="submit" className="btn btn-secondary btn-sm">
            Search
          </button>
        </form>
        <p className="subtle">Enter at least two characters.</p>
      </Card>

      <Card title={term ? `Results for “${term}” (${hits.length})` : "Results"}>
        {!term ? (
          <EmptyState title="Nothing searched yet" description="Type a term above to look across the suite." />
        ) : hits.length === 0 ? (
          <EmptyState
            title="No matches"
            description="Nothing stored for this business matches that term."
          />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Type</th>
                  <th>Match</th>
                  <th>Detail</th>
                </tr>
              </thead>
              <tbody>
                {hits.map((hit) => (
                  <tr key={`${hit.kind}-${hit.id}`}>
                    <td>{KIND_LABELS[hit.kind]}</td>
                    <td>
                      <Link href={hit.href}>{hit.title}</Link>
                    </td>
                    <td>{hit.detail ?? "—"}</td>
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

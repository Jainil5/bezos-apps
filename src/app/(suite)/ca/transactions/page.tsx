import Link from "next/link";
import { requireCaContext } from "@/server/ca/context";
import {
  countTransactions,
  listAccounts,
  listCategories,
  listClients,
  listStatements,
  listTransactions,
} from "@/server/ca/repositories/ledger";
import { reviewStats } from "@/server/ca/services/analytics";
import { caDate, caMoney } from "@/lib/ca-display";
import { feedback, query, type SearchParams } from "@/lib/feedback";
import { Badge, Card, EmptyState, Feedback, Field, PageHeader, Stat } from "@/components/ui";
import { CaTxTable } from "@/components/ca-ui";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 100;
const SORTS: Record<string, string> = {
  date_desc: "Newest first",
  date_asc: "Oldest first",
  amount_desc: "Largest amount",
  confidence_asc: "Least confident",
};

/**
 * The ledger itself — the table the product promises is auditable. Filters are query
 * params so any view can be shared, exported, or reproduced by the CSV endpoint, which
 * runs the same filter builder over the same rows.
 */
export default async function CaLedgerPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { firm } = await requireCaContext();
  const params = await searchParams;
  const { notice, error } = feedback(params);

  const clientId = query(params, "clientId");
  const accountId = query(params, "accountId");
  const statementId = query(params, "statementId");
  const categoryId = query(params, "categoryId");
  const reviewStatus = query(params, "reviewStatus");
  const direction = query(params, "direction");
  const from = query(params, "from");
  const to = query(params, "to");
  const search = query(params, "search");
  const minDebit = query(params, "minDebit");
  const sort = SORTS[query(params, "sort")] ? query(params, "sort") : "date_desc";
  const page = Math.max(1, Number(query(params, "page") || "1") || 1);

  const filters = {
    clientId: clientId || null,
    accountId: accountId || null,
    statementId: statementId || null,
    categoryId: categoryId || null,
    reviewStatus: reviewStatus || null,
    direction: direction || null,
    from: from || null,
    to: to || null,
    search: search || null,
    minDebitMinor: minDebit ? Math.round(Number(minDebit.replace(/[₹,\s]/g, "")) * 100) || null : null,
  };

  const total = countTransactions(firm.id, filters);
  const rows = listTransactions(firm.id, { ...filters, sort, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE });
  const clients = listClients(firm.id);
  const accounts = listAccounts(firm.id);
  const statements = listStatements(firm.id, { clientId: clientId || null, limit: 40 });
  const categories = new Map(listCategories(firm.id).map((row) => [row.id, row]));
  const clientNames = new Map(clients.map((row) => [row.id, row.name]));
  const stats = reviewStats(firm.id, { clientId: clientId || null });

  const debits = rows.reduce((sum, row) => sum + row.debit_minor, 0);
  const credits = rows.reduce((sum, row) => sum + row.credit_minor, 0);
  const transfers = rows.filter((row) => row.is_transfer === 1).length;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const exportQuery = new URLSearchParams();
  for (const [key, value] of Object.entries({
    clientId,
    accountId,
    statementId,
    categoryId,
    reviewStatus,
    direction,
    from,
    to,
    search,
    minDebit,
  })) {
    if (value) exportQuery.set(key, value);
  }

  return (
    <div className="stack">
      <PageHeader
        title="Ledger"
        description={`${total.toLocaleString("en-IN")} line(s) match these filters. Every one of them points back at a statement, page and line.`}
      >
        <a className="btn btn-secondary" href={`/api/ca/ledger?${exportQuery.toString()}`}>
          Download CSV
        </a>
        <Link className="btn btn-ghost" href="/ca/ask">
          Ask instead
        </Link>
      </PageHeader>

      <Feedback notice={notice} error={error} />

      <Card title="Filters">
        <form method="get" className="form-grid">
          <Field label="Client" htmlFor="clientId">
            <select id="clientId" name="clientId" className="select" defaultValue={clientId}>
            <option value="">All clients</option>
            {clients.map((row) => (
              <option key={row.id} value={row.id}>
                {row.name}
              </option>
            ))}
          </select>
          </Field>
          <Field label="Account" htmlFor="accountId">
            <select id="accountId" name="accountId" className="select" defaultValue={accountId}>
            <option value="">All accounts</option>
            {accounts.map((row) => (
              <option key={row.id} value={row.id}>
                {row.bank_name} ****{row.account_masked ?? "—"}
              </option>
            ))}
          </select>
          </Field>
          <Field label="Statement" htmlFor="statementId">
            <select id="statementId" name="statementId" className="select" defaultValue={statementId}>
            <option value="">All statements</option>
            {statements.map((row) => (
              <option key={row.id} value={row.id}>
                {row.file_name}
              </option>
            ))}
          </select>
          </Field>
          <Field label="Category" htmlFor="categoryId">
            <select id="categoryId" name="categoryId" className="select" defaultValue={categoryId}>
            <option value="">Any category</option>
            {[...categories.values()].map((row) => (
              <option key={row.id} value={row.id}>
                {row.parent_id ? "— " : ""}
                {row.name} ({row.grp}){row.is_active === 0 ? " retired" : ""}
              </option>
            ))}
          </select>
          </Field>
          <Field label="Review status" htmlFor="reviewStatus">
            <select id="reviewStatus" name="reviewStatus" className="select" defaultValue={reviewStatus}>
            <option value="">Any</option>
            <option value="pending">pending</option>
            <option value="flagged">flagged</option>
            <option value="auto">auto-closed</option>
            <option value="reviewed">reviewed</option>
          </select>
          </Field>
          <Field label="Side" htmlFor="direction">
            <select id="direction" name="direction" className="select" defaultValue={direction}>
            <option value="">Both</option>
            <option value="debit">Money out</option>
            <option value="credit">Money in</option>
            <option value="transfer">Own-account transfers</option>
          </select>
          </Field>
          <Field label="From" htmlFor="from">
            <input id="from" name="from" type="date" className="input" defaultValue={from} />
          </Field>
          <Field label="To" htmlFor="to">
            <input id="to" name="to" type="date" className="input" defaultValue={to} />
          </Field>
          <Field label="Narration / reference" htmlFor="search">
            <input id="search" name="search" className="input" defaultValue={search} placeholder="NEFT NORTHSIDE" />
          </Field>
          <Field label="Minimum payment" htmlFor="minDebit">
            <input id="minDebit" name="minDebit" className="input" defaultValue={minDebit} placeholder="50000" />
          </Field>
          <Field label="Order" htmlFor="sort">
            <select id="sort" name="sort" className="select" defaultValue={sort}>
            {Object.entries(SORTS).map(([optionValue, optionLabel]) => (
                <option key={optionValue} value={optionValue}>
                  {optionLabel}
                </option>
              ))}
            </select>
          </Field>
          <div className="row">
            <button type="submit" className="btn btn-secondary btn-sm">
              Apply
            </button>
            <Link className="btn btn-ghost btn-sm" href="/ca/transactions">
              Reset
            </Link>
          </div>
        </form>
      </Card>

      <div className="grid grid-4">
        <Stat label="Matching lines" value={total.toLocaleString("en-IN")} hint={`page ${page} of ${pageCount}`} />
        <Stat label="Money out (this page)" value={caMoney(debits, firm.currency)} />
        <Stat label="Money in (this page)" value={caMoney(credits, firm.currency)} />
        <Stat
          label="Transfers"
          value={`${transfers} of ${rows.length}`}
          hint={`${stats.pending + stats.flagged} still open for this client`}
        />
      </div>

      <Card title="Rows">
        {rows.length === 0 ? (
          <EmptyState
            title="Nothing matches"
            description="Widen the filters, or ingest a statement if this period has not been filed yet."
          >
            <Link className="btn btn-primary" href="/ca/upload">
              Statements
            </Link>
          </EmptyState>
        ) : (
          <CaTxTable
            rows={rows}
            currency={firm.currency}
            categories={categories}
            thresholdBps={firm.confidence_threshold_bps}
            clients={clientId ? undefined : clientNames}
          />
        )}
      </Card>

      {pageCount > 1 ? (
        <div className="row pagination">
          {Array.from({ length: Math.min(pageCount, 8) }, (_, index) => index + 1).map((number) => {
            const next = new URLSearchParams();
            for (const [key, value] of Object.entries({
              clientId,
              accountId,
              statementId,
              categoryId,
              reviewStatus,
              direction,
              from,
              to,
              search,
              minDebit,
              sort,
            })) {
              if (value) next.set(key, value);
            }
            next.set("page", String(number));
            return (
              <Link key={number} href={`/ca/transactions?${next.toString()}`} className={number === page ? "btn btn-sm btn-secondary" : "btn btn-sm btn-ghost"}>
                {number}
              </Link>
            );
          })}
          <Badge tone="muted">
            {PAGE_SIZE} rows per page · {total.toLocaleString("en-IN")} total
          </Badge>
        </div>
      ) : null}

      <Card title="Reading a row">
        <p className="muted" style={{ margin: 0 }}>
          Money out / Money in are the debit and credit columns of the statement, stored as whole paise and never
          recomputed from a running balance. The source column is the statement and the page/line the parser read —
          <Link href={`/ca/upload?statementId=${rows[0]?.statement_id ?? ""}`}> open one</Link> to see the balance
          check that proved the lines were complete ({caDate(rows[0]?.posted_on)} is the newest date shown).
        </p>
      </Card>
    </div>
  );
}

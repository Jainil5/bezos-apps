import { getCurrentSession } from "@/server/session";
import { listCustomers } from "@/server/repositories/shared";
import { csvResponse, toCsv } from "@/server/services/csv";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  const session = await getCurrentSession();
  if (!session) return new Response("Sign in required", { status: 401 });
  const { organization } = session;

  const customers = listCustomers(organization.id, { limit: 10_000 });
  const rows: (string | number | null)[][] = [
    ["name", "email", "phone", "company", "notes", "created_at"],
    ...customers.map((customer) => [
      customer.name,
      customer.email,
      customer.phone,
      customer.company_name,
      customer.notes,
      customer.created_at,
    ]),
  ];

  return csvResponse(toCsv(rows), `customers-${new Date().toISOString().slice(0, 10)}.csv`);
}

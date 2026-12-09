import { resolveApiCaller } from "@/server/ca/api-auth";
import { AGENT_EXAMPLES, askAgent, recentQuestions } from "@/server/ca/services/agent";

export const dynamic = "force-dynamic";

/**
 * POST /api/ca/ask — the agent boundary, kept separate from the ingest API on purpose.
 *
 * The user's question arrives here, and the answer that goes back carries the SQL and the
 * rows behind it, because an analytics answer nobody can re-run is not an answer. In this
 * build the question → query step is deterministic; pointing it at a real model replaces
 * only that step (see api-setup.md), while this route's contract stays the same so the
 * caller never has to trust a sentence.
 *
 * Body: { "question": "...", "client_id": "clt_..." (optional) }
 * Auth: session cookie, or x-ca-ingest-token with firm_id / organization_id.
 */

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

function error(code: string, message: string, status: number): Response {
  return json({ ok: false, code, error: message }, status);
}

export async function GET(request: Request): Promise<Response> {
  const auth = await resolveApiCaller(request);
  if ("failure" in auth) return error(auth.failure.code, auth.failure.message, auth.failure.status);
  const firm = auth.caller.firm;
  return json({
    ok: true,
    firm_id: firm.id,
    examples: AGENT_EXAMPLES,
    recent: recentQuestions(firm.id, 10).map((row) => ({
      question: row.question,
      intent: row.intent,
      status: row.status,
      asked_at: row.created_at,
    })),
  });
}

export async function POST(request: Request): Promise<Response> {
  let body: unknown;
  try {
    body = JSON.parse(await request.text());
  } catch {
    return error("bad_request", "Body is not valid JSON", 400);
  }
  const record: Record<string, unknown> = body && typeof body === "object" && !Array.isArray(body)
    ? (body as Record<string, unknown>)
    : {};

  const auth = await resolveApiCaller(request, record);
  if ("failure" in auth) return error(auth.failure.code, auth.failure.message, auth.failure.status);
  const { firm, actorId } = auth.caller;

  const question = typeof record.question === "string" ? record.question.trim() : "";
  if (!question) return error("bad_request", "question is required", 400);
  if (question.length > 500) return error("bad_request", "Keep the question under 500 characters", 400);
  const clientId = typeof record.client_id === "string" && record.client_id.trim() ? record.client_id.trim() : null;

  const answer = askAgent({
    firmId: firm.id,
    question,
    clientId,
    currency: firm.currency,
    actorId,
  });

  return json(
    {
      ok: answer.status === "answered",
      status: answer.status,
      question: answer.question,
      intent: answer.intent,
      headline: answer.headline,
      explanation: answer.explanation,
      range: answer.range,
      query: { sql: answer.sql, params: answer.params },
      columns: answer.columns,
      rows: answer.rows,
      caveats: answer.caveats,
      suggestions: answer.suggestions,
      asked_at: answer.askedAt,
    },
    answer.status === "answered" ? 200 : 422,
  );
}

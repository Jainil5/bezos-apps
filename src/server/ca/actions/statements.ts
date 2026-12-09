"use server";

import { requireCaContext } from "@/server/ca/context";
import { ingestStatement } from "@/server/ca/services/ingest";
import {
  normaliseParsedStatement,
  parseStatementCsv,
  sampleStatementSource,
} from "@/server/ca/services/parser";
import { categorizeStatement } from "@/server/ca/services/categorize";
import { validateAndPersist } from "@/server/ca/services/validation";
import { done, fail, optional, returnTo, text } from "@/server/actions/common";
import { minorToMajorString } from "@/lib/money";

const MAX_CSV_BYTES = 6 * 1024 * 1024;
const SAMPLE_OPENING_MINOR = 25_00_00_00; // ₹2,50,000.00

/**
 * Statement ingest actions.
 *
 * Every path ends in the same place: the parser contract, then ingestStatement(). A CSV
 * upload is read here only to be handed to the same normaliser the parser backend will
 * post into, so the demo and the production integration exercise one code path.
 */

export async function uploadStatementAction(formData: FormData): Promise<void> {
  const { firm, actor } = await requireCaContext();
  const back = returnTo(formData, "/ca/upload");
  let notice = "";
  try {
    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) throw new Error("Choose a bank statement CSV to upload");
    if (file.size > MAX_CSV_BYTES) throw new Error("That file is larger than the 6 MB import limit");
    const parsed = parseStatementCsv(await file.text(), {
      fileName: file.name,
      bankName: optional(formData, "bankName") ?? undefined,
      accountNumber: optional(formData, "accountNumber"),
      currency: firm.currency,
    });
    const result = ingestStatement({
      firmId: firm.id,
      clientId: text(formData, "clientId"),
      accountId: optional(formData, "accountId"),
      payload: parsed,
      source: "csv_import",
      mimeType: file.type || "text/csv",
      sizeBytes: file.size,
      actorId: actor?.id ?? null,
    });
    notice = noticeFor(result, file.name, firm.currency);
  } catch (error) {
    fail(back, error);
  }
  done(back, notice);
}

/**
 * Loads a pasted parser payload — exactly the shape the statement-parser service posts.
 * This is also what /api/ca/statements accepts from the backend.
 */
export async function ingestPayloadAction(formData: FormData): Promise<void> {
  const { firm, actor } = await requireCaContext();
  const back = returnTo(formData, "/ca/upload");
  let notice = "";
  try {
    const raw = text(formData, "payload");
    let payload: unknown;
    try {
      payload = JSON.parse(raw);
    } catch {
      throw new Error("The payload is not valid JSON");
    }
    const parsed = normaliseParsedStatement(payload);
    const result = ingestStatement({
      firmId: firm.id,
      clientId: text(formData, "clientId"),
      accountId: optional(formData, "accountId"),
      payload: parsed,
      source: "parser",
      actorId: actor?.id ?? null,
    });
    notice = noticeFor(result, parsed.file_name ?? "pasted statement", firm.currency);
  } catch (error) {
    fail(back, error);
  }
  done(back, notice);
}

/** A sample statement for demos, through the identical path as a real upload. */
export async function loadSampleStatementAction(formData: FormData): Promise<void> {
  const { firm, actor } = await requireCaContext();
  const back = returnTo(formData, "/ca/upload");
  let notice = "";
  try {
    const sample = sampleStatement(
      readMajorAsMinor(formData, "openingBalance"),
      text(formData, "month"),
    );
    const result = ingestStatement({
      firmId: firm.id,
      clientId: text(formData, "clientId"),
      accountId: optional(formData, "accountId"),
      payload: sample.payload,
      source: sampleStatementSource().source,
      actorId: actor?.id ?? null,
    });
    notice = noticeFor(result, sample.payload.file_name, firm.currency);
  } catch (error) {
    fail(back, error);
  }
  done(back, notice);
}

/** Re-runs the balance checks and the rules on one statement. */
export async function revalidateStatementAction(formData: FormData): Promise<void> {
  const { firm, actor } = await requireCaContext();
  const back = returnTo(formData, "/ca/upload");
  let notice = "";
  try {
    const statementId = text(formData, "statementId");
    const report = validateAndPersist(firm.id, statementId, {
      currency: firm.currency,
      actorId: actor?.id ?? null,
    });
    categorizeStatement(firm.id, statementId);
    notice =
      report.status === "passed"
        ? `Re-checked: balances match across ${report.lineCount} line${report.lineCount === 1 ? "" : "s"}`
        : `Re-checked: ${report.issues.filter((issue) => issue.severity === "error").length} balance error(s) still open`;
  } catch (error) {
    fail(back, error);
  }
  done(back, notice);
}

function noticeFor(
  result: {
    inserted: number;
    skipped: number;
    duplicateOf: string | null;
    validation: { status: string; driftMinor: number };
  },
  label: string,
  currency: string,
): string {
  if (result.duplicateOf) return `${label} was already ingested for this account — nothing was added twice`;
  const balance =
    result.validation.status === "passed"
      ? "balances match"
      : `closing balance is off by ${minorToMajorString(Math.abs(result.validation.driftMinor), currency)} — needs a look`;
  return `${result.inserted} line${result.inserted === 1 ? "" : "s"} ingested from ${label} · ${result.skipped} skipped · ${balance}`;
}

function readMajorAsMinor(formData: FormData, key: string): number {
  const raw = text(formData, key).replace(/[₹,\s]/g, "");
  const value = Number(raw);
  return Number.isFinite(value) && raw !== "" ? Math.round(value * 100) : SAMPLE_OPENING_MINOR;
}

/**
 * Five lines with a running balance that adds up, so the sample always passes validation
 * and the CA can see the review queue fill up on its own merits.
 */
function sampleStatement(openingMinor: number, month: string) {
  const period = /^\d{4}-\d{2}$/.test(month) ? month : "2026-04";
  const days = ["05", "11", "18", "24", "27"];
  const rows = [
    { narration: "UPI/BLUEGROUND CAFE/SALE PROCEEDS", amount: "42,500.00" },
    { narration: "NEFT CR NORTHSIDE BAKERY INVOICE 88", amount: "1,20,000.00" },
    { narration: "SALARY PAYROLL TRANSFER", amount: "-95,000.00" },
    { narration: "OFFICE RENT", amount: "-60,000.00" },
    { narration: "SELF TRANSFER TO HDFC SAVINGS", amount: "-50,000.00" },
  ];
  let balance = openingMinor;
  const transactions = rows.map((row, index) => {
    const delta = Math.round(Number(row.amount.replace(/,/g, "")) * 100);
    balance += delta;
    return {
      posted_on: `${period}-${days[index]}`,
      narration: row.narration,
      amount: row.amount,
      balance: minorToMajorString(balance, "INR"),
    };
  });
  return {
    payload: {
      bank_name: "HDFC Bank",
      account_number: "50200044719931",
      currency: "INR",
      file_name: `sample-${period}.csv`,
      period_start: `${period}-01`,
      period_end: `${period}-28`,
      opening_balance: minorToMajorString(openingMinor, "INR"),
      closing_balance: minorToMajorString(balance, "INR"),
      transactions,
    },
  };
}

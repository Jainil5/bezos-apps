import { getCaDb, caTransaction, type Db } from "@/server/ca/connection";
import {
  getAccount,
  getClient,
  insertAccount,
  insertClient,
  maskAccountNumber,
  recordCaAudit,
  updateAccount,
  updateClient,
  type AccountRow,
  type ClientRow,
} from "@/server/ca/repositories/ledger";

/**
 * Client and account maintenance.
 *
 * Two rules live here rather than in the forms: identifiers are validated in the shape
 * Indian returns expect (a stray space in a GSTIN is a rejected filing), and an account
 * number is masked before it is stored — CA Assist never holds a full number.
 */

export const CLIENT_ENTITY_TYPES = ["proprietorship", "partnership", "llp", "company", "individual", "trust"];
export const CLIENT_STATUSES = ["active", "inactive", "archived"];
export const ACCOUNT_TYPES = ["savings", "current", "overdraft", "credit_card", "cash"];
export const ACCOUNT_STATUSES = ["active", "closed"];

const GSTIN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]{3}$/;
const PAN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const IFSC = /^[A-Z]{4}0[A-Z0-9]{6}$/;

function required(value: string, label: string, min = 2, max = 160): string {
  const clean = value.trim().replace(/\s+/g, " ");
  if (clean.length < min) throw new Error(`${label} is required`);
  if (clean.length > max) throw new Error(`${label} is too long (max ${max} characters)`);
  return clean;
}

/** Empty means "not recorded"; a wrong-format value is an error, not a silent save. */
function code(value: string | null, pattern: RegExp, label: string): string | null {
  const clean = (value ?? "").trim().toUpperCase().replace(/\s+/g, "");
  if (clean === "") return null;
  if (!pattern.test(clean)) throw new Error(`${label} does not look valid (${clean})`);
  return clean;
}

export interface ClientInput {
  id?: string | null;
  name: string;
  entityType?: string;
  gstin?: string | null;
  pan?: string | null;
  businessDescription?: string | null;
  notes?: string | null;
  status?: string;
}

export function saveClient(
  firmId: string,
  input: ClientInput,
  actorId?: string | null,
  db: Db = getCaDb(),
): ClientRow {
  const name = required(input.name, "Client name", 2, 160);
  const entityType = CLIENT_ENTITY_TYPES.includes(input.entityType ?? "") ? input.entityType! : "company";
  const gstin = code(input.gstin ?? null, GSTIN, "GSTIN");
  const pan = code(input.pan ?? null, PAN, "PAN");
  const description = (input.businessDescription ?? "").trim().slice(0, 500) || null;
  const notes = (input.notes ?? "").trim().slice(0, 2000) || null;

  if (input.id) {
    const existing = getClient(firmId, input.id, db);
    if (!existing) throw new Error("Client not found in this firm");
    const status = CLIENT_STATUSES.includes(input.status ?? "") ? input.status! : existing.status;
    caTransaction(() => {
      updateClient(firmId, existing.id, { name, entity_type: entityType, gstin, pan, business_description: description, notes, status }, db);
      recordCaAudit(
        firmId,
        { actorId: actorId ?? null, action: "client.updated", entityType: "client", entityId: existing.id, metadata: { name, status } },
        db,
      );
    }, db);
    return { ...existing, name, entity_type: entityType, gstin, pan, business_description: description, notes, status };
  }

  return caTransaction(() => {
    const created = insertClient(
      firmId,
      { name, entityType, gstin, pan, businessDescription: description, notes },
      db,
    );
    recordCaAudit(
      firmId,
      { actorId: actorId ?? null, action: "client.created", entityType: "client", entityId: created.id, metadata: { name, entityType } },
      db,
    );
    return created;
  }, db);
}

export function setClientStatus(
  firmId: string,
  clientId: string,
  status: string,
  actorId?: string | null,
  db: Db = getCaDb(),
): ClientRow {
  if (!CLIENT_STATUSES.includes(status)) throw new Error("Unknown client status");
  const existing = getClient(firmId, clientId, db);
  if (!existing) throw new Error("Client not found in this firm");
  caTransaction(() => {
    updateClient(firmId, clientId, { status }, db);
    recordCaAudit(
      firmId,
      { actorId: actorId ?? null, action: "client.status_changed", entityType: "client", entityId: clientId, metadata: { from: existing.status, to: status } },
      db,
    );
  }, db);
  return { ...existing, status };
}

export interface AccountInput {
  id?: string | null;
  clientId: string;
  bankName: string;
  /** Full number is accepted here and masked on the way out; it is never stored. */
  accountNumber?: string | null;
  accountType?: string;
  ifsc?: string | null;
  notes?: string | null;
  status?: string;
}

export function saveAccount(
  firmId: string,
  input: AccountInput,
  actorId?: string | null,
  db: Db = getCaDb(),
): AccountRow {
  const client = getClient(firmId, input.clientId, db);
  if (!client) throw new Error("Choose the client this account belongs to");
  const bankName = required(input.bankName, "Bank name", 2, 120);
  const accountType = ACCOUNT_TYPES.includes(input.accountType ?? "") ? input.accountType! : "current";
  const ifsc = code(input.ifsc ?? null, IFSC, "IFSC");
  const masked = maskAccountNumber(input.accountNumber ?? null);
  const notes = (input.notes ?? "").trim().slice(0, 500) || null;

  if (input.id) {
    const existing = getAccount(firmId, input.id, db);
    if (!existing) throw new Error("Account not found in this firm");
    if (existing.client_id !== client.id) throw new Error("That account belongs to a different client");
    const status = ACCOUNT_STATUSES.includes(input.status ?? "") ? input.status! : existing.status;
    caTransaction(() => {
      updateAccount(
        firmId,
        existing.id,
        { bank_name: bankName, account_type: accountType, ifsc, notes, status },
        db,
      );
      recordCaAudit(
        firmId,
        { actorId: actorId ?? null, action: "account.updated", entityType: "account", entityId: existing.id, metadata: { bankName, status } },
        db,
      );
    }, db);
    return { ...existing, bank_name: bankName, account_type: accountType, ifsc, notes, status };
  }

  return caTransaction(() => {
    const created = insertAccount(
      firmId,
      { clientId: client.id, bankName, accountMasked: masked, accountType, ifsc, currency: "INR", notes },
      db,
    );
    recordCaAudit(
      firmId,
      { actorId: actorId ?? null, action: "account.created", entityType: "account", entityId: created.id, metadata: { bankName, account: `****${masked ?? ""}`, accountType } },
      db,
    );
    return created;
  }, db);
}

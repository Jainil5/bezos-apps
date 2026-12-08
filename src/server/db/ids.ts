import { randomUUID, randomBytes, createHash } from "node:crypto";

/** Stable application-generated identifiers. Database row ids are never public. */
export function newId(prefix?: string): string {
  const id = randomUUID();
  return prefix ? `${prefix}_${id}` : id;
}

/** Hard-to-guess token for public review links. */
export function newSecureToken(bytes = 24): string {
  return randomBytes(bytes).toString("base64url");
}

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

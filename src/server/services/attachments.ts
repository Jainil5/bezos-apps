import fs from "node:fs";
import path from "node:path";
import { getDb, resolveFilesDir, transaction, type Db } from "@/server/db/connection";
import { newId } from "@/server/db/ids";
import {
  createAttachment,
  deleteAttachment,
  getAttachment,
  type AttachmentRow,
} from "@/server/repositories/attachments";
import { recordAuditEvent } from "@/server/repositories/shared";

export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;

export const ATTACHMENT_ENTITY_TYPES = [
  "customer",
  "company",
  "lead",
  "deal",
  "task",
  "conversation",
] as const;

export type AttachmentEntityType = (typeof ATTACHMENT_ENTITY_TYPES)[number];

function safeFileName(name: string): string {
  const base = path.basename(name).replace(/[^\w.\- ]+/g, "_").trim();
  return base.slice(0, 120) || "attachment";
}

/** Absolute path of a stored attachment, refusing anything outside the files directory. */
export function attachmentPath(storedPath: string): string {
  const root = resolveFilesDir();
  const absolute = path.resolve(root, storedPath);
  if (absolute !== root && !absolute.startsWith(`${root}${path.sep}`)) {
    throw new Error("Attachment path is outside the local files directory");
  }
  return absolute;
}

export function saveAttachment(
  organizationId: string,
  input: {
    entityType: string;
    entityId: string;
    fileName: string;
    mimeType?: string | null;
    bytes: Uint8Array;
  },
  options: { userId?: string | null } = {},
  db: Db = getDb(),
): AttachmentRow {
  if (!(ATTACHMENT_ENTITY_TYPES as readonly string[]).includes(input.entityType)) {
    throw new Error("Attachments cannot be attached to this record type");
  }
  if (!input.entityId?.trim()) throw new Error("Attachment target is required");
  if (!input.fileName?.trim()) throw new Error("Attachment file name is required");
  if (input.bytes.byteLength === 0) throw new Error("The file is empty");
  if (input.bytes.byteLength > MAX_ATTACHMENT_BYTES) {
    throw new Error(`Files must be ${Math.round(MAX_ATTACHMENT_BYTES / 1024 / 1024)} MB or smaller`);
  }

  const storedPath = path.posix.join(
    organizationId,
    `${newId("file")}-${safeFileName(input.fileName)}`,
  );
  const absolute = attachmentPath(storedPath);
  fs.mkdirSync(path.dirname(absolute), { recursive: true });
  fs.writeFileSync(absolute, input.bytes);

  return transaction(() => {
    const attachment = createAttachment(
      {
        organizationId,
        entityType: input.entityType,
        entityId: input.entityId,
        fileName: safeFileName(input.fileName),
        storedPath,
        mimeType: input.mimeType ?? null,
        sizeBytes: input.bytes.byteLength,
        uploadedBy: options.userId ?? null,
      },
      db,
    );
    recordAuditEvent(
      {
        organizationId,
        userId: options.userId ?? null,
        action: "attachment.create",
        entityType: input.entityType,
        entityId: input.entityId,
        metadata: { attachmentId: attachment.id, fileName: attachment.file_name },
      },
      db,
    );
    return attachment;
  }, db);
}

export function removeAttachment(
  organizationId: string,
  id: string,
  options: { userId?: string | null } = {},
  db: Db = getDb(),
): void {
  const attachment = getAttachment(organizationId, id, db);
  if (!attachment) throw new Error("Attachment not found");
  transaction(() => {
    deleteAttachment(organizationId, id, db);
    recordAuditEvent(
      {
        organizationId,
        userId: options.userId ?? null,
        action: "attachment.delete",
        entityType: attachment.entity_type,
        entityId: attachment.entity_id,
        metadata: { attachmentId: id, fileName: attachment.file_name },
      },
      db,
    );
  }, db);
  try {
    fs.unlinkSync(attachmentPath(attachment.stored_path));
  } catch {
    // The database row is the record; a missing file must not block deletion.
  }
}

/** Resolves an attachment for download. Throws when the row or the file is gone. */
export function openAttachment(
  organizationId: string,
  id: string,
  db: Db = getDb(),
): { attachment: AttachmentRow; absolutePath: string } {
  const attachment = getAttachment(organizationId, id, db);
  if (!attachment) throw new Error("Attachment not found");
  const absolutePath = attachmentPath(attachment.stored_path);
  if (!fs.existsSync(absolutePath)) throw new Error("The stored file is missing");
  return { attachment, absolutePath };
}

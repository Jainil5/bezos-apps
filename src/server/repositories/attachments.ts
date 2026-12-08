import { getDb, type Db } from "@/server/db/connection";
import { newId } from "@/server/db/ids";
import { nowIso } from "@/lib/date";

export interface AttachmentRow {
  id: string;
  organization_id: string;
  entity_type: string;
  entity_id: string;
  file_name: string;
  stored_path: string;
  mime_type: string | null;
  size_bytes: number;
  uploaded_by: string | null;
  created_at: string;
}

export function createAttachment(
  input: {
    organizationId: string;
    entityType: string;
    entityId: string;
    fileName: string;
    storedPath: string;
    mimeType?: string | null;
    sizeBytes: number;
    uploadedBy?: string | null;
  },
  db: Db = getDb(),
): AttachmentRow {
  const attachment: AttachmentRow = {
    id: newId("att"),
    organization_id: input.organizationId,
    entity_type: input.entityType,
    entity_id: input.entityId,
    file_name: input.fileName,
    stored_path: input.storedPath,
    mime_type: input.mimeType ?? null,
    size_bytes: input.sizeBytes,
    uploaded_by: input.uploadedBy ?? null,
    created_at: nowIso(),
  };
  db.prepare(
    `INSERT INTO attachments
       (id, organization_id, entity_type, entity_id, file_name, stored_path, mime_type,
        size_bytes, uploaded_by, created_at)
     VALUES (@id, @organization_id, @entity_type, @entity_id, @file_name, @stored_path, @mime_type,
             @size_bytes, @uploaded_by, @created_at)`,
  ).run(attachment);
  return attachment;
}

export function listAttachments(
  organizationId: string,
  entityType: string,
  entityId: string,
  db: Db = getDb(),
): AttachmentRow[] {
  return db
    .prepare(
      `SELECT * FROM attachments
       WHERE organization_id = ? AND entity_type = ? AND entity_id = ?
       ORDER BY created_at DESC`,
    )
    .all(organizationId, entityType, entityId) as AttachmentRow[];
}

export function getAttachment(
  organizationId: string,
  id: string,
  db: Db = getDb(),
): AttachmentRow | null {
  return (
    (db
      .prepare("SELECT * FROM attachments WHERE organization_id = ? AND id = ?")
      .get(organizationId, id) as AttachmentRow | undefined) ?? null
  );
}

export function deleteAttachment(organizationId: string, id: string, db: Db = getDb()): void {
  db.prepare("DELETE FROM attachments WHERE organization_id = ? AND id = ?").run(
    organizationId,
    id,
  );
}

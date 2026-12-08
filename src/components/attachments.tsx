import { listAttachments } from "@/server/repositories/attachments";
import {
  deleteAttachmentAction,
  uploadAttachmentAction,
} from "@/server/actions/attachments";
import { MAX_ATTACHMENT_BYTES } from "@/server/services/attachments";
import { formatDateTime } from "@/lib/date";
import { Card, EmptyState, Field } from "./ui";
import { SubmitButton } from "./submit-button";

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/**
 * Files are stored in the local files directory and referenced from SQLite.
 * Nothing is uploaded anywhere outside this installation.
 */
export function AttachmentsCard({
  organizationId,
  entityType,
  entityId,
  returnTo,
  timeZone,
  idPrefix,
}: {
  organizationId: string;
  entityType: string;
  entityId: string;
  returnTo: string;
  timeZone: string;
  idPrefix: string;
}) {
  const attachments = listAttachments(organizationId, entityType, entityId);
  const inputId = `${idPrefix}-attachment-file`;

  return (
    <Card
      title={`Attachments (${attachments.length})`}
      description={`Stored locally, up to ${Math.round(MAX_ATTACHMENT_BYTES / 1024 / 1024)} MB per file.`}
    >
      {attachments.length === 0 ? (
        <EmptyState title="No attachments" description="Attach a file to keep it with this record." />
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>File</th>
                <th className="num">Size</th>
                <th>Added</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {attachments.map((attachment) => (
                <tr key={attachment.id}>
                  <td>
                    <a href={`/api/attachments/${attachment.id}`}>{attachment.file_name}</a>
                  </td>
                  <td className="num">{formatSize(attachment.size_bytes)}</td>
                  <td>{formatDateTime(attachment.created_at, timeZone)}</td>
                  <td>
                    <form action={deleteAttachmentAction}>
                      <input type="hidden" name="attachmentId" value={attachment.id} />
                      <input type="hidden" name="returnTo" value={returnTo} />
                      <SubmitButton className="btn btn-danger btn-sm">Remove</SubmitButton>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <form
        action={uploadAttachmentAction}
        encType="multipart/form-data"
        className="row"
        style={{ marginTop: "12px" }}
      >
        <input type="hidden" name="entityType" value={entityType} />
        <input type="hidden" name="entityId" value={entityId} />
        <input type="hidden" name="returnTo" value={returnTo} />
        <Field label="File" htmlFor={inputId}>
          <input id={inputId} name="file" type="file" className="input" required />
        </Field>
        <SubmitButton className="btn btn-secondary">Attach file</SubmitButton>
      </form>
    </Card>
  );
}

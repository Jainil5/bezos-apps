"use server";

import { requireOrganization } from "@/server/session";
import { removeAttachment, saveAttachment } from "@/server/services/attachments";
import { done, fail, returnTo, text } from "./common";

export async function uploadAttachmentAction(formData: FormData): Promise<void> {
  const { organization, user } = await requireOrganization();
  const back = returnTo(formData, "/crm/contacts");
  try {
    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) {
      throw new Error("Choose a file to attach");
    }
    saveAttachment(
      organization.id,
      {
        entityType: text(formData, "entityType"),
        entityId: text(formData, "entityId"),
        fileName: file.name,
        mimeType: file.type || null,
        bytes: new Uint8Array(await file.arrayBuffer()),
      },
      { userId: user.id },
    );
  } catch (error) {
    fail(back, error);
  }
  done(back, "File attached");
}

export async function deleteAttachmentAction(formData: FormData): Promise<void> {
  const { organization, user } = await requireOrganization();
  const back = returnTo(formData, "/crm/contacts");
  try {
    removeAttachment(organization.id, text(formData, "attachmentId"), { userId: user.id });
  } catch (error) {
    fail(back, error);
  }
  done(back, "Attachment removed");
}

import fs from "node:fs";
import { getCurrentSession } from "@/server/session";
import { openAttachment } from "@/server/services/attachments";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const session = await getCurrentSession();
  if (!session) return new Response("Sign in required", { status: 401 });
  const { id } = await context.params;

  try {
    const { attachment, absolutePath } = openAttachment(session.organization.id, id);
    const bytes = fs.readFileSync(absolutePath);
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type": attachment.mime_type ?? "application/octet-stream",
        "Content-Length": String(bytes.byteLength),
        "Content-Disposition": `attachment; filename="${attachment.file_name.replace(/"/g, "")}"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch {
    return new Response("Attachment not found", { status: 404 });
  }
}

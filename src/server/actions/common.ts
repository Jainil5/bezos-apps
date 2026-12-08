import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

/** Turns any thrown value into a message that is safe to show a user. */
export function messageOf(error: unknown): string {
  if (error && typeof error === "object" && "issues" in error) {
    const issues = (error as { issues?: { message?: string }[] }).issues;
    if (issues && issues.length > 0 && issues[0].message) return issues[0].message;
  }
  if (error instanceof Error && error.message) return error.message;
  return "Something went wrong. Please try again.";
}

export function withMessage(
  path: string,
  kind: "notice" | "error",
  message: string,
): string {
  const [base, query = ""] = path.split("?");
  const params = new URLSearchParams(query);
  params.set(kind, message);
  return `${base}?${params.toString()}`;
}

export function text(form: FormData, key: string): string {
  return String(form.get(key) ?? "").trim();
}

export function optional(form: FormData, key: string): string | null {
  const value = text(form, key);
  return value === "" ? null : value;
}

export function checkbox(form: FormData, key: string): boolean {
  const value = form.get(key);
  return value === "on" || value === "true" || value === "1";
}

export function integer(form: FormData, key: string, fallback = 0): number {
  const raw = text(form, key);
  if (raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new Error(`"${raw}" is not a number`);
  return Math.trunc(value);
}

export function values(form: FormData, key: string): string[] {
  return form
    .getAll(key)
    .map((value) => String(value).trim())
    .filter((value) => value !== "");
}

export function returnTo(form: FormData, fallback: string): string {
  const value = text(form, "returnTo");
  if (!value.startsWith("/")) return fallback;
  return value;
}

/** Successful mutation: refresh cached pages, then return with a notice. */
export function done(path: string, notice: string): never {
  revalidatePath("/", "layout");
  redirect(withMessage(path, "notice", notice));
}

/** Failed mutation: return to the form with the reason. */
export function fail(path: string, error: unknown): never {
  redirect(withMessage(path, "error", messageOf(error)));
}

export type SearchParams = Record<string, string | string[] | undefined>;

function pick(params: SearchParams, key: string): string | null {
  const value = params[key];
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

/** Reads the notice/error message a server action appended to the URL. */
export function feedback(params: SearchParams): { notice: string | null; error: string | null } {
  return { notice: pick(params, "notice"), error: pick(params, "error") };
}

export function query(params: SearchParams, key: string): string {
  return pick(params, key)?.trim() ?? "";
}

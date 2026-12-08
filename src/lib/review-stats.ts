import type { RatingCount } from "@/server/repositories/reports";

/** Below this many responses an average is reported as "Not enough data". */
export const MIN_REVIEW_SAMPLE = 5;

export function totalResponses(rows: RatingCount[]): number {
  return rows.reduce((sum, row) => sum + row.count, 0);
}

/** Weighted average, or null when there are too few responses to report. */
export function averageRating(
  rows: RatingCount[],
  minimum = MIN_REVIEW_SAMPLE,
): number | null {
  const total = totalResponses(rows);
  if (total < minimum) return null;
  const weighted = rows.reduce((sum, row) => sum + row.rating * row.count, 0);
  return Math.round((weighted / total) * 100) / 100;
}

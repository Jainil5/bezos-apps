"use server";

import { requireCaContext } from "@/server/ca/context";
import { updateFirm } from "@/server/ca/services/firm";
import { done, fail, returnTo, text } from "@/server/actions/common";

/**
 * Practice settings. The threshold here is the single dial that decides how much of the
 * book the AI is allowed to close on its own, so the form states it as a percentage and
 * the notice repeats what moved.
 */
export async function saveSettingsAction(formData: FormData): Promise<void> {
  const { firm, actor } = await requireCaContext();
  const back = returnTo(formData, "/ca/settings");
  const rawThreshold = text(formData, "confidencePercent");
  const rawRetention = text(formData, "retentionDays");
  let notice = "";
  try {
    const threshold = Number(rawThreshold.replace(/%/g, ""));
    if (rawThreshold !== "" && (!Number.isFinite(threshold) || threshold < 0 || threshold > 100)) {
      throw new Error("Auto-trust threshold is a percentage between 0 and 100");
    }
    const retention = Number(rawRetention);
    if (rawRetention !== "" && (!Number.isInteger(retention) || retention < 1)) {
      throw new Error("Retention window is a whole number of days, at least 1");
    }
    const changed = updateFirm(
      firm.id,
      {
        name: text(formData, "name") || undefined,
        timezone: text(formData, "timezone") || undefined,
        confidenceThresholdBps: rawThreshold === "" ? undefined : Math.round(threshold * 100),
        retentionDays: rawRetention === "" ? null : retention,
      },
      actor?.id ?? null,
    );
    notice = changed.length > 0 ? `Saved ${changed.join(" and ")}` : "Nothing to save";
  } catch (error) {
    fail(back, error);
  }
  done(back, notice);
}

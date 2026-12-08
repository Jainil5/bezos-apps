import Link from "next/link";
import { requireOrganization } from "@/server/session";
import { listAutomationRules, listAutomationRuns } from "@/server/repositories/crm-comms";
import { createAutomationRuleAction, toggleAutomationRuleAction } from "@/server/actions/crm";
import {
  EXTERNAL_AUTOMATION_ACTIONS,
  LOCAL_AUTOMATION_ACTIONS,
} from "@/server/services/automation";
import { formatDateTime } from "@/lib/date";
import { feedback, type SearchParams } from "@/lib/feedback";
import { SubmitButton } from "@/components/submit-button";
import { Card, EmptyState, Feedback, Field, PageHeader, StatusBadge } from "@/components/ui";

export const dynamic = "force-dynamic";

const REVIEW_TRIGGERS = ["review_received", "complaint_flagged"] as const;

export default async function ReviewsAutomationsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { organization } = await requireOrganization();
  const { notice, error } = feedback(await searchParams);

  const allRules = listAutomationRules(organization.id);
  const rules = allRules.filter((rule) =>
    (REVIEW_TRIGGERS as readonly string[]).includes(rule.trigger_type),
  );
  const ruleIds = new Set(rules.map((rule) => rule.id));
  const runs = listAutomationRuns(organization.id, 60).filter((run) => ruleIds.has(run.rule_id));
  const ruleName = (ruleId: string) => rules.find((rule) => rule.id === ruleId)?.name ?? "Rule";

  return (
    <div className="stack">
      <PageHeader
        title="Automations"
        description="Rules that react to reviews. Local actions run in-app; anything that needs a backend is recorded as skipped."
      >
        <Link className="btn btn-ghost" href="/crm/automations">
          All automation rules
        </Link>
      </PageHeader>

      <Feedback notice={notice} error={error} />

      <Card title="New rule">
        <form action={createAutomationRuleAction} className="stack">
          <input type="hidden" name="returnTo" value="/reviews/automations" />
          <div className="form-grid">
            <Field label="Name" htmlFor="rule-name">
              <input id="rule-name" name="name" className="input" required />
            </Field>
            <Field label="Trigger" htmlFor="rule-trigger">
              <select id="rule-trigger" name="triggerType" className="select">
                {REVIEW_TRIGGERS.map((trigger) => (
                  <option key={trigger} value={trigger}>
                    {trigger.replace(/_/g, " ")}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Action" htmlFor="rule-action">
              <select id="rule-action" name="actionType" className="select" defaultValue="create_task">
                <optgroup label="Runs locally">
                  {LOCAL_AUTOMATION_ACTIONS.map((action) => (
                    <option key={action} value={action}>
                      {action.replace(/_/g, " ")}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Needs a backend (will be skipped)">
                  {EXTERNAL_AUTOMATION_ACTIONS.map((action) => (
                    <option key={action} value={action}>
                      {action.replace(/_/g, " ")}
                    </option>
                  ))}
                </optgroup>
              </select>
            </Field>
            <Field label="Task title" htmlFor="rule-task-title" hint="For “create task”">
              <input id="rule-task-title" name="taskTitle" className="input" />
            </Field>
            <Field label="Due in days" htmlFor="rule-due-days" hint="For “create task”">
              <input id="rule-due-days" name="dueInDays" className="input" type="number" min={0} />
            </Field>
            <Field label="Tag name" htmlFor="rule-tag" hint="For “add tag”">
              <input id="rule-tag" name="tagName" className="input" />
            </Field>
            <Field label="Activity title" htmlFor="rule-activity" hint="For “create activity”">
              <input id="rule-activity" name="activityTitle" className="input" />
            </Field>
          </div>
          <label className="checkbox-row">
            <input type="checkbox" name="isEnabled" defaultChecked />
            <span>Enable this rule</span>
          </label>
          <div className="row">
            <SubmitButton>Save rule</SubmitButton>
          </div>
        </form>
      </Card>

      <Card title={`Review rules (${rules.length})`}>
        {rules.length === 0 ? (
          <EmptyState
            title="No review rules"
            description="A rule can create a follow-up task or tag the customer when a review arrives."
          />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Trigger</th>
                  <th>Action</th>
                  <th>State</th>
                  <th>Toggle</th>
                </tr>
              </thead>
              <tbody>
                {rules.map((rule) => (
                  <tr key={rule.id}>
                    <td>{rule.name}</td>
                    <td>{rule.trigger_type.replace(/_/g, " ")}</td>
                    <td>
                      {rule.action_type.replace(/_/g, " ")}
                      {(EXTERNAL_AUTOMATION_ACTIONS as readonly string[]).includes(rule.action_type) ? (
                        <div className="subtle">Needs a backend — runs are recorded as skipped</div>
                      ) : null}
                    </td>
                    <td>
                      <StatusBadge status={rule.is_enabled ? "enabled" : "disabled"} />
                    </td>
                    <td>
                      <form action={toggleAutomationRuleAction}>
                        <input type="hidden" name="ruleId" value={rule.id} />
                        <input type="hidden" name="returnTo" value="/reviews/automations" />
                        <input
                          type="hidden"
                          name="isEnabled"
                          value={rule.is_enabled ? "false" : "true"}
                        />
                        <SubmitButton className="btn btn-secondary btn-sm">
                          {rule.is_enabled ? "Disable" : "Enable"}
                        </SubmitButton>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Run history" description="Failures and skips are stored, not hidden.">
        {runs.length === 0 ? (
          <EmptyState title="No runs yet" description="Rules run when a review is submitted." />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Rule</th>
                  <th>Result</th>
                </tr>
              </thead>
              <tbody>
                {runs.map((run) => (
                  <tr key={run.id}>
                    <td>{formatDateTime(run.executed_at, organization.timezone)}</td>
                    <td>{ruleName(run.rule_id)}</td>
                    <td>
                      <StatusBadge status={run.status} />
                      {run.error ? <div className="subtle">{run.error}</div> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Triggers available here">
        <p className="subtle">
          <strong>Review received</strong> fires for every submission.{" "}
          <strong>Complaint flagged</strong> fires when the overall rating is 2 or lower, so a
          person can follow up. Flagging never changes the review and never contacts the customer.
        </p>
      </Card>
    </div>
  );
}

import { requireOrganization } from "@/server/session";
import { listAutomationRules, listAutomationRuns } from "@/server/repositories/crm-comms";
import { createAutomationRuleAction, toggleAutomationRuleAction } from "@/server/actions/crm";
import {
  AUTOMATION_TRIGGERS,
  EXTERNAL_AUTOMATION_ACTIONS,
  LOCAL_AUTOMATION_ACTIONS,
} from "@/server/services/automation";
import { formatDateTime } from "@/lib/date";
import { feedback, type SearchParams } from "@/lib/feedback";
import { SubmitButton } from "@/components/submit-button";
import { Card, EmptyState, Feedback, Field, PageHeader, StatusBadge } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function AutomationsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { organization } = await requireOrganization();
  const { notice, error } = feedback(await searchParams);
  const rules = listAutomationRules(organization.id);
  const runs = listAutomationRuns(organization.id, 40);
  const ruleName = (ruleId: string) => rules.find((rule) => rule.id === ruleId)?.name ?? "Rule";

  return (
    <div className="stack">
      <PageHeader
        title="Automations"
        description="Local rules run in-app. Actions that need a backend are recorded as skipped, never as success."
      />

      <Feedback notice={notice} error={error} />

      <Card title="New rule">
        <form action={createAutomationRuleAction} className="stack">
          <input type="hidden" name="returnTo" value="/crm/automations" />
          <div className="form-grid">
            <Field label="Name" htmlFor="rule-name">
              <input id="rule-name" name="name" className="input" required />
            </Field>
            <Field label="Trigger" htmlFor="rule-trigger">
              <select id="rule-trigger" name="triggerType" className="select">
                {AUTOMATION_TRIGGERS.map((trigger) => (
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

      <Card title={`Rules (${rules.length})`}>
        {rules.length === 0 ? (
          <EmptyState title="No automation rules" description="Create one above." />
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
                        <input type="hidden" name="returnTo" value="/crm/automations" />
                        <input type="hidden" name="isEnabled" value={rule.is_enabled ? "false" : "true"} />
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

      <Card title="Run history" description="Every run is stored, including failures and skips.">
        {runs.length === 0 ? (
          <EmptyState title="No runs yet" description="Rules run when their trigger happens." />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Rule</th>
                  <th>Trigger entity</th>
                  <th>Result</th>
                </tr>
              </thead>
              <tbody>
                {runs.map((run) => (
                  <tr key={run.id}>
                    <td>{formatDateTime(run.executed_at, organization.timezone)}</td>
                    <td>{ruleName(run.rule_id)}</td>
                    <td>
                      {run.trigger_entity_type ?? "—"}
                      {run.trigger_entity_id ? ` · ${run.trigger_entity_id}` : ""}
                    </td>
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
    </div>
  );
}

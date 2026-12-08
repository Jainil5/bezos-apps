import { requireOrganization } from "@/server/session";
import {
  listCustomFieldDefinitions,
  listPipelines,
  listPipelineStages,
  listTags,
} from "@/server/repositories/crm";
import {
  createCustomFieldAction,
  createPipelineAction,
  createPipelineStageAction,
  createTagAction,
} from "@/server/actions/crm";
import { feedback, type SearchParams } from "@/lib/feedback";
import { SubmitButton } from "@/components/submit-button";
import { Card, EmptyState, Feedback, Field, PageHeader } from "@/components/ui";

export const dynamic = "force-dynamic";

const FIELD_TYPES = ["text", "number", "date", "single_choice", "multi_choice"];

export default async function CrmSettingsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { organization } = await requireOrganization();
  const { notice, error } = feedback(await searchParams);
  const pipelines = listPipelines(organization.id);
  const tags = listTags(organization.id);
  const fields = listCustomFieldDefinitions(organization.id, "customer");

  return (
    <div className="stack">
      <PageHeader
        title="CRM settings"
        description="Pipelines, stages, tags and custom fields are configurable."
      />

      <Feedback notice={notice} error={error} />

      <Card title="Pipelines and stages">
        {pipelines.length === 0 ? (
          <EmptyState title="No pipelines" description="Create a pipeline first, then add stages." />
        ) : (
          <div className="stack">
            {pipelines.map((pipeline) => {
              const stages = listPipelineStages(pipeline.id);
              return (
                <div key={pipeline.id} className="card">
                  <div className="card-header">
                    <div>
                      <h3 className="card-title">
                        {pipeline.name}
                        {pipeline.is_default ? " (default)" : ""}
                      </h3>
                      <p className="card-description">{stages.length} stage(s)</p>
                    </div>
                  </div>
                  <div className="table-wrap">
                    <table className="table">
                      <thead>
                        <tr>
                          <th>Order</th>
                          <th>Stage</th>
                          <th className="num">Win %</th>
                          <th>Closing</th>
                        </tr>
                      </thead>
                      <tbody>
                        {stages.map((stage) => (
                          <tr key={stage.id}>
                            <td className="num">{stage.position + 1}</td>
                            <td>{stage.name}</td>
                            <td className="num">{stage.win_probability}</td>
                            <td>
                              {stage.is_closed_won ? "won" : stage.is_closed_lost ? "lost" : "open"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="grid grid-2" style={{ marginTop: "14px" }}>
          <form action={createPipelineAction} className="stack">
            <input type="hidden" name="returnTo" value="/crm/settings" />
            <Field label="New pipeline" htmlFor="pipeline-name">
              <input id="pipeline-name" name="name" className="input" required />
            </Field>
            <label className="checkbox-row">
              <input type="checkbox" name="isDefault" />
              <span>Use as the default pipeline</span>
            </label>
            <div className="row">
              <SubmitButton className="btn btn-secondary">Create pipeline</SubmitButton>
            </div>
          </form>

          <form action={createPipelineStageAction} className="stack">
            <input type="hidden" name="returnTo" value="/crm/settings" />
            <Field label="Pipeline" htmlFor="stage-pipeline">
              <select id="stage-pipeline" name="pipelineId" className="select" required>
                {pipelines.map((pipeline) => (
                  <option key={pipeline.id} value={pipeline.id}>
                    {pipeline.name}
                  </option>
                ))}
              </select>
            </Field>
            <div className="form-grid">
              <Field label="Stage name" htmlFor="stage-name">
                <input id="stage-name" name="name" className="input" required />
              </Field>
              <Field label="Win probability (%)" htmlFor="stage-probability">
                <input id="stage-probability" name="winProbability" className="input" type="number" min={0} max={100} defaultValue={0} />
              </Field>
            </div>
            <label className="checkbox-row">
              <input type="checkbox" name="isClosedWon" />
              <span>Closed as won</span>
            </label>
            <label className="checkbox-row">
              <input type="checkbox" name="isClosedLost" />
              <span>Closed as lost</span>
            </label>
            <div className="row">
              <SubmitButton className="btn btn-secondary">Add stage</SubmitButton>
            </div>
          </form>
        </div>
      </Card>

      <div className="grid grid-2">
        <Card title="Tags">
          {tags.length === 0 ? (
            <p className="muted">No tags yet.</p>
          ) : (
            <div className="row">
              {tags.map((tag) => (
                <span className="badge" key={tag.id}>
                  {tag.name}
                </span>
              ))}
            </div>
          )}
          <form action={createTagAction} className="row" style={{ marginTop: "12px" }}>
            <input type="hidden" name="returnTo" value="/crm/settings" />
            <input name="name" className="input" style={{ maxWidth: "200px" }} placeholder="Tag name" required aria-label="Tag name" />
            <SubmitButton className="btn btn-secondary btn-sm">Add tag</SubmitButton>
          </form>
        </Card>

        <Card title="Custom fields" description="Stored on the contact record.">
          {fields.length === 0 ? (
            <p className="muted">No custom fields defined.</p>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Label</th>
                    <th>Key</th>
                    <th>Type</th>
                    <th>Required</th>
                  </tr>
                </thead>
                <tbody>
                  {fields.map((field) => (
                    <tr key={field.id}>
                      <td>{field.label}</td>
                      <td>{field.field_key}</td>
                      <td>{field.field_type}</td>
                      <td>{field.is_required ? "Yes" : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <form action={createCustomFieldAction} className="stack" style={{ marginTop: "12px" }}>
            <input type="hidden" name="returnTo" value="/crm/settings" />
            <input type="hidden" name="entityType" value="customer" />
            <div className="form-grid">
              <Field label="Label" htmlFor="field-label">
                <input id="field-label" name="label" className="input" required />
              </Field>
              <Field label="Key" htmlFor="field-key" hint="Leave blank to derive from the label">
                <input id="field-key" name="fieldKey" className="input" />
              </Field>
              <Field label="Type" htmlFor="field-type">
                <select id="field-type" name="fieldType" className="select" defaultValue="text">
                  {FIELD_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <div className="form-grid">
              <Field label="Option 1" htmlFor="option-1">
                <input id="option-1" name="options" className="input" />
              </Field>
              <Field label="Option 2" htmlFor="option-2">
                <input id="option-2" name="options" className="input" />
              </Field>
              <Field label="Option 3" htmlFor="option-3">
                <input id="option-3" name="options" className="input" />
              </Field>
            </div>
            <label className="checkbox-row">
              <input type="checkbox" name="isRequired" />
              <span>Required</span>
            </label>
            <div className="row">
              <SubmitButton className="btn btn-secondary">Add custom field</SubmitButton>
            </div>
          </form>
        </Card>
      </div>
    </div>
  );
}

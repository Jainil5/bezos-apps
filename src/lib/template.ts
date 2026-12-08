/**
 * Campaign and message templates support a small, explicit set of
 * placeholders. Anything else is left untouched so a preview never invents
 * content that is not in the stored template.
 */
export const TEMPLATE_PLACEHOLDERS = ["name", "email", "phone", "company"] as const;

export type TemplatePlaceholder = (typeof TEMPLATE_PLACEHOLDERS)[number];

export interface TemplateValues {
  name: string;
  email?: string | null;
  phone?: string | null;
  company?: string | null;
}

const PATTERN = /\{\{\s*([a-z_]+)\s*\}\}/g;

export function renderTemplate(body: string, values: TemplateValues): string {
  return body.replace(PATTERN, (match, key: string) => {
    switch (key) {
      case "name":
        return values.name;
      case "email":
        return values.email ?? "";
      case "phone":
        return values.phone ?? "";
      case "company":
        return values.company ?? "";
      default:
        return match;
    }
  });
}

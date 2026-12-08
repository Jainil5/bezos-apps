import { redirect } from "next/navigation";
import { getCurrentUserSession, isFirstRun } from "@/server/session";
import { registerFirstUserAction, signInAction } from "@/server/actions/auth";
import { feedback, type SearchParams } from "@/lib/feedback";
import { Feedback, Field } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";

export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const session = await getCurrentUserSession();
  if (session) redirect(session.organization ? "/dashboard" : "/setup");
  const params = await searchParams;
  const { notice, error } = feedback(params);
  const firstRun = isFirstRun();

  return (
    <div className="auth-shell">
      <div className="auth-card">
        <div>
          <div className="brand-mark" style={{ color: "#0f172a" }}>
            <span className="brand-dot">B</span>
            <span>Bezos Business Suite</span>
          </div>
          <h1 style={{ fontSize: "20px", marginTop: "16px" }}>
            {firstRun ? "Create the local account" : "Sign in"}
          </h1>
          <p className="subtle" style={{ marginTop: "6px" }}>
            {firstRun
              ? "This installation has no account yet. The first account becomes the workspace owner."
              : "Invoicer, CRM and Reviews AI share this one sign-in."}
          </p>
        </div>

        <Feedback notice={notice} error={error} />

        {firstRun ? (
          <form action={registerFirstUserAction} className="stack">
            <Field label="Your name" htmlFor="displayName">
              <input id="displayName" name="displayName" className="input" required />
            </Field>
            <Field label="Email" htmlFor="email">
              <input id="email" name="email" type="email" className="input" required />
            </Field>
            <Field label="Password" htmlFor="password" hint="At least 8 characters.">
              <input
                id="password"
                name="password"
                type="password"
                className="input"
                minLength={8}
                required
              />
            </Field>
            <SubmitButton pendingLabel="Creating…">Create account and continue</SubmitButton>
          </form>
        ) : (
          <form action={signInAction} className="stack">
            <Field label="Email" htmlFor="email">
              <input id="email" name="email" type="email" className="input" required />
            </Field>
            <Field label="Password" htmlFor="password">
              <input id="password" name="password" type="password" className="input" required />
            </Field>
            <SubmitButton pendingLabel="Signing in…">Sign in</SubmitButton>
          </form>
        )}

        <p className="subtle">
          Local authentication for this installation only. It is not a hosted multi-user identity
          system, and it should not be exposed to the public internet.
        </p>
      </div>
    </div>
  );
}

"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { localAuthService, SESSION_COOKIE_NAME } from "@/server/services/auth";
import { setupOrganization } from "@/server/services/organization";
import { getCurrentUserSession } from "@/server/session";
import { fail, messageOf, optional, text, withMessage } from "./common";

const credentials = z.object({
  email: z
    .string()
    .trim()
    .regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "Enter a valid email address"),
  password: z.string().min(8, "Use at least 8 characters for the password"),
});

const registration = credentials.extend({
  displayName: z.string().trim().min(1, "Enter your name"),
});

async function setSessionCookie(token: string, expiresAt: string): Promise<void> {
  const store = await cookies();
  store.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    expires: new Date(expiresAt),
  });
}

export async function registerFirstUserAction(formData: FormData): Promise<void> {
  try {
    const parsed = registration.parse({
      email: text(formData, "email"),
      password: String(formData.get("password") ?? ""),
      displayName: text(formData, "displayName"),
    });
    localAuthService.registerFirstUser(parsed);
    const session = localAuthService.signIn({
      email: parsed.email,
      password: parsed.password,
    });
    await setSessionCookie(session.token, session.expiresAt);
  } catch (error) {
    redirect(withMessage("/login", "error", messageOf(error)));
  }
  redirect("/setup");
}

export async function signInAction(formData: FormData): Promise<void> {
  let destination = "/dashboard";
  try {
    const parsed = credentials.parse({
      email: text(formData, "email"),
      password: String(formData.get("password") ?? ""),
    });
    const session = localAuthService.signIn(parsed);
    await setSessionCookie(session.token, session.expiresAt);
    if (!localAuthService.resolveSession(session.token)?.organization) {
      destination = "/setup";
    }
  } catch (error) {
    redirect(withMessage("/login", "error", messageOf(error)));
  }
  redirect(destination);
}

export async function signOutAction(): Promise<void> {
  const session = await getCurrentUserSession();
  if (session) localAuthService.signOut(session.token);
  const store = await cookies();
  store.delete(SESSION_COOKIE_NAME);
  redirect("/login");
}

const workspace = z.object({
  name: z.string().trim().min(1, "Business name is required"),
  currency: z
    .string()
    .trim()
    .regex(/^[A-Za-z]{3}$/, "Currency must be a 3-letter ISO code"),
  timezone: z.string().trim().min(1, "Time zone is required"),
});

export async function setupOrganizationAction(formData: FormData): Promise<void> {
  const session = await getCurrentUserSession();
  if (!session) redirect("/login");
  try {
    const parsed = workspace.parse({
      name: text(formData, "name"),
      currency: text(formData, "currency"),
      timezone: text(formData, "timezone"),
    });
    setupOrganization({
      userId: session.user.id,
      name: parsed.name,
      currency: parsed.currency.toUpperCase(),
      timezone: parsed.timezone,
      industry: optional(formData, "industry"),
      country: optional(formData, "country"),
      legalName: optional(formData, "legalName"),
      email: optional(formData, "email"),
      phone: optional(formData, "phone"),
      address: optional(formData, "address"),
    });
  } catch (error) {
    fail("/setup", error);
  }
  redirect(withMessage("/dashboard", "notice", "Workspace created"));
}

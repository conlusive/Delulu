import { cookies } from "next/headers";
import { redirect } from "next/navigation";

const SESSION_COOKIE = "admin_session";
const ADMIN_PATH = "/admin";

export async function setSessionToken(token: string, expiresAt: string): Promise<void> {
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    // The cookie travels only with admin requests, never with public pages.
    path: ADMIN_PATH,
    expires: new Date(expiresAt),
  });
}

export async function getSessionToken(): Promise<string | null> {
  return (await cookies()).get(SESSION_COOKIE)?.value ?? null;
}

export async function clearSessionToken(): Promise<void> {
  (await cookies()).delete({ name: SESSION_COOKIE, path: ADMIN_PATH });
}

/** For admin pages and actions: without a session cookie, send the person to sign in. */
export async function requireSessionToken(): Promise<string> {
  const token = await getSessionToken();
  if (!token) redirect(`${ADMIN_PATH}/login`);
  return token;
}

export const LOGIN_PATH = `${ADMIN_PATH}/login`;

import { cookies } from "next/headers";
import { redirect } from "next/navigation";

const SESSION_COOKIE = "account_session";
const ACCOUNT_PATH = "/account";
export const ACCOUNT_LOGIN_PATH = `${ACCOUNT_PATH}/login`;

export async function setAccountToken(token: string, expiresAt: string): Promise<void> {
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    // The cookie travels only with account requests, never with public pages.
    path: ACCOUNT_PATH,
    expires: new Date(expiresAt),
  });
}

export async function getAccountToken(): Promise<string | null> {
  return (await cookies()).get(SESSION_COOKIE)?.value ?? null;
}

export async function clearAccountToken(): Promise<void> {
  (await cookies()).delete({ name: SESSION_COOKIE, path: ACCOUNT_PATH });
}

/** For account pages: without a session cookie, send the person to sign in. */
export async function requireAccountToken(): Promise<string> {
  const token = await getAccountToken();
  if (!token) redirect(ACCOUNT_LOGIN_PATH);
  return token;
}

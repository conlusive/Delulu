/** The secret the API requires from the website server. Unset only in local development. */
export function internalKeyHeader(): Record<string, string> {
  const key = process.env.INTERNAL_API_KEY;
  return key ? { "X-Internal-Key": key } : {};
}

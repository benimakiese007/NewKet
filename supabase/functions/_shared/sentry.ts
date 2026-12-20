/**
 * Minimal, zero-dependency Sentry reporter for Supabase Edge Functions (Deno).
 * Silent no-op when SENTRY_DSN secret is not configured.
 */

interface ParsedDsn {
  endpoint: string;
  key: string;
}

function parseDsn(dsn: string): ParsedDsn | null {
  try {
    const url = new URL(dsn);
    const key = url.username;
    const projectId = url.pathname.replace(/^\/+/, "");
    if (!key || !projectId) return null;
    const endpoint = `${url.protocol}//${url.host}/api/${projectId}/store/`;
    return { endpoint, key };
  } catch {
    return null;
  }
}

export async function captureEdgeError(
  err: unknown,
  context: { functionName: string; extra?: Record<string, unknown> }
): Promise<void> {
  try {
    const dsn = Deno.env.get("SENTRY_DSN") ?? "";
    if (!dsn) return;
    const parsed = parseDsn(dsn);
    if (!parsed) return;

    const message = err instanceof Error ? err.message : String(err);
    const name = err instanceof Error ? err.name : "EdgeFunctionError";
    const stack = err instanceof Error ? err.stack : undefined;

    await fetch(parsed.endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Sentry-Auth": `Sentry sentry_version=7, sentry_client=newket-edge/1.0, sentry_key=${parsed.key}`,
      },
      body: JSON.stringify({
        platform: "javascript",
        level: "error",
        environment: Deno.env.get("ENVIRONMENT") ?? "production",
        tags: {
          service: "newket-supabase-edge",
          function: context.functionName,
        },
        exception: {
          values: [
            {
              type: name,
              value: message,
              ...(stack ? { stacktrace: { frames: [{ filename: context.functionName, function: stack.slice(0, 500) }] } } : {}),
            },
          ],
        },
        extra: context.extra ?? {},
      }),
    });
  } catch {
    // Never break Edge Function execution because of telemetry.
  }
}

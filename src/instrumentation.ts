// Structured error logs (one JSON line each) that any log service can collect. Bodies and form values are never logged.
export async function onRequestError(err: unknown, request: { path: string; method: string }, context: { routePath: string; routeType: string }) {
  const e = err instanceof Error ? err : new Error(String(err));
  console.error(JSON.stringify({ level: "error", at: new Date().toISOString(), message: e.message, stack: e.stack?.split("\n").slice(0, 6), method: request.method, path: request.path.split("?")[0], route: context.routePath, type: context.routeType }));
}

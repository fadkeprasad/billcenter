import "server-only";

type LogLevel = "debug" | "info" | "warn" | "error";

export function log(level: LogLevel, message: string, meta?: Record<string, unknown>) {
  const payload = {
    level,
    message,
    ...meta,
    ts: new Date().toISOString()
  };
  // Keep logs JSON-structured for easy parsing in production.
  console.log(JSON.stringify(payload));
}

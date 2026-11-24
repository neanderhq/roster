type Level = "debug" | "info" | "warn" | "error";
type Fields = Record<string, unknown>;

const SENSITIVE_KEY = /password|token|secret|note|url|email/i;
const REDACTED = "[redacted]";

function redactValue(value: unknown, depth = 0): unknown {
  if (typeof value === "string") return value.includes("token=") ? REDACTED : value;
  if (depth > 5 || typeof value !== "object" || value === null) return value;
  if (Array.isArray(value)) return value.map((item) => redactValue(item, depth + 1));
  return redact(value as Fields, depth + 1);
}

/** Replaces sensitive keys and any value containing `token=` with a marker. */
export function redact(fields: Fields, depth = 0): Fields {
  const result: Fields = {};
  for (const [key, value] of Object.entries(fields)) {
    result[key] = SENSITIVE_KEY.test(key) ? REDACTED : redactValue(value, depth);
  }
  return result;
}

/** One JSON line per call. `requestId` is passed in `fields` and kept as a top-level key. */
export function formatLog(level: Level, msg: string, fields: Fields = {}): string {
  const { requestId, ...rest } = fields;
  return JSON.stringify({
    level,
    msg,
    requestId: requestId ?? null,
    time: new Date().toISOString(),
    ...redact(rest),
  });
}

function write(level: Level, msg: string, fields?: Fields): void {
  const line = formatLog(level, msg, fields) + "\n";
  (level === "error" || level === "warn" ? process.stderr : process.stdout).write(line);
}

export const logger = {
  debug: (msg: string, fields?: Fields) => write("debug", msg, fields),
  info: (msg: string, fields?: Fields) => write("info", msg, fields),
  warn: (msg: string, fields?: Fields) => write("warn", msg, fields),
  error: (msg: string, fields?: Fields) => write("error", msg, fields),
};

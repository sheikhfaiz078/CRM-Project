const SECRET_KEYS = /token|secret|password|encrypted/i;

/**
 * Converts a record into plain JSON for audit logs: Decimals and Dates become strings and
 * fields that look like secrets are removed.
 */
export function auditJson(value: unknown): Record<string, unknown> | null {
  if (value === null || value === undefined) {
    return null;
  }
  const plain = JSON.parse(JSON.stringify(value)) as unknown;
  return strip(plain) as Record<string, unknown>;
}

function strip(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(strip);
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([key]) => !SECRET_KEYS.test(key))
        .map(([key, inner]) => [key, strip(inner)]),
    );
  }
  return value;
}

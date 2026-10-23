// Repeater cells arrive as arrays after Excel parsing.
export function isNoChanges(value: unknown): boolean {
  const text = Array.isArray(value) && value.length === 1 ? value[0] : value;
  return typeof text === 'string' && /^no\s+(?:changes|chnages)$/i.test(text.trim());
}

export function resolveCmsImport(
  incoming: Record<string, unknown>,
  existing: Record<string, unknown>,
): Record<string, unknown> {
  const content: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(incoming)) {
    if (!isNoChanges(value)) content[key] = value;
    else if (Object.prototype.hasOwnProperty.call(existing, key)) content[key] = existing[key];
  }
  return content;
}

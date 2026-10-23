// Accept both typed \n separators and Excel in-cell line breaks.
export function normalizeContentNewlines(value: string): string {
  return value.replace(/\\r\\n|\\n|\r\n|\r/g, '\n');
}

export function splitContentLines(value: string): string[] {
  return normalizeContentNewlines(value).split('\n').map(line => line.trim()).filter(Boolean);
}

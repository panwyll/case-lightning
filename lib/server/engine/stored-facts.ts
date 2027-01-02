/**
 * What was read from a document, whichever way it is kept: the reader stores its facts inside a record of how they were
 * read ({ facts, _pipeline }); a demo's or a scenario's file carries them bare. `role` asks for one reading only: a file
 * holding two searches is read once for each, and the last reading is the one on the document.
 */
export function storedFacts(stored: unknown, role?: string): unknown {
  const s = stored as { facts?: unknown; _pipeline?: { role?: string } } | null | undefined;
  if (!s?._pipeline) return s ?? null;
  return !role || s._pipeline.role === role ? s.facts ?? null : null;
}

/**
 * Demo only (the local-only conveniences, lib/server/local-demo.ts): what the demo's own email attachments say, so
 * filing one reads it into the case in front of people without an AI key. The engine with no key reads a document's
 * stored facts (FixtureExtractor), as the showcase's documents are read; these are the stored facts for the PDFs the
 * stand-in mailbox serves (scripts/dev-demo-attachments.ts, a local file), found by file name.
 */
import { localOnly } from './local-demo';
import type { DocumentClassification } from './engine/ports';

export interface DemoReading {
  classification: DocumentClassification;
  docType: string;
  facts: unknown;
}

export async function demoReading(fileName: string | null | undefined): Promise<DemoReading | null> {
  if (!fileName || !localOnly()) return null;
  const step = 'demo-attachments'; // a local (gitignored) file: resolved when it runs, so a build without it still builds
  const mod = (await import(`../../scripts/dev-${step}.ts`).catch(() => null)) as { READINGS?: Record<string, DemoReading> } | null;
  return mod?.READINGS?.[fileName] ?? null;
}

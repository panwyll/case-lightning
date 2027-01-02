/** Events a later undo took back: still on the log, read as never having happened. An undo that was itself undone takes nothing back. */
export function undoneIds(log: Array<{ id: string; seq: number; type: string; payload: unknown }>): Set<string> {
  const out = new Set<string>();
  for (const e of [...log].sort((a, b) => b.seq - a.seq)) {
    if (out.has(e.id)) continue;
    const p = e.payload as { completionEventId?: string; eventIds?: string[] };
    if (e.type === 'manual_step_undone' && p.completionEventId) out.add(p.completionEventId);
    else if (e.type === 'action_undone') for (const id of p.eventIds ?? []) out.add(id);
  }
  return out;
}

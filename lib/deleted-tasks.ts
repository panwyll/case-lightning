/**
 * Deleting a task hides it, but the case may still need the step. If that leaves a live case with
 * nothing on anyone's list (no task, no issue, no wait on someone else), the case would stop in
 * silence: so the deleted steps it still needs come back, marked. Deleted messages stay deleted.
 */
export function withoutDeleted<T extends { matterId: string; ref: { type: string; id: string } }>(items: T[], gone: Set<string>): Array<T & { stillNeeded?: true }> {
  const isGone = (i: T) => gone.has(`${i.matterId}|${i.ref.type}:${i.ref.id}`);
  const moving = new Set(items.filter((i) => !isGone(i)).map((i) => i.matterId));
  return items.flatMap((i): Array<T & { stillNeeded?: true }> => !isGone(i) ? [i] : i.ref.type === 'step' && !moving.has(i.matterId) ? [{ ...i, stillNeeded: true }] : []);
}

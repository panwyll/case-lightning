/**
 * A task somebody else has just dealt with ("Decision already approved."): its row goes the same way. Every other refusal
 * is a refusal, the send that cannot go included ("Not sent. The contract is not on the case yet"), though both are a 409.
 */
export const settledElsewhere = (e: unknown): boolean => (e as { status?: number } | null)?.status === 409 && /^Decision already /i.test(e instanceof Error ? e.message : '');

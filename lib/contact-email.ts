/**
 * matter_contact is keyed on email, so someone a case system gives no address for is kept under a stand-in key. It is
 * never an address: `.invalid` is reserved (RFC 2606) and can never be anyone's domain, and everything that writes to or
 * shows a contact reads the address through realEmail(). The older forms used domains a stranger could own.
 */
export const standInEmail = (system: string, id: string): string => `${id}@${system}.invalid`;

export const isStandInEmail = (email: string | null | undefined): boolean =>
  /@(?:[^@\s]+\.invalid|(?:clio|actionstep|intouch)\.party|leap\.card)$/i.test((email ?? '').trim());

/** The address to write to, or null when there is none. */
export const realEmail = (email: string | null | undefined): string | null => {
  const e = (email ?? '').trim();
  return e && !isStandInEmail(e) ? e : null;
};

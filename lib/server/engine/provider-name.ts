/** A search or ID provider as a person reads it: the engine and the log keep its key; a stand-in has no name to show. */
export const providerName = (p: string | null | undefined, unnamed = 'the ID provider'): string =>
  !p || /^mock|stub/i.test(p) ? unnamed : p === 'infotrack' ? 'InfoTrack' : p === 'intouch' ? 'InTouch' : p === 'leap' ? 'LEAP' : p;

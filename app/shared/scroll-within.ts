/** Bring something into view inside its own scrolling box. Never the page: what the person is reading stays where it is. */
export function scrollWithin(el: HTMLElement | null | undefined, box?: HTMLElement | null, behavior: ScrollBehavior = 'auto'): void {
  if (!el) return;
  let host = box ?? el.parentElement;
  while (!box && host && !(host.scrollHeight > host.clientHeight && /auto|scroll/.test(getComputedStyle(host).overflowY))) host = host.parentElement;
  if (!host || host === document.body || host === document.documentElement || host.classList.contains('sh-main')) return;
  const a = el.getBoundingClientRect(), b = host.getBoundingClientRect();
  host.scrollTo({ top: host.scrollTop + a.top - b.top - (host.clientHeight - a.height) / 2, behavior });
}

/** autoFocus without the browser scrolling the page to the field. Use as a ref. */
export const focusQuietly = (el: HTMLElement | null): void => { el?.focus({ preventScroll: true }); };

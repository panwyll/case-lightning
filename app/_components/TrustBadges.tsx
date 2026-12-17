/**
 * What an IT or compliance reviewer looks for first, in one row: Cyber Essentials, the Outlook add-in approved on
 * Microsoft AppSource, the WhatsApp Business Platform approved by Meta, and the ICO register. On the security page,
 * the landing page and the Book A Demo page. The facts live in lib/company.ts.
 */
import { Lock, WhatsAppIcon } from '@/app/shared/icons';
import { APPSOURCE_URL, CYBER_ESSENTIALS, ICO_ON_REGISTER, ICO_REG, ICO_REGISTER_URL } from '@/lib/company';

/** Microsoft's four squares, for the verified publisher badge. */
function MicrosoftMark({ className }: { className: string }) {
  return (
    <svg viewBox="0 0 21 21" width="22" height="22" aria-hidden="true" className={className}>
      <rect x="0" y="0" width="10" height="10" fill="#F25022" />
      <rect x="11" y="0" width="10" height="10" fill="#7FBA00" />
      <rect x="0" y="11" width="10" height="10" fill="#00A4EF" />
      <rect x="11" y="11" width="10" height="10" fill="#FFB900" />
    </svg>
  );
}

/**
 * The four as cards, for the security page and the FAQ. The official Cyber Essentials mark (60px wide at least, never
 * altered: IASME's rule), the other marks at a like size, and the certificate itself one click away.
 */
export function TrustBadges({ className = '' }: { className?: string }) {
  const ce = CYBER_ESSENTIALS;
  const box = 'flex min-w-0 flex-col items-center rounded-xl border border-line bg-white/70 px-2 py-4 text-center';
  const mark = 'flex h-[76px] items-center justify-center';
  const icon = 'h-12 w-12 shrink-0';
  const title = 'mt-2 flex min-h-[2.5em] items-center justify-center text-sm font-semibold leading-tight text-ink';
  const sub = 'mt-1 block text-xs text-ink-soft';
  const link = 'underline decoration-violet/40 underline-offset-4';
  const hover = 'transition hover:border-violet/50';
  return (
    <div className={`grid grid-cols-2 gap-2 sm:gap-3 md:grid-cols-4 ${className}`}>
      <div className={box}>
        <iframe src={ce.badgeEmbed} title="Cyber Essentials Certified" referrerPolicy="no-referrer" className="h-[76px] w-[76px] shrink-0 border-0" />
        <a href={ce.certificateSrc} target="_blank" rel="noopener noreferrer">
          <span className={title}>Cyber Essentials Certified</span>
          <span className={`${sub} ${link}`}>View Certificate</span>
        </a>
      </div>
      <a href={APPSOURCE_URL} target="_blank" rel="noopener noreferrer" className={`${box} ${hover}`}>
        <span className={mark}><MicrosoftMark className={icon} /></span>
        <span className={title}>Microsoft Verified Publisher</span>
        <span className={`${sub} ${link}`}>Add-in on AppSource</span>
      </a>
      <div className={box}>
        <span className={mark}><WhatsAppIcon size={48} className={`${icon} text-[#25D366]`} /></span>
        <span className={title}>WhatsApp Business Platform</span>
        <span className={sub}>Approved by Meta</span>
      </div>
      {ICO_ON_REGISTER ? (
        <a href={ICO_REGISTER_URL} target="_blank" rel="noopener noreferrer" className={`${box} ${hover}`}>
          <span className={mark}><Lock size={48} className={`${icon} text-violet`} /></span>
          <span className={title}>ICO Registered</span>
          <span className={`${sub} ${link}`}>{ICO_REG} on the register</span>
        </a>
      ) : (
        <div className={box}>
          <span className={mark}><Lock size={48} className={`${icon} text-violet`} /></span>
          <span className={title}>ICO Registered</span>
          <span className={sub}>Information Commissioner’s Office</span>
        </div>
      )}
    </div>
  );
}

/**
 * The same four, quiet, for the landing page's first screen and Book A Demo: the official Cyber Essentials mark (60px wide at least,
 * IASME's rule) beside the other three as small lines, no boxes.
 */
export function TrustCluster({ className = '' }: { className?: string }) {
  const ce = CYBER_ESSENTIALS;
  const row = 'flex items-center gap-2';
  const icon = 'h-4 w-4 shrink-0';
  return (
    <div className={`flex items-center gap-3 text-left text-xs font-medium text-ink-soft ${className}`}>
      <iframe src={ce.badgeEmbed} title="Cyber Essentials Certified" referrerPolicy="no-referrer" className="h-[76px] w-[76px] shrink-0 border-0" />
      <div className="grid gap-1.5">
        <a href={APPSOURCE_URL} target="_blank" rel="noopener noreferrer" className={`${row} hover:text-ink`}><MicrosoftMark className={icon} />Microsoft Verified Publisher</a>
        <span className={row}><WhatsAppIcon size={16} className={`${icon} text-[#25D366]`} />WhatsApp Business Platform</span>
        {ICO_ON_REGISTER
          ? <a href={ICO_REGISTER_URL} target="_blank" rel="noopener noreferrer" className={`${row} hover:text-ink`}><Lock size={16} className={`${icon} text-violet`} />ICO Registered</a>
          : <span className={row}><Lock size={16} className={`${icon} text-violet`} />ICO Registered</span>}
      </div>
    </div>
  );
}

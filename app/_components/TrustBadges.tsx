/**
 * What an IT or compliance reviewer looks for first, in one row: Cyber Essentials, the Outlook add-in approved on
 * Microsoft AppSource, the WhatsApp Business Platform approved by Meta, and the ICO register. On the security page,
 * the landing page and the Book A Demo page. The facts live in lib/company.ts.
 */
import { Shield, CheckCircle, Lock, WhatsAppIcon } from '@/app/shared/icons';
import { APPSOURCE_URL, CYBER_ESSENTIALS, ICO_ON_REGISTER, ICO_REG, ICO_REGISTER_URL } from '@/lib/company';

/** Microsoft's four squares, for the verified publisher badge. */
function MicrosoftMark({ className = ICON }: { className?: string }) {
  return (
    <svg viewBox="0 0 21 21" width="22" height="22" aria-hidden="true" className={className}>
      <rect x="0" y="0" width="10" height="10" fill="#F25022" />
      <rect x="11" y="0" width="10" height="10" fill="#7FBA00" />
      <rect x="0" y="11" width="10" height="10" fill="#00A4EF" />
      <rect x="11" y="11" width="10" height="10" fill="#FFB900" />
    </svg>
  );
}

/** Small on phones so the row doesn't push the page down; full size from sm. */
const ICON = 'h-[18px] w-[18px] shrink-0 sm:h-[22px] sm:w-[22px]';

export function TrustBadges({ dark = false, className = '' }: { dark?: boolean; className?: string }) {
  const box = `flex min-w-0 items-center gap-2 rounded-lg border px-2.5 py-2 sm:gap-3 sm:rounded-xl sm:px-4 sm:py-3 ${dark ? 'border-paper/15 bg-paper/5' : 'border-line bg-white/70'}`;
  const title = `block text-xs font-semibold leading-tight sm:text-sm sm:leading-normal ${dark ? 'text-paper' : 'text-ink'}`;
  const sub = `hidden text-sm sm:block ${dark ? 'text-paper/70' : 'text-ink-soft'}`;
  const link = 'underline decoration-violet/40 underline-offset-4';
  const ce = CYBER_ESSENTIALS;
  return (
    <div className={`grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4 ${className}`}>
      <a href={ce.certificateSrc} target="_blank" rel="noopener noreferrer" className={`${box} transition hover:border-violet/50`}>
        <Shield size={22} className={`${ICON} text-violet`} aria-hidden="true" />
        <span className="min-w-0">
          <span className={title}>Cyber Essentials Certified</span>
          <span className={`${sub} ${link}`}>View Certificate</span>
        </span>
      </a>
      <a href={APPSOURCE_URL} target="_blank" rel="noopener noreferrer" className={`${box} transition hover:border-violet/50`}>
        <MicrosoftMark />
        <span className="min-w-0">
          <span className={title}>Microsoft Verified Publisher <CheckCircle size={14} className="hidden align-[-2px] text-violet sm:inline-block" aria-hidden="true" /></span>
          <span className={`${sub} ${link}`}>Outlook add-in on AppSource</span>
        </span>
      </a>
      <div className={box}>
        <WhatsAppIcon size={22} className={`${ICON} text-[#25D366]`} aria-hidden="true" />
        <span className="min-w-0">
          <span className={title}>WhatsApp Business Platform</span>
          <span className={sub}>Approved by Meta</span>
        </span>
      </div>
      {ICO_ON_REGISTER ? (
        <a href={ICO_REGISTER_URL} target="_blank" rel="noopener noreferrer" className={`${box} transition hover:border-violet/50`}>
          <Lock size={22} className={`${ICON} text-violet`} aria-hidden="true" />
          <span className="min-w-0">
            <span className={title}>ICO Registered</span>
            <span className={`${sub} ${link}`}>{ICO_REG} on the register</span>
          </span>
        </a>
      ) : (
        <div className={box}>
          <Lock size={22} className={`${ICON} text-violet`} aria-hidden="true" />
          <span className="min-w-0">
            <span className={title}>ICO Registered</span>
            <span className={sub}>Information Commissioner’s Office</span>
          </span>
        </div>
      )}
    </div>
  );
}

/**
 * The same four, quiet, for the landing page's first screen: the official Cyber Essentials mark (60px wide at least,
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

/**
 * What an IT or compliance reviewer looks for first, in one row: Cyber Essentials, the Outlook add-in approved on
 * Microsoft AppSource, the WhatsApp Business Platform approved by Meta, and the ICO register. On the security page,
 * the landing page and the Book A Demo page. The facts live in lib/company.ts.
 */
import { Shield, CheckCircle, Lock, WhatsAppIcon } from '@/app/shared/icons';
import { APPSOURCE_URL, CYBER_ESSENTIALS, ICO_ON_REGISTER, ICO_REG, ICO_REGISTER_URL } from '@/lib/company';

/** Microsoft's four squares, for the verified publisher badge. */
function MicrosoftMark() {
  return (
    <svg viewBox="0 0 21 21" width="22" height="22" aria-hidden="true" className={ICON}>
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
      <a href={ce.certificateSrc ?? ce.lookupUrl} target="_blank" rel="noopener noreferrer" className={`${box} transition hover:border-violet/50`}>
        {ce.badgeSrc
          ? <img src={ce.badgeSrc} alt="Cyber Essentials Certified" width={40} height={40} className="h-7 w-7 shrink-0 object-contain sm:h-10 sm:w-10" />
          : <Shield size={22} className={`${ICON} text-violet`} aria-hidden="true" />}
        <span className="min-w-0">
          <span className={title}>Cyber Essentials Certified</span>
          <span className={`${sub} ${link}`}>{ce.certificateSrc ? 'View Certificate' : 'Verify With IASME'}</span>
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

import { CYBER_ESSENTIALS } from '@/lib/company';

// ── Brands ────────────────────────────────────────────────────────────────────
// Case Lightning is the parent brand; CONVEYi is its first product. Sub-brands
// (finance, legal, etc.) live as products under the Case Lightning umbrella.
export const PARENT_BRAND = 'Case Lightning';
export const BRAND = 'CONVEYi';

/** Case Lightning wordmark: a bolt of "Lightning" in violet. */
export function CaseLightningWordmark({ className = '' }: { className?: string }) {
  return (
    <span className={`font-sans font-extrabold tracking-tight text-ink ${className}`}>
      Case<span className="text-violet"> Lightning</span>
    </span>
  );
}

/** CONVEYi wordmark: CONVE + violet Yi, matching the brand creative. */
export function Wordmark({ className = '' }: { className?: string }) {
  return (
    <span className={`font-sans font-extrabold tracking-tight text-ink ${className}`}>
      CONVE<span className="text-violet">Yi</span>
    </span>
  );
}

// ── UTM / CTA helpers ─────────────────────────────────────────────────────────
export const UTM = {
  medium: 'cta',
  campaign: 'conveyi_launch',
} as const;

export const ROUTES = {
  home: '/',
  // The primary conversion path: explain the Microsoft consent screen, then sign the
  // firm in and let it scan its own mailbox. No card. /waitlist is still live as the
  // "talk to a human first" route (ROUTES.contact) — it just isn't the default CTA any
  // more, because a paid visitor landing on a waitlist form converts nobody.
  signup: '/get-started',
  contact: '/waitlist',
  /** A 15-minute demo, booked from the landing page (app/conveyi/demo). */
  demo: '/conveyi/demo',
  conveyi: '/conveyi',
  pricing: '/conveyi/pricing',
  howItWorks: '/conveyi/how-it-works',
  faq: '/conveyi/faq',
  support: '/conveyi/support',
} as const;

// The live Microsoft Marketplace (AppSource) listing — product id assigned at publish.
// appsource.microsoft.com redirects to marketplace.microsoft.com; kept on the AppSource
// host because that's the name people recognise.
export const APPSOURCE_URL = 'https://appsource.microsoft.com/en-gb/product/office/WA200011627';

// Nav links for the CONVEYi product site.
export const CONVEYI_NAV = [
  { href: ROUTES.howItWorks, label: 'How It Works' },
  { href: `${ROUTES.conveyi}#pricing`, label: 'Pricing' },
  { href: ROUTES.faq, label: 'FAQ' },
] as const;

export function ctaHref(path: string, source: string, content: string) {
  const p = new URLSearchParams({
    utm_source: source,
    utm_medium: UTM.medium,
    utm_campaign: UTM.campaign,
    utm_content: content,
  });
  return `${path}?${p.toString()}`;
}


// ── Shared exports ─────────────────────────────────────────────────────────────
export { NavHeader } from './NavHeader';
export type { CtaProps } from './Cta';
export { Cta } from './Cta';

// ── CONVEYi product footer ──────────────────────────────────────────────────
/** `badge={false}` where the page already shows the Cyber Essentials mark on the same screen. */
export function SiteFooter({ badge = true }: { badge?: boolean }) {
  return (
    <footer className="border-t border-line bg-paper px-6 py-12">
      <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-6 md:flex-row md:items-center">
        <div>
          <Wordmark className="text-2xl" />
          <span className="ml-2 text-sm text-ink-soft">
            by <a href={ROUTES.home} className="font-medium hover:text-ink">{PARENT_BRAND}</a>
          </span>
          <p className="mt-2 max-w-sm text-sm text-ink-soft">
            Every case keeps moving. Works with LEAP, InTouch and Outlook.
          </p>
        </div>
        <nav className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-ink-soft">
          <a href={ROUTES.howItWorks} className="hover:text-ink">How It Works</a>
          <a href={`${ROUTES.conveyi}#pricing`} className="hover:text-ink">Pricing</a>
          <a href={ROUTES.faq} className="hover:text-ink">FAQ</a>
          <a href={ROUTES.support} className="hover:text-ink">Support</a>
          <a href="/conveyi/security" className="hover:text-ink">Security</a>
          <a href="/conveyi/privacy" className="hover:text-ink">Privacy</a>
          <a href="/conveyi/terms" className="hover:text-ink">Terms</a>
          <a href={ROUTES.signup} className="hover:text-ink">Get Started</a>
          <a href={ROUTES.home} className="hover:text-ink">{PARENT_BRAND}</a>
        </nav>
        {badge && (
          <iframe
            src={CYBER_ESSENTIALS.badgeEmbed}
            title="Cyber Essentials Certified"
            loading="lazy"
            referrerPolicy="no-referrer"
            className="h-[104px] w-[104px] shrink-0 border-0"
          />
        )}
      </div>
      <p className="mx-auto mt-8 max-w-6xl text-xs text-ink-soft/70">
        © {new Date().getFullYear()} {BRAND}, a {PARENT_BRAND} product. GDPR-compliant. Your mailbox stays in your own Microsoft 365.
      </p>
    </footer>
  );
}

// ── Case Lightning umbrella footer ──────────────────────────────────────────
export function CaseLightningFooter() {
  return (
    <footer className="border-t border-line bg-paper px-6 py-12">
      <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-6 md:flex-row md:items-center">
        <div>
          <CaseLightningWordmark className="text-2xl" />
          <p className="mt-2 max-w-sm text-sm text-ink-soft">
            Case management that lives in the tools you already use: your operating system and your email. Built for finance, legal, and any document-heavy workflow.
          </p>
        </div>
        <nav className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-ink-soft">
          <a href={ROUTES.conveyi} className="hover:text-ink">CONVEYi</a>
          <a href="#products" className="hover:text-ink">Products</a>
          <a href="#custom" className="hover:text-ink">Custom Builds</a>
          <a href={ROUTES.signup} className="hover:text-ink">Get Started</a>
        </nav>
      </div>
      <p className="mx-auto mt-8 max-w-6xl text-xs text-ink-soft/70">
        © {new Date().getFullYear()} {PARENT_BRAND}. Native to your OS and inbox. Your data stays in your own tenant.
      </p>
    </footer>
  );
}

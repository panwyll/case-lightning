import type { Metadata } from 'next';
import { ctaHref, ROUTES, Cta, NavHeader, SiteFooter } from '../../_components/shared';
import { TrustBadges } from '../../_components/TrustBadges';
import { CYBER_ESSENTIALS, ICO_REG, LEGAL_ENTITY } from '@/lib/company';

export const metadata: Metadata = {
  title: 'FAQ — CONVEYi',
  description:
    'Common questions about CONVEYi: GDPR, where your data lives, onboarding, pricing and our guarantee: pay nothing until your team handles double the cases.',
};

const PAGE_SOURCE = 'faq';

const faqs = [
  {
    q: 'Is our data safe? Is it GDPR-compliant?',
    a: 'Yes. CONVEYi is GDPR-compliant by design. Your emails and case files stay inside your own Microsoft 365 tenant — we don’t copy them to a separate portal or store your documents on our servers. Every action is logged so you have a full audit trail.',
  },
  {
    q: 'Are you certified?',
    a: `Yes. ${LEGAL_ENTITY}, the company behind CONVEYi, is Cyber Essentials certified, the government-backed security scheme (certificate ${CYBER_ESSENTIALS.certificate}, since ${CYBER_ESSENTIALS.certifiedOn}). Our Outlook add-in is approved on Microsoft AppSource from a Microsoft Verified Publisher, our WhatsApp messaging runs on Meta’s approved WhatsApp Business Platform, and we are on the ICO’s data protection register (${ICO_REG}). The detail is on our security page.`,
  },
  {
    q: 'Do we have to move our files or learn a new system?',
    a: 'No. That’s the whole point. CONVEYi works inside Outlook, files into your existing OneDrive, and keeps every case on a live board. There’s no migration, no new login, and no “portal” to learn — if your team can use Outlook, they can use CONVEYi today.',
  },
  {
    q: 'How long does setup take?',
    a: 'Minutes. There’s effectively zero onboarding overhead — you add the CONVEYi add-in to Outlook and you’re working. No training day, no data import, no IT project.',
  },
  {
    q: 'Where do the case files actually live?',
    a: 'Each case gets its own folder in your OneDrive for its documents, and a live case record in CONVEYi for parties, key dates and outstanding tasks. You can open and edit the files like any other — CONVEYi just keeps the record current for you.',
  },
  {
    q: 'Will it send emails to clients on its own?',
    a: 'Only if you explicitly switch that on. By default everything is draft-only — replies land in your Drafts for a human to check and send. Automatic sending is opt-in per rule, limited to routine updates, and you can turn it off at any time.',
  },
  {
    q: 'How does £80 per case work?',
    a: 'There is one plan and one price. Everyone in the firm gets the whole product — the Outlook add-in, case-aware drafting, auto-triage, auto-rules, AI document packs, the OneDrive knowledge base, the case board and the team layer (workload dashboard, assignment, admin oversight). A case is charged once, the first time CONVEYi drafts a reply, reviews or generates a document, or reconciles that matter: £80 + VAT goes on that month’s invoice and that case is never charged again. Triage, matching and summaries run free on every email, so a case you never draft on costs nothing, and cases it works on before your caseload has doubled are never charged. There are no seats, no monthly fee and no tiers.',
  },
  {
    q: 'What if we don’t double our capacity?',
    a: 'You pay nothing until it does. Before you start we measure your firm’s capacity: a typical week across the team, never one person’s figures. CONVEYi is free until that has doubled. No lock-in either way.',
  },
  {
    q: 'Does it work with Gmail?',
    a: 'Not yet — CONVEYi is built for Outlook and Microsoft 365, which is where most UK conveyancing firms already work. Other platforms are on the roadmap.',
  },
];

export default function FaqPage() {
  return (
    <main className="bg-paper text-ink antialiased">
      <NavHeader signupHref={ctaHref(ROUTES.signup, PAGE_SOURCE, 'nav_signup')} />

      <section className="px-6 pt-16 pb-8 md:pt-24">
        <div className="mx-auto max-w-3xl">
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-violet">FAQ</p>
          <h1 className="mt-4 font-serif text-5xl font-semibold leading-tight tracking-tight md:text-6xl">
            The questions firms actually ask.
          </h1>
        </div>
      </section>

      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-3xl divide-y divide-line border-y border-line">
          <TrustBadges className="my-6" />
          {faqs.map((item) => (
            <details key={item.q} className="group py-2">
              <summary className="flex cursor-pointer items-center justify-between gap-4 py-5">
                <span className="font-serif text-xl font-semibold tracking-tight">{item.q}</span>
                <span aria-hidden="true" className="shrink-0 text-2xl font-light text-violet transition-transform duration-200 group-open:rotate-45">
                  +
                </span>
              </summary>
              <p className="pb-6 pr-8 text-lg leading-relaxed text-ink-soft">{item.a}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="bg-ink px-6 py-20 text-paper md:py-24">
        <div className="mx-auto max-w-3xl text-center">
          <h2 className="font-serif text-4xl font-semibold tracking-tight md:text-5xl">Still have questions?</h2>
          <p className="mx-auto mt-4 max-w-xl text-lg text-paper/70">Get started and we’ll be in touch — or take a look at the plans.</p>
          <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Cta label="Get started" href={ctaHref(ROUTES.signup, PAGE_SOURCE, 'cta_signup')} dataCta="cta_signup" size="lg" />
            <Cta label="See pricing" href={ctaHref(ROUTES.pricing, PAGE_SOURCE, 'cta_pricing')} dataCta="cta_pricing" variant="secondary" size="lg" className="border-paper/30 text-paper hover:bg-paper hover:text-ink" />
          </div>
        </div>
      </section>

      <SiteFooter />
    </main>
  );
}

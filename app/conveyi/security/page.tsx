import type { Metadata } from 'next';
import { ctaHref, ROUTES, Cta, NavHeader, SiteFooter } from '../../_components/shared';

export const metadata: Metadata = {
  title: 'Security & data protection: CONVEYi',
  description:
    'How CONVEYi handles your firm’s data: how it works, what we store and where, encryption, the Microsoft permissions we ask for and why, sub-processors, and how to leave. Written for IT and compliance reviewers.',
};

const PAGE_SOURCE = 'security';

// NOTE TO OPERATOR: values in [square brackets] are facts only you can supply. Each is hidden from the page until it
// is filled in, so a reviewer never sees a placeholder. Same convention as /conveyi/privacy.
const LEGAL_ENTITY = 'AIFTRC LTD'; // matches ProviderName in the add-in manifest
const COMPANY_NO = '17313284'; // verified against Companies House
const ICO_REG = '[ICO registration number]';
const CYBER_ESSENTIALS = '[Cyber Essentials certificate number]';
const DB_REGION = 'UK (London)';

/**
 * Every third party that touches customer data, taken from the code (ai.ts, embeddings.ts, graph.ts, blob-store.ts,
 * billing.ts, comms/, open-banking/, integrations/). The second group only applies when a firm turns that feature on.
 */
const subProcessors: Array<[string, string, string, string]> = [
  ['Anthropic (Claude)', 'Reading documents and email, drafting replies and reports', 'The content being worked on and the case facts it needs', 'USA'],
  ['Groq', 'Transcribing recorded calls and voice notes; AI failover if Anthropic is unavailable', 'Audio you record or a client sends; content only when failover is active', 'USA'],
  ['Voyage AI or OpenAI', 'Search across a case file', 'Passages from case documents and email', 'USA'],
  ['Microsoft', 'Outlook and OneDrive through Microsoft Graph', 'Stays in your own Microsoft 365', 'Your tenant’s region'],
  ['Supabase', 'Database and private file storage', 'Case records, extracted facts, copies of case documents, audit log', DB_REGION],
  ['Vercel', 'Application hosting', 'Requests in transit', 'EU and US edge'],
  ['Stripe', 'Subscription billing', 'Billing contact and payment details (we never see card numbers)', 'USA and EU'],
  ['Resend', 'System email when a mailbox cannot be used', 'The address and the message', 'USA'],
];
const whenTurnedOn: Array<[string, string, string, string]> = [
  ['Meta (WhatsApp)', 'Client messages on your own WhatsApp Business number', 'Messages, files and voice notes your clients send, and what you send them', 'EU and USA'],
  ['TrueLayer or GoCardless', 'Open banking for proof of funds', 'Bank statements the client chooses to share', 'UK and EU'],
  ['InfoTrack', 'Ordering searches and ID checks', 'The details each order needs', 'UK'],
];

const permissions: Array<[string, string]> = [
  ['User.Read', 'Sign the person in, with their name and email.'],
  ['Mail.ReadWrite', 'Read case email in the person’s own mailbox, file it to the right case, and prepare drafts.'],
  ['Mail.Send', 'Send a message a person at your firm approved, or one your admin has set to go by itself (off unless switched on).'],
  ['MailboxSettings.ReadWrite', 'Colour case email with Outlook categories.'],
  ['Files.ReadWrite', 'The person’s own OneDrive: the case folders.'],
  ['Team.ReadBasic.All, ChannelMessage.Send', 'Optional: post case updates to a Teams channel your firm chooses. Unused unless turned on.'],
  ['offline_access', 'Keep filing and chasing between sign-ins.'],
];

const notRequested = [
  'Files.ReadWrite.All: we cannot see other people’s files',
  'Sites.ReadWrite.All: we do not touch SharePoint',
  'Mail.Read.Shared: we cannot read other people’s mailboxes',
  'Directory or admin permissions of any kind',
  'Application permissions: nothing runs as your whole organisation',
];

const jumpLinks: Array<[string, string]> = [
  ['#how', 'How it works'],
  ['#where', 'Where data lives'],
  ['#encryption', 'Encryption'],
  ['#permissions', 'Permissions'],
  ['#subprocessors', 'Sub-processors'],
  ['#tenancy', 'Separation'],
  ['#standards', 'Standards'],
  ['#exit', 'Leaving'],
  ['#paperwork', 'Paperwork'],
];

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-24 border-t border-line py-12 first:border-t-0">
      <h2 className="font-serif text-3xl font-semibold tracking-tight md:text-4xl">{title}</h2>
      <div className="mt-5 space-y-4 text-lg leading-relaxed text-ink-soft">{children}</div>
    </section>
  );
}

function Table({ head, rows }: { head?: string[]; rows: string[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="mt-2 w-full border-collapse text-base">
        {head && (
          <thead>
            <tr className="border-b border-line text-left text-sm uppercase tracking-wide text-ink-soft">
              {head.map((h) => <th key={h} className="py-2 pr-4 font-semibold">{h}</th>)}
            </tr>
          </thead>
        )}
        <tbody>
          {rows.map((r) => (
            <tr key={r[0]} className="border-b border-line align-top">
              {r.map((c, i) => <td key={i} className={i === 0 ? 'py-3 pr-4 font-semibold text-ink' : 'py-3 pr-4 text-ink-soft'}>{c}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function SecurityPage() {
  return (
    <main className="bg-paper text-ink antialiased">
      <NavHeader signupHref={ctaHref(ROUTES.signup, PAGE_SOURCE, 'nav_signup')} />

      <section className="px-6 pt-16 pb-4 md:pt-24">
        <div className="mx-auto max-w-3xl">
          <h1 className="font-serif text-5xl font-semibold leading-tight tracking-tight md:text-6xl">
            How CONVEYi handles your firm’s data.
          </h1>
          <p className="mt-5 text-lg text-ink-soft">
            Written for the person your firm asks to check this before you sign up. If you need something
            that isn’t here, ask and we’ll answer it properly.
          </p>
          <nav className="mt-7 flex flex-wrap gap-x-5 gap-y-2 text-sm font-medium text-ink-soft">
            {jumpLinks.map(([href, label]) => (
              <a key={href} href={href} className="underline decoration-violet/40 underline-offset-4 hover:text-ink">
                {label}
              </a>
            ))}
          </nav>
        </div>
      </section>

      <div className="mx-auto max-w-3xl px-6 pb-12">
        <Section id="how" title="How it works">
          <p>
            Each fee earner signs in with their Microsoft 365 account. CONVEYi reads the email in their own mailbox that
            belongs to a case, files it to that case, and reads what arrives (searches, offers, contracts, the client’s
            replies) to keep the case moving. What needs a person becomes a task on the Tasks list, with a reply or a
            document drafted for them to approve.
          </p>
          <p>
            If your firm uses InTouch or LEAP, CONVEYi connects to it with a key your firm creates and can withdraw at any
            time, and that system stays the record of your cases. Clients see their case on a portal that opens with a
            code emailed to them, and they can message you on WhatsApp if your firm connects its own number.
          </p>
          <p>
            <strong className="font-semibold text-ink">By default nothing goes out without a person.</strong> Every
            message to a client or the other side is approved first. Your admin can let specific kinds of message go by
            themselves (a chase, for example), one at a time, and switch them back at any time.
          </p>
        </Section>

        <Section id="where" title="Where your data lives">
          <p>
            Your mailbox stays in your own Microsoft 365. CONVEYi works inside it with each person’s own permissions and
            does not copy the mailbox anywhere.
          </p>
          <p>What we keep, in our database and private file storage in London, UK:</p>
          <ul className="ml-5 list-disc space-y-1">
            <li>The case record: reference, address, parties, stage, key dates and figures</li>
            <li>Copies of the documents filed on each case (email attachments, files from your case system, client uploads), so they can be read and opened from the case</li>
            <li>What was read from each document, with the page it came from</li>
            <li>The email that was filed to a case, and the messages sent from it</li>
            <li>An audit log of every action and who took it</li>
            <li>The sign-in tokens CONVEYi uses to act for each person, encrypted</li>
          </ul>
        </Section>

        <Section id="encryption" title="Encryption and access">
          <ul className="ml-5 list-disc space-y-2">
            <li><strong className="font-semibold text-ink">In transit:</strong> everything travels over HTTPS (TLS).</li>
            <li><strong className="font-semibold text-ink">At rest:</strong> the database and file storage are encrypted at rest by our hosting provider.</li>
            <li><strong className="font-semibold text-ink">Keys and tokens:</strong> Microsoft sign-in tokens and the keys for connected systems (InTouch, LEAP, InfoTrack, WhatsApp) are encrypted again by us with AES-256-GCM before they are stored.</li>
            <li><strong className="font-semibold text-ink">Files:</strong> stored in a private bucket that nothing outside CONVEYi can open. A file goes to a client as a link that asks for a code sent to their email, or as an attachment if the client asks for that.</li>
            <li><strong className="font-semibold text-ink">Inside your firm:</strong> people see the cases your firm has; admins decide who is an admin. Removing someone in CONVEYi ends their access and deletes their tokens.</li>
          </ul>
        </Section>

        <Section id="permissions" title="What we ask Microsoft for, and why">
          <p>
            Every permission is delegated: CONVEYi can only do what the signed-in person could already do themselves, in
            their own mailbox and OneDrive. CONVEYi is a Microsoft verified publisher, so the consent screen shows our
            verified company name.
          </p>
          <Table rows={permissions.map(([a, b]) => [a, b])} />
          <p className="pt-2">Deliberately <strong className="font-semibold text-ink">not</strong> requested:</p>
          <ul className="ml-5 list-disc space-y-1">
            {notRequested.map((n) => <li key={n}>{n}</li>)}
          </ul>
        </Section>

        <Section id="subprocessors" title="Sub-processors">
          <p>
            The third parties that may process your data, what for, and where. The AI providers process content in the
            United States. Anthropic does not train its models on data sent through its API, and your files are never used
            to train anything.
          </p>
          <Table head={['Provider', 'Purpose', 'Data', 'Region']} rows={subProcessors} />
          <p className="pt-2">Only when your firm turns the feature on:</p>
          <Table head={['Provider', 'Purpose', 'Data', 'Region']} rows={whenTurnedOn} />
          <p className="text-base">
            Your own case system (InTouch or LEAP) is your provider rather than ours: we connect to it with your key.
            A firm can bring its own Anthropic key, and its AI work then runs on its own Anthropic account.
          </p>
        </Section>

        <Section id="tenancy" title="Separation between firms">
          <p>
            Every record carries the firm it belongs to, and every query is scoped to the signed-in person’s firm. One firm
            cannot see another firm’s cases, documents or audit trail. When your firm acts on both sides of a transaction,
            the system will not let the same person handle both cases.
          </p>
          <p>AI requests are built from one firm’s case at a time and never form part of another firm’s answer.</p>
        </Section>

        <Section id="standards" title="Security standards">
          <p>
            We review CONVEYi against the OWASP Application Security Verification Standard at Level 1, the baseline
            for a web app that holds personal data. The last review was in December 2026. What it found is either fixed
            or written down with what we are doing about it. Ask and we will send you the
            review.
          </p>
          <p>
            How we run the service follows the NCSC Cloud Security Principles. Our statement against each of the
            fourteen principles is yours on request.
          </p>
          <p>
            Neither is a certificate: they are our own checks, written so your IT team can test them. A penetration
            test by an outside firm is planned alongside Cyber Essentials Plus.
          </p>
        </Section>

        <Section id="exit" title="Leaving, and getting your data out">
          <p>
            Your email stays in your mailbox and your case folders stay in your OneDrive. If you use InTouch or LEAP, your
            cases were there all along.
          </p>
          <p>
            Ask us to close your account and we delete your firm’s data from our database and file storage: cases,
            documents, extracted facts, search index and audit log. To cut access straight away, your IT admin removes
            CONVEYi in Microsoft Entra (Enterprise applications) and withdraws any case system key.
          </p>
        </Section>

        <Section id="paperwork" title="Paperwork your firm will want">
          <ul className="ml-5 list-disc space-y-2">
            <li><strong className="font-semibold text-ink">Data processing agreement:</strong> we sign yours or provide ours.</li>
            <li><strong className="font-semibold text-ink">Security questionnaires:</strong> send yours over and we complete it.</li>
            <li><strong className="font-semibold text-ink">Microsoft:</strong> verified publisher in Microsoft Entra.</li>
            {/* Hidden until filled in: a page for compliance reviewers must never show a placeholder. */}
            {!CYBER_ESSENTIALS.startsWith('[') && <li><strong className="font-semibold text-ink">Cyber Essentials:</strong> certificate {CYBER_ESSENTIALS}.</li>}
            {!ICO_REG.startsWith('[') && <li><strong className="font-semibold text-ink">ICO registration:</strong> {ICO_REG}.</li>}
            <li><strong className="font-semibold text-ink">A breach:</strong> we tell you without undue delay, with what happened and what we are doing, so you can meet your own duties.</li>
            <li><strong className="font-semibold text-ink">Company:</strong> {LEGAL_ENTITY}, registered in England and Wales, no. {COMPANY_NO}.</li>
            <li><strong className="font-semibold text-ink">Privacy policy:</strong> <a href="/conveyi/privacy" className="underline decoration-violet/40 underline-offset-4 hover:text-ink">the full UK GDPR notice</a>, including your rights as a data subject.</li>
          </ul>
          <p>
            If you are Lexcel-accredited, this page is written to answer your supplier due diligence. Ask for anything
            missing.
          </p>
        </Section>

        <Section id="contact" title="Ask us something">
          <p>
            Security questions get a real answer from someone who has read the code, usually the same day.
          </p>
          <div className="pt-2">
            <Cta label="Get In Touch" href={ctaHref(ROUTES.signup, PAGE_SOURCE, 'security_contact')} dataCta="security_contact" size="lg" />
          </div>
        </Section>
      </div>

      <SiteFooter />
    </main>
  );
}

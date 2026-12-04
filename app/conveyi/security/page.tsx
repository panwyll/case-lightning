import type { Metadata } from 'next';
import { Shield, CheckCircle } from '@/app/shared/icons';
import { ctaHref, ROUTES, Cta, NavHeader, SiteFooter } from '../../_components/shared';

export const metadata: Metadata = {
  title: 'Security & data protection: CONVEYi',
  description: 'CONVEYi security and data protection for IT and compliance reviewers: data stored, encryption, Microsoft permissions, sub-processors and standards.',
};

const PAGE_SOURCE = 'security';

// NOTE TO OPERATOR: values in [square brackets] are facts only you can supply. Each is hidden from the page until it
// is filled in, so a reviewer never sees a placeholder. Same convention as /conveyi/privacy.
const LEGAL_ENTITY = 'AIFTRC LTD'; // matches ProviderName in the add-in manifest
const COMPANY_NO = '17313284'; // verified against Companies House
const ICO_REG = '[ICO registration number]';
const CYBER_ESSENTIALS = '[Cyber Essentials certificate number]';
const DB_REGION = 'UK (London)';
const APPSOURCE_URL = 'https://appsource.microsoft.com/en-gb/product/office/WA200011627';
const certified = !CYBER_ESSENTIALS.startsWith('[');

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
  ['User.Read', 'Sign-in: name and email.'],
  ['Mail.ReadWrite', 'Read and file case email in the person’s own mailbox. Prepare drafts.'],
  ['Mail.Send', 'Send approved messages, and message types an admin has set to send automatically (off by default).'],
  ['MailboxSettings.ReadWrite', 'Apply Outlook categories to case email.'],
  ['Files.ReadWrite', 'Case folders in the person’s own OneDrive.'],
  ['Team.ReadBasic.All, ChannelMessage.Send', 'Optional. Case updates to a Teams channel the firm chooses. Unused unless turned on.'],
  ['offline_access', 'Filing and chasing between sign-ins.'],
];

const notRequested: Array<[string, string]> = [
  ['Files.ReadWrite.All', 'No access to other people’s files'],
  ['Sites.ReadWrite.All', 'No SharePoint access'],
  ['Mail.Read.Shared', 'No access to other people’s mailboxes'],
  ['Directory and admin scopes', 'None'],
  ['Application permissions', 'None: nothing runs as the whole organisation'],
];

const how: Array<[string, string]> = [
  ['Sign-in', 'Microsoft 365 (Entra ID), or a one-time link sent by email.'],
  ['Email', 'Read in each person’s own mailbox and filed to the case. The mailbox is not copied.'],
  ['Case systems', 'InTouch and LEAP, through a key the firm issues and can revoke. The case system stays the record.'],
  ['Clients', 'Portal opened by link plus a code sent to the client’s email. WhatsApp only on the firm’s own number, if connected.'],
  ['Outgoing messages', 'Approved by a person by default. An admin can let named message types send automatically, and turn them off again.'],
];

const stored: Array<[string, string]> = [
  ['Case record', 'Reference, address, parties, stage, key dates and figures'],
  ['Documents', 'Copies of files filed to a case: email attachments, case system files, client uploads'],
  ['Extracted facts', 'What was read from each document, with the page it came from'],
  ['Email', 'Messages filed to a case, and messages sent from it'],
  ['Audit log', 'Every action, with who took it and when'],
  ['Tokens', 'Microsoft sign-in tokens, encrypted'],
];

const encryption: Array<[string, string]> = [
  ['In transit', 'TLS on every connection. HSTS enforced.'],
  ['At rest', 'Database and file storage encrypted by the hosting provider.'],
  ['Secrets', 'Microsoft tokens and connected-system keys (InTouch, LEAP, InfoTrack, WhatsApp) encrypted again with AES-256-GCM.'],
  ['Files', 'Private bucket, reachable only through the app. Sent to clients as a code-protected link.'],
  ['Sessions', 'Signed, httpOnly, secure cookies. Seven-day expiry. Ended on the server at sign-out.'],
  ['Users', 'Removing a person ends their access and deletes their tokens.'],
];

const separation: Array<[string, string]> = [
  ['Between firms', 'Every record carries its firm. Every query is scoped to the signed-in person’s firm, taken from the session.'],
  ['Both sides of a transaction', 'One person cannot be assigned to both cases.'],
  ['AI requests', 'Built from one firm’s case at a time.'],
];

const standards: Array<[string, string]> = [
  ['OWASP ASVS Level 1', 'Self-assessed, December 2026. Findings fixed or tracked. Report on request.'],
  ['NCSC Cloud Security Principles', 'Statement against all fourteen principles. On request.'],
  ['Cyber Essentials', certified ? `Certified, certificate ${CYBER_ESSENTIALS}.` : 'Certification in progress.'],
  ['Penetration test', 'Planned, with Cyber Essentials Plus.'],
];

const leaving: Array<[string, string]> = [
  ['Email and folders', 'Remain in your Microsoft 365 and OneDrive.'],
  ['Case system', 'InTouch or LEAP remains the record.'],
  ['Deletion', 'On closure we delete cases, documents, extracted facts, search index and audit log.'],
  ['Immediate cut-off', 'Remove CONVEYi in Microsoft Entra (Enterprise applications) and revoke any case system key.'],
];

const jumpLinks: Array<[string, string]> = [
  ['#how', 'Overview'],
  ['#where', 'Data'],
  ['#encryption', 'Encryption'],
  ['#permissions', 'Permissions'],
  ['#subprocessors', 'Sub-processors'],
  ['#tenancy', 'Separation'],
  ['#standards', 'Standards'],
  ['#exit', 'Exit'],
  ['#paperwork', 'Documents'],
];

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-24 border-t border-line py-12 first:border-t-0">
      <h2 className="font-serif text-3xl font-semibold tracking-tight md:text-4xl">{title}</h2>
      <div className="mt-5 space-y-4 text-lg leading-relaxed text-ink-soft">{children}</div>
    </section>
  );
}

/** Microsoft's four squares, for the verified publisher badge. */
function MicrosoftMark() {
  return (
    <svg viewBox="0 0 21 21" width="22" height="22" aria-hidden="true" className="shrink-0">
      <rect x="0" y="0" width="10" height="10" fill="#F25022" />
      <rect x="11" y="0" width="10" height="10" fill="#7FBA00" />
      <rect x="0" y="11" width="10" height="10" fill="#00A4EF" />
      <rect x="11" y="11" width="10" height="10" fill="#FFB900" />
    </svg>
  );
}

function Badges() {
  const box = 'flex min-w-0 items-center gap-3 rounded-xl border border-line bg-white/70 px-4 py-3';
  return (
    <div className="mt-8 grid gap-3 sm:grid-cols-2">
      <a href={APPSOURCE_URL} target="_blank" rel="noopener noreferrer" className={`${box} transition hover:border-violet/50`}>
        <MicrosoftMark />
        <span className="min-w-0">
          <span className="flex items-center gap-1.5 text-sm font-semibold text-ink">
            Microsoft Verified Publisher <CheckCircle size={16} className="text-violet" aria-hidden="true" />
          </span>
          <span className="block text-sm text-ink-soft underline decoration-violet/40 underline-offset-4">Outlook add-in on AppSource</span>
        </span>
      </a>
      <div className={box}>
        <Shield size={22} className={`shrink-0 ${certified ? 'text-violet' : 'text-ink-soft'}`} aria-hidden="true" />
        <span className="min-w-0">
          <span className="block text-sm font-semibold text-ink">Cyber Essentials</span>
          <span className="block text-sm text-ink-soft">{certified ? `Certified, ${CYBER_ESSENTIALS}` : 'Certification in progress'}</span>
        </span>
      </div>
    </div>
  );
}

/** Label and value pairs: side by side on a wide screen, the label above its value on a phone. */
function Facts({ rows }: { rows: string[][] }) {
  return (
    <dl className="mt-2 text-base">
      {rows.map(([k, v]) => (
        <div key={k} className="grid gap-x-6 gap-y-1 border-b border-line py-3 sm:grid-cols-[13rem_1fr]">
          <dt className="break-words font-semibold text-ink">{k}</dt>
          <dd className="text-ink-soft">{v}</dd>
        </div>
      ))}
    </dl>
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
            Security and data protection
          </h1>
          <p className="mt-5 text-lg text-ink-soft">For IT and compliance reviewers. Updated December 2026.</p>
          <Badges />
          <nav className="mt-7 flex flex-wrap gap-x-5 gap-y-2 text-sm font-medium text-ink-soft">
            {jumpLinks.map(([href, label]) => (
              <a key={href} href={href} className="underline decoration-violet/40 underline-offset-4 hover:text-ink">
                {label}
              </a>
            ))}
          </nav>
        </div>
      </section>

      <div className="px-6 pb-12">
      <div className="mx-auto max-w-3xl">
        <Section id="how" title="Overview">
          <Facts rows={how} />
        </Section>

        <Section id="where" title="Data we store">
          <p>Database and private file storage in {DB_REGION}. Mailboxes stay in your Microsoft 365.</p>
          <Facts rows={stored} />
        </Section>

        <Section id="encryption" title="Encryption and access">
          <Facts rows={encryption} />
        </Section>

        <Section id="permissions" title="Microsoft permissions">
          <p>Delegated only: CONVEYi can do what the signed-in person can do, in their own mailbox and OneDrive. Microsoft verified publisher.</p>
          <Facts rows={permissions} />
          <p className="pt-2">Not requested:</p>
          <Facts rows={notRequested} />
        </Section>

        <Section id="subprocessors" title="Sub-processors">
          <p>AI providers process content in the USA. Data sent through the Anthropic API is not used for training.</p>
          <Table head={['Provider', 'Purpose', 'Data', 'Region']} rows={subProcessors} />
          <p className="pt-2">Only when the firm turns the feature on:</p>
          <Table head={['Provider', 'Purpose', 'Data', 'Region']} rows={whenTurnedOn} />
          <p className="text-base">
            InTouch and LEAP are the firm’s own providers, reached with the firm’s key. A firm can use its own Anthropic key.
          </p>
        </Section>

        <Section id="tenancy" title="Separation">
          <Facts rows={separation} />
        </Section>

        <Section id="standards" title="Security standards">
          <Facts rows={standards} />
          <p className="text-base">Both are self-assessments. Neither is a certification.</p>
        </Section>

        <Section id="exit" title="Exit">
          <Facts rows={leaving} />
        </Section>

        <Section id="paperwork" title="Documents">
          <Facts
            rows={[
              ['Data processing agreement', 'Yours or ours.'],
              ['Security questionnaires', 'Completed on request.'],
              ['Microsoft', 'Verified publisher in Microsoft Entra. Outlook add-in listed on Microsoft AppSource.'],
              // Hidden until filled in: a page for compliance reviewers must never show a placeholder.
              ['Cyber Essentials', certified ? `Certificate ${CYBER_ESSENTIALS}.` : 'Certification in progress.'],
              ...(!ICO_REG.startsWith('[') ? [['ICO registration', `${ICO_REG}.`]] : []),
              ['Breach notification', 'Without undue delay, with what happened and the response.'],
              ['Company', `${LEGAL_ENTITY}, registered in England and Wales, no. ${COMPANY_NO}.`],
            ]}
          />
          <p className="text-base">
            Privacy policy: <a href="/conveyi/privacy" className="underline decoration-violet/40 underline-offset-4 hover:text-ink">UK GDPR notice</a>.
          </p>
        </Section>

        <Section id="contact" title="Contact">
          <div>
            <Cta label="Get In Touch" href={ctaHref(ROUTES.signup, PAGE_SOURCE, 'security_contact')} dataCta="security_contact" size="lg" />
          </div>
        </Section>
      </div>
      </div>

      <SiteFooter />
    </main>
  );
}

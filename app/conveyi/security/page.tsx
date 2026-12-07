import type { Metadata } from 'next';
import { Shield, CheckCircle, Lock } from '@/app/shared/icons';
import { ctaHref, ROUTES, Cta, NavHeader, SiteFooter } from '../../_components/shared';
import { LEGAL_ENTITY, COMPANY_NO, REGISTERED_OFFICE, CONTACT_EMAIL, ICO_REG, ICO_REGISTER_URL, ICO_ON_REGISTER } from '@/lib/company';

export const metadata: Metadata = {
  title: 'Security & data protection: CONVEYi',
  description: 'CONVEYi security and data protection for IT and compliance reviewers: data stored, encryption, Microsoft permissions, sub-processors and standards.',
};

const PAGE_SOURCE = 'security';

// NOTE TO OPERATOR: values in [square brackets] are facts only you can supply. Each is hidden from the page until it
// is filled in, so a reviewer never sees a placeholder. Same convention as /conveyi/privacy.
const CYBER_ESSENTIALS = '[Cyber Essentials Plus certificate number]';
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
  ['User.Read', 'Signs the person in and reads their name and email address.'],
  ['Mail.ReadWrite', 'Reads case email in the person’s own mailbox, files it to the right case, and prepares draft replies for them to check.'],
  ['Mail.Send', 'Sends a message once a person has approved it, or one your admin has chosen to let go automatically. Automatic sending is off unless your admin turns it on.'],
  ['MailboxSettings.ReadWrite', 'Colours case email in Outlook with categories, so it is easy to spot.'],
  ['Files.ReadWrite', 'Keeps the case folders in the person’s own OneDrive.'],
  ['Team.ReadBasic.All, ChannelMessage.Send', 'Optional. Posts case updates to a Microsoft Teams channel your firm chooses. Not used unless turned on.'],
  ['offline_access', 'Lets CONVEYi keep filing and chasing while the person is not signed in.'],
];

const notRequested: Array<[string, string]> = [
  ['Files.ReadWrite.All', 'CONVEYi cannot see other people’s files.'],
  ['Sites.ReadWrite.All', 'CONVEYi does not touch SharePoint.'],
  ['Mail.Read.Shared', 'CONVEYi cannot read other people’s mailboxes.'],
  ['Directory and admin permissions', 'CONVEYi cannot change your Microsoft 365 users or settings.'],
  ['Application permissions', 'Nothing runs with access to your whole organisation. CONVEYi only ever acts as one signed-in person.'],
];

const how: Array<[string, string]> = [
  ['Signing in', 'Each person signs in with their usual Microsoft 365 work account, so your firm’s own sign-in rules apply, including two-step verification. A person can also sign in with a one-time link sent to their work email.'],
  ['Email', 'CONVEYi reads the case email in each person’s own mailbox and files it to the right case. Your mailboxes stay in your Microsoft 365. We keep a copy only of the email filed to a case.'],
  ['Case management systems', 'If your firm uses InTouch or LEAP, CONVEYi connects to it with an access key that your firm creates and can cancel at any time. Your case management system remains the official record of your cases.'],
  ['Clients', 'Clients follow their case on a private web page. It opens from a link we send them, and they also need a code emailed to them, so a forwarded link alone is not enough. If your firm connects its own WhatsApp Business number, clients can message you there too.'],
  ['Messages going out', 'Nothing is sent to a client or the other side without a person at your firm approving it first. Your admin can choose to let particular routine messages, such as a chase, go automatically, and can switch that off again at any time.'],
];

const stored: Array<[string, string]> = [
  ['Case details', 'The reference, property address, parties, stage of the transaction, key dates and figures.'],
  ['Documents', 'Copies of the documents filed to each case: email attachments, documents from your case management system and files clients upload. We keep a copy so the document can be read and opened from the case.'],
  ['What was read', 'The facts CONVEYi read from each document, with the page each one came from, so a person can check it.'],
  ['Email', 'The emails filed to a case, and the messages sent from it.'],
  ['Audit trail', 'A record of every action taken on a case, who took it and when.'],
  ['Sign-in tokens', 'The digital keys that let CONVEYi act for each person in Microsoft 365. They are stored encrypted (see below).'],
];

const encryption: Array<[string, string]> = [
  ['In transit', 'Everything sent between your computer and CONVEYi, and between CONVEYi and the services it uses, is encrypted (HTTPS using TLS). Browsers are told never to connect without it.'],
  ['Quantum-safe connections', 'Connections from a browser use TLS 1.3 with post-quantum key exchange (ML-KEM, the standard published by the US National Institute of Standards and Technology), in browsers that support it, including current Chrome and Edge. Data intercepted today cannot be decrypted later by a future quantum computer.'],
  ['Stored data', 'The database and file storage are encrypted on disk by our hosting provider, using AES-256.'],
  ['Passwords and keys', 'We hold no passwords. The Microsoft sign-in tokens and the access keys for connected systems (InTouch, LEAP, InfoTrack, WhatsApp) are encrypted a second time by us, with AES-256-GCM, before they are stored. AES-256 is considered safe against quantum computers.'],
  ['Files', 'Kept in private storage that can only be reached through CONVEYi. A document sent to a client goes as a link that needs the code emailed to them.'],
  ['Signing out', 'A session lasts at most seven days. Signing out ends it on our side as well, so a copied session cannot be reused.'],
  ['People leaving', 'Removing a person in CONVEYi ends their access straight away and deletes their sign-in tokens.'],
];

const separation: Array<[string, string]> = [
  ['Between firms', 'Every record is labelled with the firm it belongs to, and every request is limited to the signed-in person’s firm. One firm cannot see another firm’s cases, documents or audit trail.'],
  ['Acting for both sides', 'When your firm acts for both buyer and seller, CONVEYi will not let the same person be assigned to both cases.'],
  ['AI', 'Each request to an AI provider is built from one case at a time, from one firm. One firm’s data never forms part of an answer for another.'],
];

const standards: Array<[string, string]> = [
  ['OWASP ASVS Level 1', 'OWASP is the leading open standard for web application security. Level 1 is the baseline for any service holding personal data. We last checked CONVEYi against it in December 2026. Every finding is either fixed or recorded with a plan. We will send you the review on request.'],
  ['NCSC Cloud Security Principles', 'The UK National Cyber Security Centre’s fourteen principles for judging a cloud service. We have a written statement against each one, which we will send on request.'],
  ['Cyber Essentials Plus', certified ? `Certified, certificate ${CYBER_ESSENTIALS}. Cyber Essentials Plus is the government-backed scheme in which an independent assessor tests our systems.` : 'In progress. Cyber Essentials Plus is the government-backed scheme in which an independent assessor tests our systems, going beyond the self-assessed Cyber Essentials.'],
  ['Penetration test', 'An outside firm will test CONVEYi by trying to break in, alongside the Cyber Essentials Plus assessment.'],
];

const leaving: Array<[string, string]> = [
  ['Your email and folders', 'These were always in your own Microsoft 365 and OneDrive, and stay there.'],
  ['Your case system', 'If you use InTouch or LEAP, your cases were there all along.'],
  ['Deleting your data', 'When you close your account we delete your firm’s cases, documents, extracted facts, search index and audit trail from our database and storage.'],
  ['Cutting access at once', 'Your IT administrator removes CONVEYi in Microsoft Entra (under Enterprise applications) and cancels any case management system key. Access stops immediately.'],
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
    <div className="mt-8 grid gap-3 sm:grid-cols-3">
      <a href={APPSOURCE_URL} target="_blank" rel="noopener noreferrer" className={`${box} transition hover:border-violet/50`}>
        <MicrosoftMark />
        <span className="min-w-0">
          <span className="block text-sm font-semibold text-ink">
            Microsoft Verified Publisher <CheckCircle size={14} className="inline-block align-[-2px] text-violet" aria-hidden="true" />
          </span>
          <span className="block text-sm text-ink-soft underline decoration-violet/40 underline-offset-4">Outlook add-in on AppSource</span>
        </span>
      </a>
      <div className={box}>
        <Shield size={22} className={`shrink-0 ${certified ? 'text-violet' : 'text-ink-soft'}`} aria-hidden="true" />
        <span className="min-w-0">
          <span className="block text-sm font-semibold text-ink">Cyber Essentials Plus</span>
          <span className="block text-sm text-ink-soft">{certified ? `Certified, ${CYBER_ESSENTIALS}` : 'Certification in progress'}</span>
        </span>
      </div>
      {ICO_ON_REGISTER ? (
        <a href={ICO_REGISTER_URL} target="_blank" rel="noopener noreferrer" className={`${box} transition hover:border-violet/50`}>
          <Lock size={22} className="shrink-0 text-violet" aria-hidden="true" />
          <span className="min-w-0">
            <span className="block text-sm font-semibold text-ink">ICO Registered</span>
            <span className="block text-sm text-ink-soft underline decoration-violet/40 underline-offset-4">{ICO_REG} on the register</span>
          </span>
        </a>
      ) : (
        <div className={box}>
          <Lock size={22} className="shrink-0 text-violet" aria-hidden="true" />
          <span className="min-w-0">
            <span className="block text-sm font-semibold text-ink">ICO Registered</span>
            <span className="block text-sm text-ink-soft">Information Commissioner’s Office</span>
          </span>
        </div>
      )}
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
          <p className="mt-5 text-lg text-ink-soft">How CONVEYi protects your firm’s and your clients’ data, written for partners, compliance officers and IT. Updated December 2026.</p>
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
          <p>Everything below is held in our database and private file storage in {DB_REGION}. Your mailboxes are not copied: they stay in your own Microsoft 365.</p>
          <Facts rows={stored} />
        </Section>

        <Section id="encryption" title="Encryption and access">
          <Facts rows={encryption} />
        </Section>

        <Section id="permissions" title="Microsoft permissions">
          <p>When someone at your firm first signs in, Microsoft asks them, or your IT administrator, to approve what CONVEYi may do. Every permission is “delegated”: CONVEYi can only do what that person could already do themselves, in their own mailbox and OneDrive. Microsoft has verified us as the publisher, so the approval screen shows our company name.</p>
          <Facts rows={permissions} />
          <p className="pt-2">What we do not ask for:</p>
          <Facts rows={notRequested} />
        </Section>

        <Section id="subprocessors" title="Sub-processors">
          <p>The outside companies that may handle your data on our behalf, what for and where. The AI providers process content in the United States under their data processing terms. Anthropic does not use data sent through its API to train its models, and your documents are never used to train anything.</p>
          <Table head={['Provider', 'Purpose', 'Data', 'Region']} rows={subProcessors} />
          <p className="pt-2">Used only if your firm turns the feature on:</p>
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
          <p className="text-base">The OWASP and NCSC reviews are our own assessments. Cyber Essentials Plus is the independent check.</p>
        </Section>

        <Section id="exit" title="Exit">
          <Facts rows={leaving} />
        </Section>

        <Section id="paperwork" title="Documents">
          <Facts
            rows={[
              ['Data processing agreement', 'We will sign yours, or provide ours.'],
              ['Security questionnaires', 'Send yours and we will complete it.'],
              ['Microsoft', 'Verified publisher in Microsoft Entra. The Outlook add-in is listed on Microsoft AppSource.'],
              ['Cyber Essentials Plus', certified ? `Certificate ${CYBER_ESSENTIALS}.` : 'Certification in progress.'],
              ['ICO registration', ICO_ON_REGISTER ? `${ICO_REG}, on the Information Commissioner’s data protection register.` : 'Registered with the Information Commissioner’s Office as a data controller.'],
              ['If something goes wrong', 'If there is a data breach affecting your firm, we tell you without undue delay, with what happened and what we are doing about it, so you can meet your own reporting duties.'],
              ['Company', `${LEGAL_ENTITY}, registered in England and Wales, company no. ${COMPANY_NO}. Registered office: ${REGISTERED_OFFICE}.`],
            ]}
          />
          <p className="text-base">
            Privacy policy: <a href="/conveyi/privacy" className="underline decoration-violet/40 underline-offset-4 hover:text-ink">UK GDPR notice</a>.
          </p>
        </Section>

        <Section id="contact" title="Contact">
          <p>
            Security and data protection questions: <a href={`mailto:${CONTACT_EMAIL}`} className="underline decoration-violet/40 underline-offset-4 hover:text-ink">{CONTACT_EMAIL}</a>.
          </p>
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

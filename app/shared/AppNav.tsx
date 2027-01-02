'use client';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import Tour, { type TourStep } from '@/app/shared/assist/Tour';
import { DevEmailSidebar } from '@/app/shared/DevEmailSidebar';
import { HelpChat } from '@/app/shared/HelpChat';
import { Suspense, useEffect, useState } from 'react';
import { paths, APP_BASE } from '@/lib/paths';
import type { ComponentType } from 'react';
import { Mail, ClipboardList, Home, MailPlus, FileText, Users, Building, Scale, Wrench, CreditCard, LifeBuoy, BarChart, History } from '@/app/shared/icons';

/**
 * The CONVEYi app shell: a top bar and a full-height sidebar, one piece, on every page.
 *
 * The session comes in as props from the server layout — nothing is fetched to draw the
 * nav, so it is there on the first paint. Every item is a client-side Link, so moving
 * between pages swaps the content and leaves the shell exactly where it was. The admin
 * centre's tabs are ordinary links to ?tab=…; it reads the URL and switches in place.
 */
export type AdminTab = 'mywork' | 'billing' | 'workload' | 'templates' | 'docpacks' | 'team' | 'firm' | 'rules' | 'policy' | 'actions' | 'audit' | 'help';

export interface Me { role: string; displayName: string | null; email: string; isDeveloper?: boolean; demo?: boolean; actor?: { displayName: string | null; email: string } | null }

interface NavItem {
  key: string;
  label: string;
  icon: ComponentType<{ size?: number }>;
  href: string;
  adminTab?: AdminTab;
  /** Admin tabs reached from this item's page rather than the sidebar; the item lights up on them. */
  adminTabs?: AdminTab[];
  adminOnly?: boolean;
  match?: (path: string) => boolean;
  /** Which count sits on the item as a badge. */
  count?: 'tasks' | 'email' | 'sending';
}

const GROUPS: ReadonlyArray<{ label: string; items: NavItem[] }> = [
  {
    label: 'Work',
    items: [
      { key: 'mywork', label: 'Tasks', icon: ClipboardList, href: paths.tasks, adminTab: 'mywork', match: (p) => p.startsWith(`${paths.product}/decisions/`), count: 'tasks' },
      { key: 'email', label: 'Email', icon: Mail, href: paths.email, match: (p) => p.startsWith(paths.email), count: 'email' },
      { key: 'activity', label: 'Activity', icon: History, href: paths.activity, match: (p) => p.startsWith(paths.activity), count: 'sending' },
    ],
  },
  {
    label: 'Cases',
    items: [
      { key: 'matters', label: 'Case View', icon: Home, href: paths.matters, match: (p) => p.startsWith(paths.matters) || /\/engine\/[0-9a-f-]{36}/i.test(p) },
      { key: 'analytics', label: 'Analytics', icon: BarChart, href: paths.analytics, match: (p) => p.startsWith(paths.analytics) },
    ],
  },
  {
    label: 'Content',
    items: [
      { key: 'templates', label: 'Email Templates', icon: MailPlus, href: `${paths.admin}?tab=templates`, adminTab: 'templates', adminOnly: true },
      { key: 'docpacks', label: 'Doc Packs', icon: FileText, href: `${paths.admin}?tab=docpacks`, adminTab: 'docpacks', adminOnly: true },
    ],
  },
  {
    label: 'Firm',
    items: [
      { key: 'team', label: 'Team', icon: Users, href: `${paths.admin}?tab=team`, adminTab: 'team', adminOnly: true },
      { key: 'firm', label: 'Firm', icon: Building, href: `${paths.admin}?tab=firm`, adminTab: 'firm' },
      { key: 'rules', label: 'Rules', icon: Scale, href: `${paths.admin}?tab=rules`, adminTab: 'rules' },
      { key: 'tools', label: 'Tools', icon: Wrench, href: paths.integrations, adminOnly: true, match: (p) => p.startsWith(paths.integrations) || p.startsWith(`${APP_BASE}/engine`), adminTabs: ['actions', 'audit', 'policy'] },
    ],
  },
  {
    label: 'Account',
    items: [
      { key: 'billing', label: 'Billing', icon: CreditCard, href: `${paths.admin}?tab=billing`, adminTab: 'billing', adminOnly: true },
      { key: 'help', label: 'Help & Support', icon: LifeBuoy, href: `${paths.admin}?tab=help`, adminTab: 'help' },
    ],
  },
];

/** The admin tabs reachable from the nav — the admin page validates ?tab against this (plus its own hidden ones). */
export const ADMIN_TABS_IN_NAV: AdminTab[] = GROUPS.flatMap((g) => g.items).flatMap((i) => [i.adminTab, ...(i.adminTabs ?? [])]).filter((t): t is AdminTab => !!t);

const TOP = 56;
const SIDE = 228;

export const SHELL_CSS = `
@keyframes adm-spin{to{transform:rotate(360deg)}}
.adm-nav{transition:background .12s ease,color .12s ease}
.adm-nav:hover{background:#eef1f6}
.sh-top{height:${TOP}px;background:#fff;border-bottom:1px solid #e8eaf0;position:sticky;top:0;z-index:30;display:flex;align-items:center;gap:12px;padding:0 18px;box-sizing:border-box}
.sh-body{display:flex;align-items:stretch;min-height:calc(100vh - ${TOP}px)}
.sh-side{width:${SIDE}px;flex:0 0 ${SIDE}px;background:#fff;border-right:1px solid #e8eaf0;position:sticky;top:${TOP}px;height:calc(100vh - ${TOP}px);overflow-y:auto;padding:14px 12px 24px;box-sizing:border-box}
.sh-main{flex:1;min-width:0;padding:18px 24px 14px;box-sizing:border-box}
.sh-group{padding:10px 0;border-top:1px solid #eef1f5}
.sh-side > .sh-group:first-child{border-top:0;padding-top:0}
.sh-item{display:flex;align-items:center;gap:10px;width:100%;padding:7px 10px;border-radius:8px;color:#334155;font-weight:500;font-size:13.5px;text-decoration:none;margin-bottom:2px;box-sizing:border-box;line-height:1.25}
.sh-item.on{background:#ede9fe;box-shadow:inset 3px 0 0 #5A27E0;color:#5A27E0;font-weight:700}
.sh-ico{width:20px;display:flex;align-items:center;justify-content:center;color:#64748b;flex-shrink:0}
.sh-item.on .sh-ico{color:#5A27E0}
.sh-badge{margin-left:auto;min-width:20px;height:20px;padding:0 6px;border-radius:999px;background:#5A27E0;color:#fff;font-size:11px;font-weight:800;display:inline-flex;align-items:center;justify-content:center;font-variant-numeric:tabular-nums}
.sh-badge.soft{background:#e2e8f0;color:#334155}
.sh-item.on .sh-badge.soft{background:#ddd6fe;color:#4c1d95}
.sh-viewas{display:flex;align-items:center;gap:10px;margin-left:16px;background:#fef3c7;color:#78350f;border:1px solid #fde68a;border-radius:999px;padding:4px 6px 4px 12px;font-size:12.5px;font-weight:700}
.sh-viewas button{border:1px solid #f59e0b;background:#fff;color:#78350f;border-radius:999px;padding:3px 10px;font-size:12px;font-weight:700;cursor:pointer;font-family:inherit}
.sh-tour{margin-left:auto;background:none;border:0;color:#5A27E0;font:inherit;font-size:13px;font-weight:700;cursor:pointer;padding:6px 10px;border-radius:8px}
.sh-tour:hover,.sh-tour.on{background:#ede9fe}
.sh-tour+.sh-me,.sh-reseed+.sh-me{margin-left:12px}
.sh-reseed{margin-left:6px;display:inline-flex;align-items:center;gap:6px;background:#fff;border:1px solid #e2e8f0;color:#334155;font:inherit;font-size:13px;font-weight:700;cursor:pointer;padding:5px 10px;border-radius:8px}
.sh-reseed:hover{border-color:#c4b5fd;color:#5A27E0}
.sh-reseed.ask{background:#fef2f2;border-color:#fecaca;color:#b91c1c}
.sh-reseed:disabled{cursor:progress;opacity:.75}
.sh-spin{width:14px;height:14px;border:2px solid #c4b5fd;border-top-color:#5A27E0;border-radius:50%;animation:sh-spin .8s linear infinite}
@keyframes sh-spin{to{transform:rotate(360deg)}}
.sh-me{margin-left:auto;display:flex;align-items:center;gap:10px;font-size:13px;color:#475569}
.sh-av{width:30px;height:30px;border-radius:999px;background:#ede9fe;color:#5A27E0;font-size:12px;font-weight:800;display:flex;align-items:center;justify-content:center}
.sh-dev{font-size:10.5px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:#92400e;background:#fef3c7;border-radius:999px;padding:2px 8px}
.sh-out{background:none;border:none;color:#94a3b8;font-size:12.5px;font-weight:600;cursor:pointer;padding:4px 6px;font-family:inherit}
.sh-out:hover{color:#0f172a}
@media (max-width:820px){.sh-side{display:none}.sh-main{padding:16px}}
@media (max-width:820px){.sh-phone{display:none}.sh-me>span:first-child{display:none}.sh-top{gap:8px;padding:0 12px}}
`;

/** What needs the person: decisions on Tasks, email to file. Read once the shell is up; never holds the nav. */
function useCounts(): { tasks: number; email: number; sending: number } {
  const [c, setC] = useState({ tasks: 0, email: 0, sending: 0 });
  useEffect(() => {
    let live = true;
    const read = () => fetch('/api/v1/nav/counts', { credentials: 'include' }).then((r) => (r.ok ? r.json() : null)).then((j) => { if (live && j) setC({ tasks: j.tasks ?? 0, email: j.email ?? 0, sending: j.sending ?? 0 }); }).catch(() => {});
    read();
    const t = setInterval(read, 60_000);
    // Anything that changes the numbers (a decision taken, an email filed) asks for a re-read; so does coming back to the tab.
    const onSignal = () => read();
    const onVisible = () => { if (document.visibilityState === 'visible') read(); };
    window.addEventListener('conveyi:counts', onSignal);
    document.addEventListener('visibilitychange', onVisible);
    return () => { live = false; clearInterval(t); window.removeEventListener('conveyi:counts', onSignal); document.removeEventListener('visibilitychange', onVisible); };
  }, []);
  return c;
}

function Items({ isAdmin, assistant }: { isAdmin: boolean; assistant: boolean }) {
  const path = usePathname() ?? '';
  const counts = useCounts();
  const tab = useSearchParams()?.get('tab') ?? null;
  const onAdmin = path.startsWith(paths.admin);
  // The last page that was not a case: a case's Back button returns there.
  useEffect(() => {
    if (!path || /\/matters\/[0-9a-f-]{36}/i.test(path)) return;
    try { sessionStorage.setItem('conveyi:back', path + (window.location.search || '')); } catch { /* no storage: Back goes to the board */ }
  }, [path, tab]);
  const active = (i: NavItem) => (onAdmin ? (!!i.adminTab && i.adminTab === (tab ?? 'mywork')) || !!i.adminTabs?.includes((tab ?? 'mywork') as AdminTab) : !!i.match && i.match(path));
  // A decision page is a task being done; the nav says so.
  return (
    <>
      {GROUPS.map((g) => {
        const items = g.items.filter((i) => (isAdmin || !i.adminOnly) && (!assistant || ASSISTANT_KEYS.has(i.key)));
        if (!items.length) return null;
        return (
          <div key={g.label} className="sh-group">
            {items.map((i) => (
              <Link key={i.key} href={i.href} className={`sh-item adm-nav${active(i) ? ' on' : ''}`} aria-current={active(i) ? 'page' : undefined} data-tour={`nav-${i.key}`}>
                <span className="sh-ico"><i.icon size={16} /></span>
                <span>{i.label}</span>
                {i.count && counts[i.count] > 0 && <span className={`sh-badge${i.count === 'tasks' ? '' : ' soft'}`} aria-label={`${counts[i.count]} ${i.count === 'email' ? 'to file' : i.count === 'sending' ? 'sending' : 'need you'}`}>{counts[i.count] > 99 ? '99+' : counts[i.count]}</span>}
              </Link>
            ))}
          </div>
        );
      })}
    </>
  );
}

export function Brand() {
  return (
    <Link href={paths.cases} style={{ display: 'flex', alignItems: 'center', gap: 10, textDecoration: 'none', color: '#0f172a' }} aria-label="CONVEYi caseload">
      <svg viewBox="0 0 32 32" width="26" height="26" aria-hidden="true">
        <rect width="32" height="32" rx="7" fill="#5A27E0" />
        <path d="M5 16 C9 10 13 10 16 16 C19 22 23 22 27 16" fill="none" stroke="#fff" strokeWidth="3.4" strokeLinecap="round" />
      </svg>
      <strong style={{ fontSize: 17 }}>CONVE<span style={{ color: '#5A27E0' }}>Yi</span></strong>
    </Link>
  );
}

/** What each part of the app is for, in a line, opened as it is shown. A step whose item this person does not have is skipped. */
const TOUR: Array<{ key: string; title: string; body: string; href: string }> = [
  { key: 'mywork', title: 'Tasks', body: 'Everything that needs you, in one list. Approve, reply or upload right on the row.', href: paths.tasks },
  { key: 'email', title: 'Email', body: 'Mail CONVEYi has matched to a case, ready to file in one click.', href: paths.email },
  { key: 'activity', title: 'Activity', body: 'What has been done on every case, by whom, with Undo while it can still be taken back.', href: paths.activity },
  { key: 'matters', title: 'Case View', body: 'Every case: where it is, what it is waiting on, and its files.', href: paths.matters },
  { key: 'analytics', title: 'Analytics', body: 'How the firm is pacing, where cases wait, fees, and each person against their target.', href: paths.analytics },
  { key: 'firm', title: 'Firm', body: 'Your details, fees, targets, and how CONVEYi runs alongside your other systems.', href: `${paths.admin}?tab=firm` },
  { key: 'rules', title: 'Rules', body: 'What CONVEYi does by itself, and what it asks you first.', href: `${paths.admin}?tab=rules` },
  { key: 'tools', title: 'Tools', body: 'Connect InfoTrack, LEAP and InTouch, and see the audit log.', href: paths.integrations },
  { key: 'help', title: 'Help & Support', body: 'Questions, and how to reach us.', href: `${paths.admin}?tab=help` },
];

/** The header's Show Me Around: a coach-mark tour of the sidebar that opens each page as it goes, and returns where it started. */
function ShowMeAround() {
  const router = useRouter();
  const [on, setOn] = useState(false);
  const [from, setFrom] = useState<string | null>(null);
  const nav: TourStep[] = TOUR.map((t) => ({ target: `[data-tour="nav-${t.key}"]`, title: t.title, body: t.body, before: () => router.push(t.href) }));
  // After Tasks: one task, opened and worked in place, then its case and what can be done to a case from its header.
  const click = (sel: string) => () => { (document.querySelector(sel) as HTMLElement | null)?.click(); };
  const caseOfFirstTask = () => { const a = document.querySelector('[data-tour="task-case"]') as HTMLAnchorElement | null; if (a) router.push(new URL(a.href).pathname); };
  const inside: TourStep[] = [
    { target: '[data-tour="task-row"]', wait: true, title: 'A Task', body: 'One line for each thing to do, grouped by case, with when it is due.' },
    { target: '[data-tour="task-open"]', wait: true, title: 'Do It Here', body: 'Open a task to do it in place: approve, fill in the form or upload, without leaving the list.' },
    { target: '[data-tour="task-panel"]', wait: true, title: 'The Task, Opened', body: 'The form, the documents it rests on and the case details, all in one place.', before: () => { if (!document.querySelector('[data-tour="task-panel"]')) click('[data-tour="task-open"]')(); } },
    { target: '[data-tour="task-case"]', wait: true, title: 'Its Case', body: 'The address opens the whole case.' },
    { target: '[data-tour="case-raise-issue"]', wait: true, title: 'Raise Issue', body: 'Something happened or something is wrong: pick it from the sections. The case works out what follows and puts it on the Tasks list.', before: caseOfFirstTask },
    { target: '[data-tour="case-take-over"]', wait: true, title: 'Take Over', body: 'Stop CONVEYi acting on this case by itself: you mark each step done by hand.' },
    { target: '[data-tour="case-tasks"]', wait: true, title: 'Everything On The Case', body: 'Its tasks, issues and steps, in the order the case runs.', before: click('[data-tour="case-tasks"]') },
  ];
  const steps: TourStep[] = nav.flatMap((s, n) => (TOUR[n].key === 'mywork' ? [s, ...inside] : [s]));
  return (
    <>
      <button className={`sh-tour${on ? ' on' : ''}`} onClick={() => { setFrom(window.location.pathname + window.location.search); setOn(true); }}>Show Me Around</button>
      {on && <Tour steps={steps} onClose={() => { setOn(false); if (from) router.push(from); }} />}
    </>
  );
}

/** Demo only: every case back to its known state (lib/server/demo-reset.ts). Asks once, then waits and reloads. */
function Reseed() {
  const [state, setState] = useState<'idle' | 'ask' | 'busy'>('idle');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (state !== 'ask') return;
    const t = setTimeout(() => setState('idle'), 4000);
    return () => clearTimeout(t);
  }, [state]);
  const run = async () => {
    setState('busy'); setError(null);
    try {
      const r = await fetch('/api/v1/dev/reseed', { method: 'POST', credentials: 'include' });
      if (!r.ok) throw new Error(((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? `Reseed failed (${r.status})`);
      try { sessionStorage.clear(); } catch { /* storage off */ }
      window.location.reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e)); setState('idle');
    }
  };
  return (
    <button className={`sh-reseed${state === 'ask' ? ' ask' : ''}`} disabled={state === 'busy'} title={error ?? undefined}
      onClick={() => (state === 'idle' ? setState('ask') : state === 'ask' ? void run() : undefined)}>
      {state === 'busy' ? <><span className="sh-spin" />Reseeding</> : state === 'ask' ? 'Reset Every Case?' : error ? 'Reseed Failed: Retry' : 'Reseed'}
    </button>
  );
}

/** An assistant's app is filing email and the cases they have been granted. */
const ASSISTANT_KEYS = new Set(['mywork', 'email', 'activity', 'matters', 'firm', 'help']);

/** "Peter Anwyll" → PA; "peter@firm.co.uk" → PE. */
export const initials = (name: string): string => {
  const words = name.split('@')[0].split(/[\s._-]+/).filter(Boolean);
  return (words.length >= 2 ? words[0][0] + words[words.length - 1][0] : name.slice(0, 2)).toUpperCase();
};

export function AppShell({ me, children }: { me: Me | null; children: React.ReactNode }) {
  const isAdmin = me?.role === 'ADMIN';
  const assistant = me?.role === 'ASSISTANT';
  return (
    <div style={{ background: '#f6f7fb', minHeight: '100vh', fontFamily: 'var(--font-manrope), ui-sans-serif, system-ui, sans-serif', color: '#0f172a' }}>
      <style>{SHELL_CSS}</style>
      <header className="sh-top">
        <Brand />
        {me?.actor && (
          <div className="sh-viewas" role="status">
            Viewing as {me.displayName || me.email}
            <button onClick={() => { void fetch('/api/v1/auth/view-as/stop', { method: 'POST', credentials: 'include' }).then(() => { window.location.href = `${paths.admin}?tab=team`; }); }}>Return to {me.actor.displayName || me.actor.email}</button>
          </div>
        )}
        {me && <ShowMeAround />}
        {me?.demo && <Reseed />}
        {me && (
          <div className="sh-me">
            <span>{me.displayName || me.email}</span>
            {/* Whoever is looking over the shoulder can see this is a setup account. */}
            {me.isDeveloper && <span className="sh-dev">Developer</span>}
            <span className="sh-av" title={me.email}>{initials(me.displayName || me.email)}</span>
            <button className="sh-out" onClick={() => { try { sessionStorage.removeItem('conveyi:me'); } catch { /* storage off */ } window.location.href = '/api/v1/auth/logout'; }}>Sign Out</button>
          </div>
        )}
      </header>
      <div className="sh-body">
        <nav className="sh-side" aria-label="Main">
          <Suspense fallback={null}>
            <Items isAdmin={isAdmin} assistant={assistant} />
          </Suspense>
        </nav>
        <main className="sh-main">{children}</main>
      </div>
      {/* Demo servers only: every email sent and filed on the case, as one conversation. */}
      {me?.demo && <DevEmailSidebar />}
      {/* The helper: how CONVEYi works, from its guides (lib/server/help). */}
      {me && <HelpChat />}
    </div>
  );
}

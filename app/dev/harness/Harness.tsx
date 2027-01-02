'use client';
import { useEffect, useState } from 'react';
import { DecisionPanel } from '@/app/shared/engine/DecisionPanel';
import DocPacks from '@/app/conveyi/(app)/admin/DocPacks';
import TaskList, { TaskTools, type TaskSort } from '@/app/conveyi/(app)/admin/TaskList';
import { useEngine } from '@/app/shared/engine/useEngine';
import { WorkPanel } from '@/app/shared/engine/WorkPanel';
import { CaseQuickActions } from '@/app/shared/engine/CaseQuickActions';
import { api } from '@/app/shared/engine/api';
import { ENGINE_CSS } from '@/app/shared/engine/ui';
import { StepReview } from '@/app/shared/engine/StepReview';
import { SendPreview } from '@/app/shared/engine/SendPreview';
import EmailTemplates from '@/app/conveyi/(app)/admin/EmailTemplates';
import { EmailThread } from '@/app/shared/engine/EmailThread';
import { TaskMapping } from '@/app/conveyi/(app)/integrations/TaskMapping';
import InTouchPage from '@/app/conveyi/(app)/integrations/intouch/page';
import SetupPage from '@/app/conveyi/(app)/setup/page';
import { PlacementForm } from '@/app/shared/engine/PlacementForm';
import WhatsAppPage from '@/app/conveyi/(app)/integrations/whatsapp/page';

const MATTER = '22222222-2222-4222-8222-222222222222';
/** lib/server/dev-harness.ts DEV_EMAIL_DOC: the email the #thread view opens. */
const EMAIL_DOC = '44444444-4444-4444-8444-444444444444';

/** Sends the app's /api/v1 calls to the in-memory case. */
function patchFetch() {
  const w = window as unknown as { __devPatched?: boolean };
  if (w.__devPatched) return;
  w.__devPatched = true;
  const real = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    return real(url.replace(/^(https?:\/\/[^/]+)?\/api\/v1\//, '/api/dev/harness/'), init);
  };
}

function CasePanel({ section }: { section: 'tasks' | 'flow' }) {
  const eng = useEngine(MATTER, api);
  if (!eng.view) return <div>{eng.err ?? 'Loading…'}</div>;
  // The case page's header icons (Raise Issue, Take Over Manually), as they sit beside the health chip.
  return <><div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 8 }}><CaseQuickActions api={api} matterId={MATTER} onChanged={() => void eng.load()} /></div><WorkPanel matterId={MATTER} api={api} view={eng.view} busy={eng.busy} err={eng.err} cmd={eng.cmd} onChanged={() => void eng.load()} notice={eng.notice} section={section} /></>;
}

export function Harness() {
  const [ready, setReady] = useState(false);
  const [view, setView] = useState<'tasks' | 'case' | 'flow'>(() => (typeof window !== 'undefined' ? (window.location.hash.slice(1) as 'tasks' | 'case' | 'flow') || 'tasks' : 'tasks'));
  useEffect(() => { patchFetch(); setReady(true); }, []);
  if (!ready) return null;
  return (
    <div className="eg" style={{ padding: 24, maxWidth: 1200, margin: '0 auto' }}>
      <style>{ENGINE_CSS}</style>
      <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
        <button className="ep-btn" onClick={() => { window.location.hash = 'tasks'; setView('tasks'); }}>Tasks</button>
        <button className="ep-btn" onClick={() => { window.location.hash = 'case'; setView('case'); }}>Case Tasks Tab</button>
        <button className="ep-btn" onClick={() => { window.location.hash = 'flow'; setView('flow'); }}>Flowchart</button>
        <button className="ep-btn" onClick={() => { window.location.hash = 'thread'; window.location.reload(); }}>Email Thread</button>
        <button className="ep-btn" onClick={() => void fetch('/api/dev/harness/reset', { method: 'POST' }).then(() => window.location.reload())}>Reset</button>
      </div>
      {typeof window !== 'undefined' && window.location.hash.startsWith('#step:')
        ? <StepReview api={api} matterId={MATTER} stepKey={window.location.hash.slice('#step:'.length)} onDone={() => {}} />
        : typeof window !== 'undefined' && window.location.hash.startsWith('#send:') ? <SendPreview api={api} matterId={MATTER} target={{ step: window.location.hash.slice('#send:'.length) }} onSend={async () => { await new Promise((r) => setTimeout(r, 800)); return true; }} onCancel={() => {}} buttons={{ send: 'ep-btn primary', cancel: 'ep-btn' }} />
        : typeof window !== 'undefined' && window.location.hash === '#thread' ? <ThreadPanes />
        : typeof window !== 'undefined' && (window.location.hash === '#email-task' || window.location.hash === '#task-page') ? <EmailTask />
        : typeof window !== 'undefined' && window.location.hash === '#templates' ? <EmailTemplates />
        : typeof window !== 'undefined' && window.location.hash === '#taskmap' ? <TaskMapping canManage label="InTouch" url="/integrations/intouch/tasks" />
        : typeof window !== 'undefined' && window.location.hash === '#intouch' ? <InTouchPage />
        : typeof window !== 'undefined' && window.location.hash === '#setup' ? <SetupPage />
        : typeof window !== 'undefined' && window.location.hash === '#whatsapp' ? <WhatsAppPage />
        : typeof window !== 'undefined' && window.location.hash === '#placement' ? <PlacementForm s={{ transactionType: 'freehold_purchase', hasLender: false, requiredSearches: ['LLC1', 'CON29'], idCheck: { status: 'reviewed' }, reportedSteps: { title: { source: 'InTouch', label: 'Title checked' } } }} busy={false} onSubmit={async () => null} />
        : typeof window !== 'undefined' && window.location.hash.startsWith('#docpacks') ? <DocPacks />
        : view === 'tasks' ? <HarnessTasks /> : <CasePanel section={view === 'flow' ? 'flow' : 'tasks'} />}
    </div>
  );
}

/** The Tasks tab as the app shows it: title, Sort and Search on the header line, then the list. */
function HarnessTasks() {
  const [sort, setSort] = useState<TaskSort>('urgency');
  const [q, setQ] = useState('');
  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 12, minHeight: 36 }}>
        <h1 style={{ fontSize: 20, fontWeight: 800, margin: 0, color: '#0f172a' }}>Tasks</h1>
        <TaskTools sort={sort} setSort={setSort} q={q} setQ={setQ} />
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, marginLeft: 'auto', fontSize: 12.5, fontWeight: 700, color: '#64748b' }}>Assigned To<select style={{ border: '1px solid #d0d5dd', borderRadius: 8, padding: '5px 10px', fontSize: 12.5, fontWeight: 700 }}><option>Anyone</option></select></label>
      </div>
      <TaskList who="" sort={sort} q={q} />
    </>
  );
}

/** The email conversation in the source pane's widths: a wide pane and a narrow one. */
function ThreadPanes() {
  return (
    <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'flex-start' }}>
      {[560, 420].map((w) => (
        <div key={w} style={{ width: w, maxWidth: '100%', height: 640, border: '1px solid #e6e8ee', borderRadius: 12, overflow: 'hidden', display: 'grid', gridTemplateRows: 'auto minmax(0,1fr)', background: '#fafafa' }}>
          <div style={{ background: '#fff', padding: '8px 14px', fontSize: 12, color: '#64748b', display: 'flex', gap: 8, alignItems: 'center', borderBottom: '1px solid #e6e8ee', minHeight: 44, boxSizing: 'border-box' }}>
            <strong style={{ color: '#0f172a' }}>email-2026-09-30-14-oak-street.txt</strong>
            <a href={`/api/v1/documents/${EMAIL_DOC}/raw`} target="_blank" rel="noopener noreferrer">open ↗</a>
          </div>
          <div style={{ overflow: 'auto', minHeight: 0 }}><EmailThread matterId={MATTER} documentId={EMAIL_DOC} /></div>
        </div>
      ))}
    </div>
  );
}

/** A client's compound email as a real task: lines, the drafted reply, and the conversation beside them. */
function EmailTask() {
  const [id, setId] = useState<string | null>(null);
  useEffect(() => { void fetch('/api/dev/harness/dev/email-task').then((r) => r.json()).then((j) => setId(j.eventId)); }, []);
  // #task-page: the task's own page (/conveyi/decisions/:id), with its header; #email-task: as it opens on the Tasks list.
  const page = typeof window !== 'undefined' && window.location.hash === '#task-page';
  return id ? (page ? <DecisionPanel eventId={id} /> : <DecisionPanel eventId={id} inline onResolved={() => {}} />) : null;
}

'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshButton } from '@/app/shared/RefreshButton';
import { api, forgetApiCache } from '@/app/shared/engine/api';
import { paths } from '@/lib/paths';
import { useAttention } from '@/app/shared/epa/useAttention';
import { Paperclip, Check, Mail, AlertTriangle, Loader, Shield } from '@/app/shared/icons';
import { CasePicker, PICKER_CSS, RAG, Spinner, type Item, type MatterHit, type Suggestion } from './CasePicker';

/**
 * Filing email to cases (docs/email-filing.md).
 *
 * Not an inbox. One question per email — which case is this? — and the email leaves the
 * moment it is answered. The list on the left is what is left to file, each with its best
 * case; the right is the one email in hand: the cases it could be, what in it points to
 * each, and the email itself to read. Newsletters and notifications that match no case
 * sit in their own group, to set aside in one go.
 */
const CSS = `
.ef{display:grid;grid-template-columns:360px minmax(0,1fr);gap:14px;height:calc(100vh - 128px);min-height:420px}
.ef-head{display:flex;align-items:baseline;gap:10px;margin-bottom:12px}
.ef-mbox{margin-left:auto;border:1px solid #d0d5dd;border-radius:8px;padding:6px 10px;font:inherit;font-size:13px;background:#fff}
.ef-head .n{font-size:14px;font-weight:700;color:#94a3b8;font-variant-numeric:tabular-nums}
.ef-list{background:#fff;border:1px solid #e6e8ee;border-radius:14px;overflow:auto}
.ef-li{display:block;width:100%;text-align:left;border:0;border-bottom:1px solid #f1f5f9;background:#fff;padding:10px 14px 10px 12px;cursor:pointer;font-family:inherit;color:inherit;border-left:3px solid transparent}
.ef-li:hover{background:#fafafa}
.ef-li.on{background:#f5f3ff;border-left-color:#5A27E0}
.ef-li .l1{display:flex;gap:8px;align-items:baseline;font-size:13px}
.ef-li .l1 b{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#0f172a}
.ef-li .l1 .t{margin-left:auto;color:#94a3b8;font-size:11.5px;white-space:nowrap}
.ef-li .l2{font-size:12.5px;color:#334155;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin-top:2px}
.ef-li .l3{display:flex;gap:6px;align-items:center;font-size:12px;color:#64748b;margin-top:4px;min-width:0}
.ef-li .l3 span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ef-li .dot{width:7px;height:7px;border-radius:99px;flex:0 0 auto}
.ef-li .warn{color:#dc2626;display:inline-flex}
.ef-more{display:block;width:100%;border:0;border-top:1px solid #f1f5f9;background:#fff;padding:10px;font-family:inherit;font-size:12px;font-weight:700;color:#5A27E0;cursor:pointer}
.ef-more:disabled{color:#94a3b8;cursor:default}
.ef-tabs{display:flex;align-items:center;gap:2px;border-bottom:1px solid #e8eaf0;background:#fff;padding:0 8px;position:sticky;top:0;z-index:1}
.ef-tabs .tab{display:flex;align-items:center;gap:7px;border:0;background:none;padding:10px 10px 9px;margin-bottom:-1px;border-bottom:2px solid transparent;font-family:inherit;cursor:pointer;color:#64748b;font-size:13px;font-weight:700}
.ef-tabs .tab.on{color:#0f172a;border-bottom-color:#5A27E0}
.ef-tabs .tab .c{font-size:11px;font-weight:800;font-variant-numeric:tabular-nums;color:#475569;background:#f1f5f9;border-radius:99px;padding:1px 7px}
.ef-tabs .tab.on .c{color:#5A27E0;background:#ede9fe}
.ef-tabs .aside{margin-left:auto;border:1px solid #cbd5e1;background:#fff;border-radius:8px;padding:4px 9px;font-size:12px;font-weight:700;color:#334155;cursor:pointer;font-family:inherit}
.ef-empty{padding:28px 14px;color:#94a3b8;font-size:13px;text-align:center}
.ef-li.muted .l1 b,.ef-li.muted .l2{color:#64748b}
.ef-pane{background:#fff;border:1px solid #e6e8ee;border-radius:14px;overflow:auto;display:flex;flex-direction:column}
.ef-fraud{background:#b42318;border-color:#b42318;color:#fff;align-items:center;justify-content:center}
.ef-fraud-in{max-width:560px;padding:40px 32px;display:flex;flex-direction:column;align-items:flex-start;gap:14px}
.ef-fraud h2{margin:0;font-size:24px;font-weight:800;color:#fff}
.ef-fraud-from{font-size:13.5px;color:#fee4e2;word-break:break-word}
.ef-fraud ul{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:8px}
.ef-fraud li{display:flex;gap:8px;align-items:flex-start;font-size:14px;line-height:1.45;color:#fff}
.ef-fraud li svg{flex:none;margin-top:2px}
.ef-fraud-acts{display:flex;gap:8px;flex-wrap:wrap;margin-top:6px}
.ef-fraud .eg-btn{background:transparent;color:#fff;border:1px solid rgba(255,255,255,.7);display:inline-flex;align-items:center;gap:6px}
.ef-fraud .eg-btn.primary{background:#fff;color:#b42318;border-color:#fff}
.ef-fraud .eg-btn .ref{font-size:11px;font-weight:800;opacity:.75}
.ef-fraud-more,.ef-fraud-proceed{background:none;border:0;padding:0;color:#fee4e2;font:inherit;font-size:12.5px;text-decoration:underline;cursor:pointer}
.ef-fraud-details{font-size:12.5px}
.ef-top{padding:14px 18px 12px;border-bottom:1px solid #f1f5f9}
.ef-from{font-size:13px;color:#334155;display:flex;gap:6px;flex-wrap:wrap;align-items:baseline}
.ef-from b{color:#0f172a}
.ef-from .a,.ef-from .t{color:#94a3b8;font-size:12px}
.ef-from .t{margin-left:auto}
.ef-subj{font-size:17px;font-weight:800;margin:4px 0 0;color:#0f172a;letter-spacing:-.01em}
.ef-msg{flex:1;display:flex;flex-direction:column;min-height:260px}
.ef-meta{display:flex;gap:4px 16px;flex-wrap:wrap;padding:8px 18px;font-size:12px;color:#64748b;border-bottom:1px solid #f1f5f9}
.ef-meta b{color:#94a3b8;font-weight:600;margin-right:4px}
.ef-att{display:flex;gap:6px;flex-wrap:wrap;padding:8px 18px;border-bottom:1px solid #f1f5f9}
.ef-att a{display:inline-flex;align-items:center;gap:5px;font-size:12px;border:1px solid #e2e8f0;border-radius:8px;padding:3px 8px;color:#334155;text-decoration:none;cursor:pointer}
.ef-att a:hover{border-color:#5A27E0;color:#5A27E0;background:#f5f3ff}
.ef-body{flex:1;width:100%;min-height:260px;border:0;background:#fff;display:block}
.ef-text{white-space:pre-wrap;font-size:13px;line-height:1.5;color:#334155;padding:12px 18px;margin:0;font-family:inherit}
.ef-done{text-align:center;padding:48px 16px;color:#64748b;background:#fff;border:1px solid #e6e8ee;border-radius:14px}
.ef-done b{display:block;font-size:19px;color:#0f172a;margin-bottom:6px}
@media (max-width:980px){.ef{grid-template-columns:1fr;height:auto}.ef-list{max-height:40vh}.ef-case{grid-template-columns:auto 1fr}.ef-case .side{grid-row:auto;grid-column:2}}
`;

interface Person { name: string | null; address: string | null }
interface FullMessage { subject: string; from: Person | null; to: Person[]; cc: Person[]; receivedDateTime: string | null; body: { contentType: 'html' | 'text'; content: string }; attachments: Array<{ id: string; name: string; size: number }> }

const person = (p: Person) => (p.name && p.address ? `${p.name} <${p.address}>` : p.name || p.address || '');
/** The email in a sandbox: no scripts, no remote content (tracking pixels stay unloaded). */
const shell = (html: string) => `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:"><base target="_blank"><style>body{font:13px/1.5 -apple-system,Segoe UI,Roboto,sans-serif;color:#1e293b;margin:12px 18px;overflow-wrap:anywhere}img{max-width:100%;height:auto}img:not([src^="data:"]){display:none}</style></head><body>${html}</body></html>`;
const when = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
};
const shortAddress = (s: Suggestion) => (s.case?.propertyAddress ?? s.propertyAddress ?? '').split(',').slice(0, 2).join(',');

export default function EmailToFile() {
  const [items, setItems] = useState<Item[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [noMailbox, setNoMailbox] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  // EPA (docs/epa.md §2): an email open here is being filed to its case.
  useAttention(sel ? { item: `email:${sel}`, kind: 'filing' } : null);
  const [tab, setTab] = useState<'cases' | 'bulk'>('cases');
  const [totals, setTotals] = useState<{ toFile: number; bulk: number } | null>(null);
  /** The firm chose to file its last two weeks by hand: they are still coming in, a day at a time. */
  const [backfilling, setBackfilling] = useState(false);
  const [mailboxes, setMailboxes] = useState<Array<{ userId: string; name: string; self: boolean }>>([]);
  const [mailbox, setMailbox] = useState<string | null>(null); // null = my own
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [asideProgress, setAsideProgress] = useState<{ done: number; of: number } | null>(null);
  // A status line is read once and goes: it is not a banner.
  useEffect(() => {
    if (!info) return;
    const t = setTimeout(() => setInfo(null), 6000);
    return () => clearTimeout(t);
  }, [info]);

  const load = useCallback(async () => {
    try {
      const r = await api<{ items: Item[]; nextCursor: string | null; toFile: number; bulk: number; backfilling?: boolean }>(`/mail/unfiled${mailbox ? `?mailbox=${mailbox}` : ''}`);
      setBackfilling(!!r.backfilling);
      setItems(r.items);
      setNextCursor(r.nextCursor);
      setTotals({ toFile: r.toFile, bulk: r.bulk });
      setSel((cur) => cur ?? r.items.find((i) => !i.notCaseMail)?.id ?? r.items[0]?.id ?? null);
      setErr(null);
      // The page's sweep may have found mail the sidebar counted before it ran: the badge re-reads now, so the two agree.
      window.dispatchEvent(new Event('conveyi:counts'));
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Could not read your mailbox.';
      if (/mailbox is not connected|graph account not connected/i.test(msg)) { setNoMailbox(true); setItems([]); } else setErr(msg);
    }
  }, [mailbox]);
  useEffect(() => { setItems(null); setSel(null); void load(); }, [load]);
  // Each read brings in a few more days of the two weeks: keep reading while the page is open, until they are all in.
  useEffect(() => {
    if (!backfilling) return;
    const t = setTimeout(() => { forgetApiCache(); void load(); }, 3000);
    return () => clearTimeout(t);
  }, [backfilling, items, load]);
  useEffect(() => { api<{ mailboxes: Array<{ userId: string; name: string; self: boolean }> }>('/mail/mailboxes').then((r) => setMailboxes(r.mailboxes)).catch(() => {}); }, []);

  /** The next page of the queue, appended. */
  const loadMore = useCallback(async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const r = await api<{ items: Item[]; nextCursor: string | null; toFile: number; bulk: number }>(`/mail/unfiled?cursor=${encodeURIComponent(nextCursor)}${mailbox ? `&mailbox=${mailbox}` : ''}`);
      setItems((cur) => [...(cur ?? []), ...r.items.filter((i) => !(cur ?? []).some((c) => c.id === i.id))]);
      setNextCursor(r.nextCursor);
      setTotals({ toFile: r.toFile, bulk: r.bulk });
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Could not load more.');
    } finally {
      setLoadingMore(false);
    }
  }, [nextCursor, loadingMore]);

  const caseMail = useMemo(() => (items ?? []).filter((i) => !i.notCaseMail), [items]);
  const bulk = useMemo(() => (items ?? []).filter((i) => i.notCaseMail), [items]);
  const order = useMemo(() => (tab === 'cases' ? caseMail : bulk), [caseMail, bulk, tab]);
  const current = (items ?? []).find((i) => i.id === sel) ?? null;

  /** Take an email off the list and move on to the next one. */
  const retire = (ids: string[]) => {
    setItems((cur) => {
      const gone = (cur ?? []).filter((i) => ids.includes(i.id));
      setTotals((t) => t && { toFile: Math.max(0, t.toFile - gone.filter((i) => !i.notCaseMail).length), bulk: Math.max(0, t.bulk - gone.filter((i) => i.notCaseMail).length) });
      const next = (cur ?? []).filter((i) => !ids.includes(i.id));
      setSel((s) => {
        if (s && !ids.includes(s)) return s;
        const at = order.findIndex((i) => i.id === s);
        const rest = order.filter((i) => !ids.includes(i.id));
        return (rest[Math.min(Math.max(at, 0), rest.length - 1)] ?? next.find((i) => !i.notCaseMail) ?? next[0])?.id ?? null;
      });
      return next;
    });
  };
  const fileTo = async (item: Item, matterId: string) => {
    setBusy(true); setErr(null);
    try {
      await api(`/matters/${matterId}/link-thread`, { method: 'POST', body: JSON.stringify({ graphThreadId: item.conversationId ?? item.id, graphConversationId: item.conversationId ?? undefined, messageId: item.id, subject: item.subject, participants: [item.from.address].filter(Boolean), mailboxUserId: mailbox ?? undefined }) });
      const s = item.suggestions.find((x) => x.matterId === matterId);
      const where = s ? `${s.matterRef} · ${shortAddress(s)}` : 'the case';
      setInfo(`Filed to ${where}.`);
      retire([item.id]);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Could not file that email.');
    } finally { setBusy(false); }
  };
  /** A possible fraud attempt, to the fee earner on the case it names: an issue on their Tasks list, never filed. */
  const escalate = async (item: Item, matterId: string) => {
    setBusy(true); setErr(null);
    try {
      const r = await api<{ matterRef: string | null; handler: string | null }>('/mail/escalate', { method: 'POST', body: JSON.stringify({ messageId: item.id, matterId, mailboxUserId: mailbox ?? undefined }) });
      setInfo(`Escalated to ${r.handler ?? 'the fee earner'} on ${r.matterRef ?? 'the case'}. It was not filed.`);
      retire([item.id]);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Could not escalate that email.');
    } finally { setBusy(false); }
  };
  const setAside = async (list: Item[], reason?: string) => {
    setBusy(true); setErr(null);
    if (list.length > 1) setAsideProgress({ done: 0, of: list.length });
    try {
      let done = 0;
      for (const item of list) {
        await api('/mail/not-a-case', { method: 'POST', body: JSON.stringify({ conversationId: item.conversationId ?? item.id, subject: item.subject, reason: reason ?? item.notCaseMail ?? null, mailboxUserId: mailbox ?? undefined }) });
        done += 1;
        if (list.length > 1) setAsideProgress({ done, of: list.length });
      }
      retire(list.map((i) => i.id));
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Could not set that aside.');
    } finally { setBusy(false); setAsideProgress(null); }
  };

  // Up / down (or j / k) moves through the list, as in any mail client.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('input,textarea,select')) return;
      const d = e.key === 'ArrowDown' || e.key === 'j' ? 1 : e.key === 'ArrowUp' || e.key === 'k' ? -1 : 0;
      if (!d || !order.length) return;
      e.preventDefault();
      const at = order.findIndex((i) => i.id === sel);
      setSel(order[Math.min(order.length - 1, Math.max(0, at + d))].id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [order, sel]);

  return (
    <div>
      <style>{CSS + PICKER_CSS}</style>
      <div className="ef-head">
        <h1 className="eg-h1" style={{ margin: 0 }}>Email</h1>
        <RefreshButton onRefresh={() => load()} label="Refresh Email" />
        {mailboxes.length > 1 && (
          <select className="ef-mbox" value={mailbox ?? ''} onChange={(e) => setMailbox(e.target.value || null)} title="Whose mailbox to file from">
            {mailboxes.map((m) => <option key={m.userId} value={m.self ? '' : m.userId}>{m.name}</option>)}
          </select>
        )}
      </div>
      {err && <div className="eg-err">{err}</div>}
      <style>{`@keyframes ef-spin { to { transform: rotate(360deg) } } .ef-loading{display:flex;align-items:center;gap:8px;margin:12px 12px 0;font-size:12.5px;font-weight:600;color:#5A27E0}`}</style>
      {info && !err && <div className="eg-note" style={{ color: '#166534', background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 8, padding: '8px 10px', fontSize: 12.5 }}>{info}</div>}
      {items === null && !err && !noMailbox && <div className="eg-sub">Loading…</div>}
      {backfilling && !noMailbox && <div className="eg-sub" role="status">Bringing in the last two weeks of your inbox. More appear here as they come in.</div>}
      {noMailbox && (
        <div className="ef-done">
          <b>Mailbox not connected.</b>
          <div style={{ marginTop: 14 }}>
            <a className="eg-btn primary" href="/api/v1/auth/login?flow=web&consent=1">Connect Microsoft 365</a>{' '}
            <a className="eg-btn" href={paths.support}>What this can see</a>
          </div>
        </div>
      )}
      {items && !noMailbox && (
        <div className="ef">
          <div className="ef-list" role="listbox" aria-label="Email to file">
            <div className="ef-tabs" role="tablist">
              <button className={`tab${tab === 'cases' ? ' on' : ''}`} role="tab" aria-selected={tab === 'cases'} onClick={() => { setTab('cases'); setSel(caseMail[0]?.id ?? null); }}>
                Cases <span className="c">{totals?.toFile ?? caseMail.length}</span>
              </button>
              <button className={`tab${tab === 'bulk' ? ' on' : ''}`} role="tab" aria-selected={tab === 'bulk'} onClick={() => { setTab('bulk'); setSel(bulk[0]?.id ?? null); }}>
                Bulk <span className="c">{totals?.bulk ?? bulk.length}</span>
              </button>
              {tab === 'bulk' && bulk.length > 0 && <button className="aside" disabled={busy} onClick={() => void setAside(bulk)}>{asideProgress ? <><Loader size={14} style={{ animation: "ef-spin 0.9s linear infinite" }} /> Setting Aside {asideProgress.done}/{asideProgress.of}</> : 'Set All Aside'}</button>}
            </div>
            {order.map((i) => <ListRow key={i.id} item={i} on={i.id === sel} onPick={() => setSel(i.id)} muted={tab === 'bulk'} />)}
            {order.length === 0 && <div className="ef-empty">{tab === 'cases' ? 'Nothing to file.' : 'No bulk mail.'}</div>}
            {nextCursor && (
              <button className="ef-more" disabled={loadingMore} onClick={() => void loadMore()}>
                {loadingMore ? 'Loading…' : 'Load More'}
              </button>
            )}
          </div>
          {current ? (
            <Detail key={current.id} item={current} mailbox={mailbox} busy={busy} onFile={(m) => fileTo(current, m)} onNotACase={() => setAside([current])} onEscalate={(m) => escalate(current, m)} onIgnore={() => setAside([current], 'possible fraud: ignored')} />
          ) : <div />}
        </div>
      )}
    </div>
  );
}

/** The warning in place of an email that may be a fraud attempt: Escalate To Fee Earner, Ignore, or (under Details) see it anyway. */
function FraudWarning({ item, busy, onEscalate, onIgnore, onProceed }: { item: Item; busy: boolean; onEscalate: (matterId: string) => void; onIgnore: () => void; onProceed: () => void }) {
  const [details, setDetails] = useState(false);
  const [doing, setDoing] = useState<'escalate' | 'ignore' | null>(null);
  const target = item.suggestions[0] ?? null;
  const who = target?.case?.handler ?? 'Fee Earner';
  const from = item.from.name && item.from.address ? `${item.from.name} <${item.from.address}>` : item.from.address ?? item.from.name ?? 'Unknown sender';
  return (
    <div className="ef-pane ef-fraud" role="alert">
      <div className="ef-fraud-in">
        <Shield size={44} />
        <h2>This Email May Be A Fraud Attempt</h2>
        <div className="ef-fraud-from"><b>{from}</b> · {item.subject || '(no subject)'}</div>
        <ul>{(item.fraud ?? []).map((s) => <li key={s}><AlertTriangle size={16} />{s}</li>)}</ul>
        <div className="ef-fraud-acts">
          {target && (
            <button className="eg-btn primary danger" disabled={busy} onClick={() => { setDoing('escalate'); onEscalate(target.matterId); }}>
              {busy && doing === 'escalate' ? <Loader size={16} style={{ animation: 'ef-spin 0.9s linear infinite' }} /> : null} Escalate To {who} <span className="ref">{target.matterRef}</span>
            </button>
          )}
          <button className={`eg-btn${target ? '' : ' primary'}`} disabled={busy} onClick={() => { setDoing('ignore'); onIgnore(); }}>
            {busy && doing === 'ignore' ? <Loader size={16} style={{ animation: 'ef-spin 0.9s linear infinite' }} /> : null} Ignore
          </button>
        </div>
        <button className="ef-fraud-more" onClick={() => setDetails((d) => !d)}>{details ? 'Hide Details' : 'Details'}</button>
        {details && <div className="ef-fraud-details"><button className="ef-fraud-proceed" onClick={onProceed}>Show The Email And File It Anyway</button></div>}
      </div>
    </div>
  );
}

/** One email in the list: who, what, and the case it most looks like. */
function ListRow({ item, on, onPick, muted = false }: { item: Item; on: boolean; onPick: () => void; muted?: boolean }) {
  const top = item.suggestions[0];
  return (
    <button className={`ef-li${on ? ' on' : ''}${muted ? ' muted' : ''}`} onClick={onPick} role="option" aria-selected={on}>
      <div className="l1">
        {(item.sender?.verdict === 'suspicious' || item.fraud) && <span className="warn" title={item.fraud ? 'Possible fraud' : 'Check this sender'}><AlertTriangle size={16} /></span>}
        <b>{item.from.name ?? item.from.address ?? 'Unknown sender'}</b>
        <span className="t">{item.hasAttachments && <Paperclip size={11} />} {when(item.receivedDateTime)}</span>
      </div>
      <div className="l2">{item.subject || '(no subject)'}</div>
      {!muted && (
        <div className="l3">
          {top ? <><i className="dot" style={{ background: (RAG[top.band] ?? RAG.WEAK).dot }} /><span>{shortAddress(top)}{top.case?.clients.length ? ` · ${top.case.clients[0]}` : ''}</span></> : <span>No case found</span>}
        </div>
      )}
    </button>
  );
}

/** The email in hand: which case, why, and the email itself. */
function Detail({ item, mailbox, busy, onFile, onNotACase, onEscalate, onIgnore }: { item: Item; mailbox: string | null; busy: boolean; onFile: (matterId: string) => void; onNotACase: () => void; onEscalate: (matterId: string) => void; onIgnore: () => void }) {
  const [full, setFull] = useState<FullMessage | null>(null);
  const [readErr, setReadErr] = useState<string | null>(null);
  // A possible fraud attempt is shown behind a warning, as a browser shows an unsafe site: the email and its filing only on purpose.
  const [proceed, setProceed] = useState(false);

  useEffect(() => {
    let live = true;
    api<{ message: FullMessage }>(`/mail/message/${encodeURIComponent(item.id)}${mailbox ? `?mailbox=${mailbox}` : ''}`)
      .then((r) => { if (live) setFull(r.message); })
      .catch((e: unknown) => { if (live) setReadErr(e instanceof Error ? e.message : 'Could not open the email.'); });
    return () => { live = false; };
  }, [item.id, mailbox]);

  if (item.fraud && !proceed) return <FraudWarning item={item} busy={busy} onEscalate={onEscalate} onIgnore={onIgnore} onProceed={() => setProceed(true)} />;

  return (
    <div className="ef-pane">
      <div className="ef-top">
        <div className="ef-from">
          <b>{item.from.name ?? item.from.address ?? 'Unknown sender'}</b>
          {item.from.name && item.from.address && <span className="a">{item.from.address}</span>}
          {item.forwardedFrom && <span className="a">· forwarded from {item.forwardedFrom}</span>}
          <span className="t">{when(item.receivedDateTime)}</span>
        </div>
        <h2 className="ef-subj">{item.subject || '(no subject)'}</h2>

        <CasePicker item={item} busy={busy} onFile={onFile} onNotACase={onNotACase} searchCases={async (q) => ((await api<{ matters: MatterHit[] }>(`/matters?q=${encodeURIComponent(q)}`)).matters ?? []).slice(0, 6)} />
      </div>

      <div className="ef-msg">
        {readErr && <div className="eg-err" style={{ margin: 12 }}>{readErr}</div>}
        {!full && !readErr && <><div className="ef-loading"><Spinner /> Opening the email…</div><p className="ef-text" style={{ color: '#94a3b8' }}>{item.bodyPreview}</p></>}
        {full && (
          <>
            <div className="ef-meta">
              {full.to.length > 0 && <span><b>To</b>{full.to.map(person).join(', ')}</span>}
              {full.cc.length > 0 && <span><b>Cc</b>{full.cc.map(person).join(', ')}</span>}
            </div>
            {full.attachments.length > 0 && <div className="ef-att">{full.attachments.map((a) => <a key={a.id} href={`/api/v1/mail/message/${encodeURIComponent(item.id)}/attachments/${encodeURIComponent(a.id)}${mailbox ? `?mailbox=${mailbox}` : ''}`} target="_blank" rel="noopener noreferrer"><Paperclip size={16} />{a.name}</a>)}</div>}
            {full.body.contentType === 'html'
              ? <iframe className="ef-body" title={full.subject || 'Email'} sandbox="allow-popups allow-popups-to-escape-sandbox" srcDoc={shell(full.body.content)} />
              : <pre className="ef-text">{full.body.content}</pre>}
          </>
        )}
      </div>
    </div>
  );
}

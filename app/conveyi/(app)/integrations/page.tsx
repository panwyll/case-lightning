'use client';
import { useEffect, useState } from 'react';
import { api } from '@/app/shared/engine/api';
import { ENGINE_CSS } from '@/app/shared/engine/ui';
import { paths } from '@/lib/paths';

/** Developer surface: the practice systems CONVEYi can sit on or feed, and the engine pages that are not in the sidebar yet. */
interface Status { configured: boolean; connection: { status: string; statusDetail: string | null; lastSyncAt: string | null } | null }

const CSS = `
.ig-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:14px}
.ig-card{display:block;background:#fff;border:1px solid #e6e8ee;border-radius:12px;padding:16px 18px;text-decoration:none;color:inherit}
.ig-card:hover{border-color:#c4b5fd}
.ig-name{font-size:16px;font-weight:800;margin:0 0 4px}
.ig-what{font-size:13px;color:#64748b;margin:0 0 12px}
.ig-state{display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:700;border-radius:999px;padding:3px 10px}
.ig-state i{width:8px;height:8px;border-radius:999px;display:inline-block}
.ig-h2{font-size:13px;font-weight:800;color:#0f172a;margin:18px 0 8px;line-height:1.3}
`;

/** `firmOwned`: the firm enters its own credentials, so unconfigured just means not connected yet. */
function state(s: Status | null | undefined, firmOwned = false) {
  if (!s) return { label: 'Loading…', bg: '#f1f5f9', fg: '#64748b', dot: '#cbd5e1' };
  if (!s.configured && !firmOwned) return { label: 'Not available', bg: '#f1f5f9', fg: '#64748b', dot: '#cbd5e1' };
  const st = s.connection?.status?.toUpperCase();
  if (st === 'CONNECTED' || st === 'ACTIVE') return { label: 'Connected', bg: '#dcfce7', fg: '#14532d', dot: '#16a34a' };
  if (st === 'ERROR' || st === 'FAILED') return { label: 'Needs attention', bg: '#fee2e2', fg: '#7f1d1d', dot: '#dc2626' };
  return { label: 'Not connected', bg: '#fef3c7', fg: '#78350f', dot: '#d97706' };
}

export default function ToolsPage() {
  const [leap, setLeap] = useState<Status | null | undefined>(undefined);
  // The people who run CONVEYi see the Firms page (billing and comps across every firm).
  const [platform, setPlatform] = useState(false);
  useEffect(() => { api('/platform/firms').then(() => setPlatform(true)).catch(() => setPlatform(false)); }, []);
  const [intouch, setIntouch] = useState<Status | null | undefined>(undefined);
  const [infotrack, setInfotrack] = useState<Status | null | undefined>(undefined);
  const [registry, setRegistry] = useState<Status | null | undefined>(undefined);
  const [whatsapp, setWhatsapp] = useState<Status | null | undefined>(undefined);
  const [clio, setClio] = useState<Status | null | undefined>(undefined);
  const [actionstep, setActionstep] = useState<Status | null | undefined>(undefined);
  useEffect(() => {
    api<Status>('/integrations/pms/clio/status').then(setClio).catch(() => setClio(null));
    api<Status>('/integrations/pms/actionstep/status').then(setActionstep).catch(() => setActionstep(null));
    api<Status>('/integrations/infotrack/status').then(setInfotrack).catch(() => setInfotrack(null));
    api<Status>('/integrations/land-registry/status').then(setRegistry).catch(() => setRegistry(null));
    api<Status>('/integrations/leap/status').then(setLeap).catch(() => setLeap(null));
    api<Status>('/integrations/intouch/status').then(setIntouch).catch(() => setIntouch(null));
    api<{ connection: { status: string } | null }>('/integrations/whatsapp').then((r) => setWhatsapp({ connection: r.connection } as unknown as Status)).catch(() => setWhatsapp(null));
  }, []);
  const cards = [
    { name: 'LEAP', href: paths.leap, s: leap, firmOwned: false },
    { name: 'InTouch', href: `${paths.integrations}/intouch`, s: intouch, firmOwned: true },
    { name: 'Clio', href: `${paths.integrations}/clio`, s: clio, firmOwned: false },
    { name: 'Actionstep', href: `${paths.integrations}/actionstep`, s: actionstep, firmOwned: false },
    { name: 'InfoTrack', href: `${paths.integrations}/infotrack`, s: infotrack, firmOwned: true },
    { name: 'HM Land Registry', href: `${paths.integrations}/land-registry`, s: registry, firmOwned: true },
    { name: 'WhatsApp', href: paths.whatsapp, s: whatsapp, firmOwned: true },
  ];
  return (
    <div className="eg" style={{ maxWidth: 1100 }}>
      <style>{ENGINE_CSS + CSS}</style>
      <div className="eg-top"><h1 className="eg-h1">Tools</h1></div>
      <div className="ig-grid" style={{ marginBottom: 4 }}>
        <a className="ig-card" href={paths.setup}><h2 className="ig-name">Set Up</h2></a>
        <a className="ig-card" href={`${paths.admin}?tab=audit`}><h2 className="ig-name">Audit log</h2></a>
        <a className="ig-card" href={`${paths.admin}?tab=actions`}><h2 className="ig-name">Actions</h2></a>
        <a className="ig-card" href={paths.rules}><h2 className="ig-name">Rules</h2></a>
        <a className="ig-card" href={`${paths.admin}?tab=policy`}><h2 className="ig-name">Policy</h2></a>
      </div>
      <h2 className="ig-h2">Integrations</h2>
      <div className="ig-grid">
        {cards.map((c) => {
          const st = state(c.s, c.firmOwned);
          return (
            <a key={c.name} className="ig-card" href={c.href}>
              <h2 className="ig-name">{c.name}</h2>
              <span className="ig-state" style={{ background: st.bg, color: st.fg }}><i style={{ background: st.dot }} />{st.label}</span>
            </a>
          );
        })}
        <a className="ig-card" href={paths.measure}><h2 className="ig-name">Measurement</h2></a>
      </div>

      <h2 className="ig-h2">Engine</h2>
      <div className="ig-grid" style={{ marginBottom: 18 }}>
        <a className="ig-card" href={paths.machineMap}><h2 className="ig-name">Machine map</h2></a>
        <a className="ig-card" href={paths.documentRules}><h2 className="ig-name">Document Rules</h2></a>
        <a className="ig-card" href={paths.scenarios}><h2 className="ig-name">Scenarios</h2></a>
        <a className="ig-card" href={paths.lenders}><h2 className="ig-name">Lender Directory</h2></a>
        {platform && <a className="ig-card" href="/conveyi/engine/firms"><h2 className="ig-name">Firms</h2></a>}
      </div>
    </div>
  );
}

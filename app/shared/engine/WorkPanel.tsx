'use client';
import { completionBalance, completionWorking } from '@/lib/server/engine/completion-balance';
import { DEED_JOBS, DEED_JOB_IDS, asHeading, deedJob, type DeedJobId } from '@/lib/server/engine/deed-jobs';
import { Spin } from './BusyButton';
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { docTemplateFor, emailTemplateFor, templateCode } from '@/lib/template-codes';
import { MarkComplete } from './MarkComplete';
import { ReopenStep } from './ReopenStep';

/** What marking a step incomplete does (engine/types.ts REOPENABLE_STEPS). */
const REOPENABLE_STEP_EFFECT: Record<string, string> = {
  id_check: 'The ID check has to be done again', proof_of_funds: 'Proof of funds has to be given and signed off again', title: 'The title has to be checked again',
  report_on_title: 'The report on title has to be redrafted and sent again', mortgage: 'The mortgage offer is treated as withdrawn: a new offer is needed and exchange is held until it is checked',
  management_pack: 'The management pack has to be obtained and reviewed again', property_forms: 'The property forms have to be completed again', contract_pack: 'The contract pack has to be sent again',
  contract_approved: 'The contract has to be approved again, and signed again by the client', deposit: 'The deposit is no longer treated as held', redemption: 'A fresh redemption statement is needed',
};
import { uploadCaseFile } from './uploadCaseFile';
import { IssuesPanel } from './IssuesPanel';
import { AddNote, RaiseEnquiry } from './NotesPanel';
import { createPortal } from 'react-dom';
import { DecisionFeed } from './DecisionFeed';
import { DoneMark, NewTasks, STEADY_CSS, useSteadyList } from './useSteadyList';
import { paths } from '@/lib/paths';
import { DismissButton, DismissedTasks, dismissTask } from './Dismissed';
import { UploadButton, BusyButton } from './BusyButton';
import { STEP_UPLOADS, WAIT_ACTIONS, directStep, uploadFor, uploadForStep, type UploadOutcome } from './stepUploads';
import { PreviewSend } from './SendPreview';
import { sendPlan } from '@/lib/server/engine/send-preview';
import { HOW_CONTRACT_ENDED, TRANSACTION_LABEL, TRANSACTION_TYPES, fmtDay, fmtWhen, pretty, stageLabel, type Api, type CaseDocument, type CompletionContract, type EngineState, type EngineView, type ProfileView, type TransactionType } from './types';
import { TrustDeedForm } from './TrustDeedForm';
import { StatementForm } from './StatementForm';
import { RegistryForm } from './RegistryForm';
import { LetterForm } from './LetterForm';
import { PaperForm } from './PaperForm';
import { LenderSubmission, type Submission } from './LenderSubmission';
import { PlacementForm } from './PlacementForm';
import { CompletionSheet } from './CompletionSheet';
import { PaymentInstruction } from './PaymentInstruction';
import { ClientDecisionSheet } from './ClientDecisionSheet';
import { AlertTriangle, Check, CheckCircle, Circle, Clock, FileText, Lock, Mail, User, X, Zap } from '@/app/shared/icons';
import { CASE_SHAPES, SHAPE_SPEC } from '@/lib/server/engine/shapes';
import { noReturnReason } from '@/lib/server/engine/sdlt-facts';
import { QuickForm, type QuickFormSpec } from './QuickForm';

/**
 * The work panel for one matter: where it is on this transaction type's spine, what
 * blocks the next phase, what it is waiting on, the decisions pending, and then the work
 * grouped by WORKSTREAM — each lane showing its facts and the commands a person may
 * record now. Which lanes appear, and which commands, comes from the transaction profile
 * the server returns (docs/transaction-types.md); nothing here is duplicated per type.
 */
export const WORK_CSS = `
.ep-inplace{margin-top:8px}
.ep-inplace > *{max-width:100% !important;box-shadow:none !important;border:1px solid #e6e8ee}
.ep-upmsg{font-size:12.5px;font-weight:600;color:#92400e;margin-top:6px;line-height:1.4}
.ep-upmsg.ok{color:#15803d}
.ep{color:#0f172a;font-size:13px}
.ep-steps{display:flex;gap:4px;flex-wrap:wrap;margin:8px 0 12px}
.ep-shapes{display:flex;flex-wrap:wrap;gap:6px 14px;grid-column:1 / -1}
.ep-shape{display:inline-flex;align-items:center;gap:6px;font-size:12.5px;font-weight:600;color:#0f172a;cursor:pointer}
.ep-shape input{width:15px;height:15px;margin:0;accent-color:#5A27E0}
.ep-step{padding:5px 9px;border-radius:999px;font-size:11.5px;font-weight:700;border:1px solid #e2e8f0;color:#94a3b8;background:#fff}
.ep-step.done{background:#f0fdf4;border-color:#86efac;color:#14532d}
.ep-step.now{background:#0f172a;border-color:#0f172a;color:#fff}
.ep-sec{font-size:13px;font-weight:800;color:#0f172a;margin:14px 0 6px;line-height:1.3}
.ep-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:8px}
.ep-dues{display:grid;gap:8px;margin-bottom:12px}
.ep-due{border:1px solid #e6e8ee;border-radius:10px;padding:10px 14px;background:#fff}
.ep-due-h{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.ep-due-h b{flex:1 1 260px;min-width:0;font-size:13px}
.ep-due .acts .ep-btn{margin:0}
.ep-due .d{display:block;font-size:12px;color:#64748b;margin-top:3px}
.ep-tile{border:1px solid #e6e8ee;border-radius:10px;padding:8px 10px;background:#fff}
.ep-tile b{display:block;font-size:12px}
.ep-tile .d{font-size:11.5px;color:#64748b;margin-top:3px}
.ep-pill{display:inline-block;font-size:10.5px;font-weight:800;border-radius:99px;padding:1px 7px;margin-top:3px}
.ep-btn{border:1px solid #cbd5e1;background:#fff;border-radius:8px;padding:6px 10px;font-size:12.5px;cursor:pointer;margin:4px 6px 0 0;font-family:inherit}
.ep-btn.primary{background:#5A27E0;color:#fff;border-color:#5A27E0}
.ep-btn:disabled{opacity:.45;cursor:not-allowed}
.ep-block{background:#fffbeb;border:1px solid #fde68a;border-radius:8px;padding:8px 10px;font-size:12.5px}
.ep-err{color:#b91c1c;background:#fef2f2;border:1px solid #fecaca;border-radius:8px;padding:8px 10px;font-size:12.5px;margin-top:8px}
.ep-ok{color:#14532d;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;padding:8px 10px;font-size:12.5px;margin-top:8px}
.ep-warn{color:#78350f;background:#fffbeb;border:1px solid #fde68a;border-radius:8px;padding:8px 10px;font-size:12.5px;margin-top:8px}
.ep-input{border:1px solid #cbd5e1;border-radius:8px;padding:6px 8px;font-size:12.5px;font-family:inherit;margin-right:6px}
.ep-lane{border:1px solid #e6e8ee;border-radius:12px;background:#fff;margin-top:10px;overflow:hidden}
.ep-lane-h{display:flex;gap:10px;align-items:center;padding:8px 12px;background:#fafafa;border:0;border-bottom:1px solid #f1f5f9;width:100%;text-align:left;cursor:pointer;font-family:inherit;color:inherit;flex-wrap:wrap}
.ep-lane-h b{font-size:12.5px}
.ep-lane-h .tw{color:#94a3b8;font-size:11px;width:10px}
.ep-lane-h .sub{display:flex;gap:4px;flex-wrap:wrap;margin-left:auto}
.ep-flow{position:relative;border:1px solid #eef1f5;border-radius:16px;overflow:hidden;background:#fff}
.ep-flow > svg{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:1}
.ep-tier{position:relative;padding:34px 18px 26px;background:#fff}
.ep-tier:nth-child(even){background:#f8fafc}
.ep-tier + .ep-tier{border-top:1px solid #eef1f5}
.ep-tier-l{position:absolute;z-index:6;right:7px;top:5px;display:inline-flex;align-items:center;gap:6px;font-size:10.5px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:#94a3b8;white-space:nowrap;background:#fff;border:1px solid #e6e8ee;border-radius:999px;padding:3px 10px}
.ep-tier-l i{width:7px;height:7px;border-radius:99px;display:inline-block}
.ep-tier-l.done{color:#15803d}
.ep-tier-l.blocked{color:#b91c1c}
.ep-tier-l.open{color:#b45309}
.ep-tier-b{position:relative;z-index:2;display:flex;flex-wrap:nowrap;justify-content:center;gap:14px;align-items:flex-start}
.ep-tier-b .ep-box{flex:1 1 200px;min-width:0;max-width:220px}
.ep-tier-b .ep-box.on{flex:1.6 1 300px;max-width:340px}
.ep-box{position:relative;border:1px solid #e6e8ee;border-left-width:4px;border-radius:12px;background:#fff;min-width:0;box-shadow:0 1px 2px rgba(15,23,42,.04)}
.ep-box.done{border-left-color:#16a34a}
.ep-box.open{border-left-color:#f59e0b}
.ep-box.blocked{border-left-color:#dc2626}
.ep-box.idle{border-left-color:#cbd5e1;background:#fcfcfd}
.ep-box.idle .ep-box-t{color:#64748b}
.ep-box.on{border-color:#5A27E0;border-left-color:#5A27E0;box-shadow:0 0 0 3px #ede9fe,0 6px 20px rgba(15,23,42,.08)}
.ep-box-h{display:grid;gap:8px;padding:11px 12px 11px 11px;cursor:pointer;border:0;background:none;width:100%;text-align:left;font-family:inherit;color:inherit;border-radius:12px}
.ep-box-h:hover{background:#fafafa}
.ep-box-t{display:flex;align-items:flex-start;gap:8px;font-size:13px;font-weight:700;line-height:1.3;color:#0f172a}
.ep-box-t .ic{flex-shrink:0;display:flex;margin-top:1px}
.ep-legend{display:flex;justify-content:flex-end;align-items:center;gap:12px;margin:4px 2px 0;font-size:10.5px;color:#94a3b8;white-space:nowrap;overflow:hidden}
.ep-legend span{display:inline-flex;align-items:center;gap:4px}
.ep-legend .ep-who{width:16px;height:16px;margin:0;pointer-events:none}
.ep-box-m{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:11.5px;font-weight:600;white-space:nowrap}
.ep-box-m .n{color:#64748b;font-variant-numeric:tabular-nums;font-weight:600}
.ep-bar{height:4px;border-radius:99px;background:#eef1f5;overflow:hidden}
.ep-bar i{display:block;height:100%;border-radius:99px}
.ep-box-b{border-top:1px solid #f1f5f9;padding:6px 12px 12px 11px}
.ep-sub{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:2px 8px;align-items:center;padding:7px 0;border-top:1px solid #f8fafc;font-size:12.5px}
.ep-sub:first-child{border-top:0}
.ep-sub b{font-weight:600;font-size:12.5px;min-width:0}
.ep-sub .ep-pill{margin-top:0;justify-self:end;max-width:100%;white-space:normal;text-align:right}
.ep-sub b{overflow-wrap:anywhere}
.ep-sub .d{grid-column:1 / -1;font-size:11.5px;color:#64748b;line-height:1.4}
.ep-sub .d.fold{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;position:relative;padding-right:0}
.ep-sub .d.fold.open{display:block}
.ep-more{display:block;border:0;background:none;padding:2px 0 0;margin:0;font:inherit;font-size:11.5px;font-weight:700;color:#5A27E0;cursor:pointer}
.ep-sub .d.fold:not(.open) .ep-more{position:absolute;right:0;bottom:0;background:#fff;padding-left:6px}
.ep-tree.long,.ep-seq.long{max-height:380px;overflow-y:auto;padding-right:4px}
.ep-raise{display:grid;gap:6px;width:100%}
.ep-raise textarea{width:100%;box-sizing:border-box;resize:vertical;font:inherit;font-size:12.5px}
.ep-raise .ep-btn{justify-self:start;margin:0}
.ep-sub .a{grid-column:1 / -1;display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:4px;min-width:0}
.ep-sub .a > div{flex:1 1 100%;min-width:0}
.ep-sub .a textarea,.ep-sub .a input[type=file]{width:100%;max-width:100%;box-sizing:border-box}
.ep-sub .a .ep-btn{margin:0;padding:3px 10px;font-size:12px}
.ep-sub-a{color:#5A27E0;text-decoration:none}
.ep-sub-a:hover{text-decoration:underline}
.ep-i{display:inline-flex;align-items:center;justify-content:center;width:14px;height:14px;border-radius:99px;border:1px solid #cbd5e1;color:#94a3b8;font-size:9.5px;font-weight:800;font-style:normal;margin-left:6px;vertical-align:1px;cursor:help}
.ep-i:hover,.ep-i:focus{border-color:#5A27E0;color:#5A27E0;outline:none}
.ep-tip{position:fixed;width:264px;background:#0f172a;color:#fff;font-size:11.5px;font-weight:500;line-height:1.45;padding:8px 10px;border-radius:8px;box-shadow:0 8px 24px rgba(15,23,42,.25);z-index:1000;pointer-events:none;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif}
.ep-seq{position:relative;padding-left:22px;margin-top:2px}
.ep-seq::before{content:'';position:absolute;left:8px;top:10px;bottom:16px;width:2px;background:#e2e8f0}
.ep-seq .ep-sub{padding:7px 0 7px 4px}
.ep-seq .ep-sub::before{display:none}
.ep-n{position:absolute;left:-22px;top:9px;width:18px;height:18px;border-radius:99px;background:#fff;border:2px solid #cbd5e1;color:#64748b;font-size:10px;font-weight:800;display:inline-flex;align-items:center;justify-content:center;font-variant-numeric:tabular-nums}
.ep-sub.done .ep-n{border-color:#16a34a;background:#16a34a;color:#fff}
.ep-sub.gate{margin-top:6px;padding-top:9px;border-top:1px dashed #ddd6fe;background:linear-gradient(90deg,#faf8ff,transparent);border-radius:6px}
.ep-sub.gate > b{color:#4c1d95;font-weight:800}
.ep-sub.gate .ep-n{border-color:#5A27E0;color:#5A27E0}
.ep-sub.gate.done .ep-n{background:#5A27E0;color:#fff}
.ep-who{display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;border-radius:99px;background:#ede9fe;color:#5A27E0;margin-left:6px;vertical-align:-3px;cursor:help}
.ep-who:hover,.ep-who:focus{background:#5A27E0;color:#fff;outline:none}
.ep-who.doc{background:#e0e7ff;color:#3730a3}
.ep-who.doc:hover,.ep-who.doc:focus{background:#3730a3;color:#fff}
/* Emails: purple wherever they sit (in a box, on a line, at a junction) */
.ep-who.doc[aria-label^="Email:"]{background:#ede9fe;color:#5A27E0}
.ep-who.doc[aria-label^="Email:"]:hover,.ep-who.doc[aria-label^="Email:"]:focus{background:#5A27E0;color:#fff}
.ep-junction .ep-who[aria-label^="Email:"],.ep-exit .ep-who[aria-label^="Email:"]{background:#fff;border-color:#5A27E0;color:#5A27E0}
.ep-junction .ep-who[aria-label^="Email:"]:hover,.ep-exit .ep-who[aria-label^="Email:"]:hover{background:#5A27E0;color:#fff}
.ep-tip .k{display:inline-block;min-width:44px;font-weight:800;color:#c4b5fd;margin-right:4px}
.ep-exit{position:absolute;left:50%;bottom:-12px;transform:translateX(-50%);z-index:3;display:flex;gap:4px}
.ep-exit .ep-who{margin:0;width:22px;height:22px;background:#fff;border:2px solid #5A27E0;color:#5A27E0}
.ep-exit .ep-who:hover,.ep-exit .ep-who:focus{background:#5A27E0;border-color:#5A27E0;color:#fff}
.ep-junction{position:absolute;z-index:2;transform:translate(-50%,-50%);display:flex}
.ep-junction .ep-who{margin:0;width:22px;height:22px;background:#fff;border:2px solid #5A27E0;color:#5A27E0;box-shadow:0 1px 3px rgba(15,23,42,.12)}
.ep-junction.auto .ep-who{border-color:#94a3b8;color:#64748b}
.ep-junction .ep-who:hover,.ep-junction .ep-who:focus{background:#5A27E0;color:#fff}
.ep-junction.auto .ep-who:hover,.ep-junction.auto .ep-who:focus{background:#64748b;border-color:#64748b;color:#fff}
.ep-tree{position:relative;padding-left:14px;margin-top:2px}
.ep-tree::before{content:'';position:absolute;left:4px;top:6px;bottom:14px;width:1px;background:#e2e8f0}
.ep-sub{position:relative}
.ep-sub::before{content:'';position:absolute;left:-10px;top:15px;width:8px;height:1px;background:#e2e8f0}
.ep-sub.d1{margin-left:18px}
.ep-sub.d1::before{left:-14px;width:12px}
.ep-sub.d1 b{font-weight:500;color:#334155}
.ep-box-b .acts{display:grid;gap:6px;margin-top:8px;padding-top:8px;border-top:1px solid #f1f5f9}
.ep-box-b .acts .ep-btn{margin:0;width:100%;text-align:center}
.ep-box-b .acts > span{display:contents}
.ep-veil{position:fixed;inset:0;background:rgba(15,23,42,.38);z-index:60;display:flex;align-items:flex-start;justify-content:center;padding:64px 16px 16px;overflow-y:auto}
.ep-veil .cs{margin:0;width:100%;max-width:680px;background:#fff;border-color:#e6e8ee;border-radius:14px;padding:18px 22px;box-shadow:0 24px 64px rgba(15,23,42,.24)}
.ep-lane-h .st{font-size:10.5px;font-weight:800;letter-spacing:.04em;text-transform:uppercase;border-radius:99px;padding:2px 8px}
.ep-lane-b{padding:10px 12px}
.ep-lane-b .acts{margin-top:6px}
.ep-row{display:flex;gap:10px;align-items:baseline;flex-wrap:wrap;padding:5px 0;border-top:1px solid #f1f5f9;font-size:12.5px}
.ep-row:first-child{border-top:0}
.ep-note{font-size:11.5px;color:#64748b}
.ep-enrol{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px;margin-top:10px}
.ep-enrol label{display:flex;flex-direction:column;gap:4px;font-size:12px;color:#334155}
.ep-enrol label.ep-shape{flex-direction:row;align-items:center;gap:6px;font-size:12.5px;font-weight:600;color:#0f172a}
.ep-enrol input,.ep-enrol select{border:1px solid #cbd5e1;border-radius:8px;padding:6px 8px;font-size:12.5px;font-family:inherit}
.ep-enrol .ep-shape input[type=checkbox]{width:15px;height:15px;padding:0;margin:0;accent-color:#5A27E0}
`;

const PILL: Record<string, { bg: string; fg: string }> = {
  cleared: { bg: '#dcfce7', fg: '#14532d' },
  reviewed: { bg: '#dcfce7', fg: '#14532d' },
  flagged: { bg: '#fee2e2', fg: '#7f1d1d' },
  ordered: { bg: '#fef3c7', fg: '#78350f' },
  raised: { bg: '#fef3c7', fg: '#78350f' },
  requested: { bg: '#fef3c7', fg: '#78350f' },
  to_send: { bg: '#e0e7ff', fg: '#3730a3' },
  awaiting_sign_off: { bg: '#e0e7ff', fg: '#3730a3' },
  awaiting: { bg: '#f1f5f9', fg: '#475569' },
  returned: { bg: '#e0e7ff', fg: '#3730a3' },
  extracted: { bg: '#e0e7ff', fg: '#3730a3' },
  replied: { bg: '#e0e7ff', fg: '#3730a3' },
  received: { bg: '#e0e7ff', fg: '#3730a3' },
  drafted: { bg: '#fef3c7', fg: '#78350f' },
  approved: { bg: '#e0e7ff', fg: '#3730a3' },
  sent: { bg: '#dcfce7', fg: '#14532d' },
  read: { bg: '#dcfce7', fg: '#14532d' },
  partly_read: { bg: '#fef3c7', fg: '#78350f' },
  not_read: { bg: '#f1f5f9', fg: '#94a3b8' },
  done: { bg: '#dcfce7', fg: '#14532d' },
  redeemed: { bg: '#e0e7ff', fg: '#3730a3' },
  discharged: { bg: '#dcfce7', fg: '#14532d' },
  not_required: { bg: '#f1f5f9', fg: '#94a3b8' },
  not_applicable: { bg: '#f1f5f9', fg: '#94a3b8' },
  not_started: { bg: '#f1f5f9', fg: '#94a3b8' },
  rejected: { bg: '#fee2e2', fg: '#7f1d1d' },
  verified: { bg: '#dcfce7', fg: '#14532d' },
  unverified: { bg: '#fee2e2', fg: '#7f1d1d' },
  failed: { bg: '#fee2e2', fg: '#7f1d1d' },
  superseded: { bg: '#f1f5f9', fg: '#94a3b8' },
};
const cap = (s: string) => { const w = pretty(s); return w.charAt(0).toUpperCase() + w.slice(1); };
const SMALL = new Set(['a', 'an', 'and', 'as', 'at', 'by', 'for', 'from', 'in', 'of', 'on', 'or', 'the', 'to', 'we', 'with']);
/** "Source of funds" → "Source of Funds"; words already carrying capitals or digits (ID, TA6, LPE1) are left alone. */
export const titleCase = (s: string) => s.split(' ').map((w, i) => (i > 0 && SMALL.has(w) ? w : /[A-Z0-9]/.test(w.slice(1)) ? w : w.replace(/^([^A-Za-z]*)([a-z])/, (_m, a: string, b: string) => a + b.toUpperCase()))).join(' ');
const Pill = ({ s }: { s: string }) => <span className="ep-pill" style={{ background: PILL[s]?.bg ?? '#f1f5f9', color: PILL[s]?.fg ?? '#475569' }}>{cap(s)}</span>;
const RAG: Record<string, { dot: string; fg: string; label: string }> = { done: { dot: '#16a34a', fg: '#14532d', label: 'Done' }, open: { dot: '#f59e0b', fg: '#78350f', label: 'In Progress' }, blocked: { dot: '#dc2626', fg: '#7f1d1d', label: 'Needs You' }, idle: { dot: '#cbd5e1', fg: '#64748b', label: 'Not Started' } };
const READ_DIALOG_CSS = `
.rd{background:#fff;border-radius:14px;padding:18px 20px;width:min(460px,92vw);box-shadow:0 20px 50px rgba(15,23,42,.25)}
.rd-h{font-size:16px;font-weight:800;color:#0f172a;margin-bottom:12px}
.rd-opt{display:block;width:100%;text-align:left;border:1px solid #e2e8f0;background:#fff;border-radius:10px;padding:11px 13px;margin-bottom:8px;cursor:pointer;font:inherit}
.rd-opt:hover{border-color:#a78bfa;background:#faf8ff}
.rd-opt.primary{border-color:#5A27E0}
.rd-opt b{display:block;font-size:14px;color:#0f172a}
.rd-opt span{display:block;font-size:12.5px;color:#64748b;margin-top:2px}
.rd-opt:disabled{opacity:.6;cursor:default}
.rd-a{display:flex;justify-content:flex-end;margin-top:4px}
.rd-a .ep-btn{margin:0}
`;
const DONE_STATUSES = new Set(['cleared', 'reviewed', 'done', 'sent', 'received', 'discharged', 'redeemed', 'replied', 'verified', 'approved', 'not_required', 'not_applicable', 'read', 'on_file', 'satisfied', 'signed']);
const SEARCH_NAME: Record<string, string> = { LLC1: 'Local Land Charges (LLC1)', CON29: 'Local Authority (CON29)', DRAINAGE_WATER: 'Drainage & Water', ENVIRONMENTAL: 'Environmental', CHANCEL: 'Chancel Repair', MINING: 'Coal Mining (CON29M)', FLOOD: 'Flood Risk', HIGHWAYS: 'Highways', PLANNING: 'Planning History' };
const daysAgo = (iso: string) => Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
const gbp = (p: number | null | undefined) => (p == null ? '' : `£${(p / 100).toLocaleString('en-GB', p % 100 ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : {})}`);

export interface Tile { label: string; status: string; detail?: string; /** a control that belongs to this step (e.g. Read Again on a report's findings) */ action?: ReactNode; /** what this sub-block is, for the ⓘ; keyed into ABOUT when set */ key?: string; href?: string; /** the document behind it, for the Documents link */ documentId?: string | null; /** the subject its events carry, for the Timeline link */ focus?: string; /** 1 = nested under the sub-block above */ depth?: 0 | 1 }
/** When each sub-block starts, when it is done, and what it talks to. Written for the conveyancer, not the client. */
interface About { starts: string; done: string; note?: string; via?: string; /** the document this step produces, from the firm's Doc Packs */ creates?: string }
const ABOUT: Record<string, About> = {
  'ID/AML check': { creates: 'Client care letter (.docx)', starts: 'On enrolment, for every client.', done: 'Provider result clear. A referred result goes to a conveyancer with the report; a fail halts the case.', via: 'InfoTrack ID (or the mock until InfoTrack is connected). At Propose you approve the request first.' },
  'Proof of funds': { starts: 'On enrolment on a purchase, when firm policy requires it. The form link goes to the client.', done: 'A conveyancer signs off the declaration and statements. Exchange is held until then.', note: 'The rules read the statements, draft queries on large or unexplained credits and rate the risk; sign-off is never automated.', via: 'Client comms (email / WhatsApp). At Propose you approve the send first.' },
  'Queries to the client': { starts: 'Drafted by the rules from the submission, or added by you.', done: 'Each query answered through the form or withdrawn with a reason. Sign-off is refused while any is open.' },
  'Official copies': { starts: 'When the register and plan are filed under Documents, however they arrive.', done: 'Read by the rules: a clean title clears; restrictions, charges, covenants and a short lease go to a conveyancer.', via: 'Extraction of the official copy. HMLR ordering through InfoTrack is planned, not live.' },
  'Report on title': { starts: 'Drafted once title, searches and enquiries are resolved.', done: 'A conveyancer approves the draft; it is then sent to the client and recorded as sent.', via: 'AI drafts from the file; a person approves; client comms sends.', creates: 'Report on title (.docx, from the Report on title doc pack)' },
  'search:LLC1': { starts: 'Ordered when the case reaches pre-contract.', done: 'Result read by the rules; clear, or flagged to a conveyancer on financial charges, listing, conservation area or TPOs.', via: 'InfoTrack order and webhook result. At Propose you approve the order first.' },
  'search:CON29': { starts: 'Ordered when the case reaches pre-contract.', done: 'Clear, or flagged on enforcement, contravention, unadopted road, proposed schemes, contaminated land or radon.', via: 'InfoTrack order and webhook result. At Propose you approve the order first.' },
  'search:DRAINAGE_WATER': { starts: 'Ordered when the case reaches pre-contract.', done: 'Clear, or flagged on no public sewer connection, a sewer within 3m or under the building without a build-over agreement.', via: 'InfoTrack order and webhook result.' },
  'search:ENVIRONMENTAL': { starts: 'Ordered when the case reaches pre-contract.', done: 'Clear, or flagged on flood risk, contaminated land, subsidence, mining or landfill, or a further-action recommendation.', via: 'InfoTrack order and webhook result.' },
  'search:CHANCEL': { starts: 'Ordered when the case reaches pre-contract, where on the list.', done: 'Clear, or flagged where liability is registered; an indemnity is the usual answer.', via: 'InfoTrack order and webhook result.' },
  Enquiry: { starts: "Raised by you or from an issue; sent to the seller's solicitor and chased on the SLA.", done: 'The reply is read by the rules: an answer that fully addresses it clears; a partial or evasive one goes to a conveyancer.', via: 'Chaser emails the other side; the reply is filed by email match or upload.' },
  Offer: { starts: 'When the offer is filed.', done: 'Standard conditions clear by rule. Special conditions, a retention, a down-valuation or an expiry within 28 days of target exchange go to a conveyancer.' },
  'Mortgage deed': { starts: 'Sent for signature after the report on title.', done: 'Every borrower has signed, witnessed; held undated until completion.' },
  'Certificate of title': { starts: 'After exchange, once the deed is held and the offer conditions are met.', done: 'Sent to the lender with the completion date; the advance is requested for the working day before.' },
  Deposit: { creates: 'Deposit request letter (.docx)', starts: 'Requested from the client once the contract is approved.', done: 'Cleared funds on client account, matching the contract, from a source covered by the proof of funds.', note: 'A deposit received before proof of funds is signed off raises an AML issue.' },
  'Contract approved / signed': { starts: 'When the contract pack arrives from the other side.', done: 'Approved by a conveyancer, then signed by the client and held ready for exchange.' },
  "Client's authority to exchange": { starts: 'Asked for once the report on title has gone and the deposit is held.', done: "The client's instruction to exchange, in writing, recorded on the case." },
  Exchange: { creates: 'Exchange confirmation letter (.docx)', starts: 'Only when every item above is done: contract signed, deposit held, source of funds signed off, report sent, offer valid, and the client has authorised it.', done: 'Contracts exchanged with the other side and the completion date fixed. The client and agent are told.', note: 'Exchange is the gate. The engine will not record it while anything above is open; a conveyancer records it with the completion date.' },
  'Contract pack': { starts: 'Assembled once the property forms and official copies are in.', done: "Draft contract, official copies, plan and forms sent to the buyer's solicitor.", creates: 'Contract pack covering letter (.docx)' },
  'Completion statement': { starts: 'Drafted from the file from pre-exchange: price, deposit, advance or redemption, and the leasehold apportionments, each cited to its document and page; fees, SDLT and disbursements left for you to fill.', done: 'Figures reconciled and the statement produced; funds are requested against it.', via: 'The engine computes; nothing is estimated. Every figure is checked against the register like a report on title.', creates: 'Completion statement draft under Documents, with its sources.' },
  Completion: { creates: 'Completion letter (.docx)', starts: 'On the completion date, once funds are received.', done: 'Completion monies sent to verified details and receipt confirmed; keys released. Starts the SDLT and AP1 clocks.' },
  'Balance to the client': { starts: 'After completion on a sale.', done: "Paid to the client's verified account, authorised by a person." },
  'Payment to the lender': { starts: 'On completion where there is a charge to redeem.', done: "Redemption sent to the lender's verified details, authorised by a person; the lender's confirmation received." },
  'Redemption statement': { starts: 'Requested from the existing lender once a completion date is in view; chased on the SLA.', done: 'Figure, daily rate and validity date on file.', via: 'Chaser emails the lender.' },
  Redeemed: { starts: 'On completion.', done: "Redemption paid; the lender's confirmation received." },
  'Discharge (DS1 / e-DS1)': { starts: 'After redemption.', done: 'The release lodged and the charge removed from the register.' },
  Consent: { starts: 'Requested from the existing lender on enrolment of a transfer.', done: 'Consent received covering this transfer and these parties, with any conditions noted.' },
  'Transfer deed': { starts: 'Sent for signature with the contract.', done: 'The TR1 signed by every party and witnessed.' },
  'Declaration of trust': { starts: 'When the clients hold as tenants in common.', done: 'Signed by every co-owner, witnessed, shares as instructed.' },
  'How they hold': { starts: 'Asked of the clients where there is more than one.', done: 'Joint tenants or tenants in common, recorded from their instruction.' },
  'Lease': { starts: 'The lease is filed under Documents on a leasehold case, before or after the official copy.', done: 'Read into the review table: term, ground rent and its review, service charge proportion, repairs, assignment, alterations, use, insurance, notices and fees, forfeiture, every clause quoted with its page.', note: 'A short term, an escalating rent or an absolute bar on assignment raises the title decision; the lease and the official copy are one review.', via: 'Claude reads the lease; the rules test the term and the rent.', creates: 'A title decision when anything needs a person; otherwise the lease facts on the case.' },
  'Document review': { starts: 'The moment a document is filed into a sub-block: Claude reads every page and returns a fact for each thing it relies on, with the page and a quote.', done: 'Every page attested (read, nothing on it, or unreadable), every quote found on its page, cross-checks run against the other documents and the case record.', note: 'A page that could not be read, or a quote that is not on the page, shows here as partly read; the review table under Documents says which.', via: 'Claude reads; the engine verifies against the page text (OCR for scans).', creates: 'The review table under Documents.' },
  donor_id: { starts: 'The moment a gift is declared on the proof-of-funds form: the donor is a source of funds, so their identity and AML are checked as the client\'s are.', done: 'Cleared by the rules, or reviewed by a person. Sign-off on the proof of funds waits for it.', via: 'Sent to the donor themselves, at the email the client gave on the form, by the same ID provider as the client\'s check. At Propose you approve the request first.', creates: 'A decision when the check refers or fails.' },
  'Management pack (LPE1)': { starts: 'Requested from the freeholder or agent on a leasehold; chased on the SLA.', done: 'Read by the rules: service charge, ground rent, arrears, major works and insurance; anything off goes to a conveyancer.' },
  'Notice of assignment': { starts: 'After completion on a leasehold.', done: 'Served on the landlord with the fee; notice of charge where there is a lender.' },
  SDLT: { starts: 'On completion.', done: 'Return filed and paid within 14 days; UTRN on file.', note: 'The deadline is tracked and escalated.' },
  AP1: { starts: 'On completion, with the SDLT5.', done: 'Lodged within the priority period; registration confirmed by HMLR; requisitions answered.' },
  File: { starts: 'Once registration is confirmed.', done: 'Client sent the completed register; the file closed.' },
  Forms: { starts: 'Sent to the client on enrolment of a sale.', done: 'TA6, TA10 (and TA7) completed and returned; chased on the SLA.', via: 'Client comms.' },
};
/**
 * Every email the case sends by itself, one envelope each, placed where it goes out: on a section's
 * title (when the section starts), on a step (an acknowledgement when something arrives; chases are
 * implied and not shown), on the line under a section (when it is complete), at a junction. Each opens its template.
 */
interface Email { template: string; to: string; when: string }
const E = (template: string, to: string, when: string): Email => ({ template, to, when });
const STEP_EMAILS: Record<string, Email[]> = {
  'Proof of funds': [E('ack_client', 'Client', 'When their form comes in')],
  'Report on title': [E('report_on_title_sent', 'Client', 'When a conveyancer approves it (the report goes as your Word document)')],
  Enquiry: [E('ack_counterparty', "Seller's solicitor", 'When their replies arrive')],
  Offer: [E('ack_client', 'Client', 'When the offer arrives')],
  Forms: [E('property_forms_request', 'Client', 'When the forms are asked for'), E('ack_client', 'Client', 'When their completed forms come in')],
  'Official copies': [E('request_contract_pack', "Seller's solicitor", 'At instruction: asks for the draft contract pack')],
  'Management pack (LPE1)': [E('request_management_pack', "Seller's solicitor", 'When the pack is asked for')],
  'Redemption statement': [E('request_redemption_statement', 'Lender', 'When the statement is asked for')],
  Consent: [E('request_lender_consent', 'Lender', "When the lender's consent is asked for")],
  Deposit: [E('deposit_request', 'Client', 'When the contract is approved: the deposit, and never to pay emailed bank details')],
  'Completion statement': [E('completion_statement', 'Client', 'When it is produced (as a Word document)')],
  Exchange: [E('exchanged_agent', 'Estate agent', 'When contracts are exchanged')],
  Completion: [E('completed_agent', 'Estate agent', 'On completion: the keys may be released')],
};
const LANE_EMAILS: Record<string, { start?: Email[]; exit?: Email[] }> = {
  id_aml: { start: [E('id_check_request', 'Client', 'When the ID check is requested (why, and the link to start it)')] },
  searches: { start: [E('searches_ordered', 'Client', 'When every search is ordered')], exit: [E('searches_all_back', 'Client', 'When every search is back and approved')] },
  enquiries: { start: [E('enquiries_raised', 'Client', 'When we raise enquiries with the seller\'s solicitor')] },
  source_of_funds: { start: [E('proof_of_funds_request', 'Client', 'When proof of funds is asked for (the form link)')], exit: [E('progress_update', 'Client', 'When proof of funds is signed off')] },
  mortgage: { exit: [E('mortgage_offer_checked', 'Client', 'When the offer is checked')] },
  title: { exit: [E('progress_update', 'Client', 'When the title is approved')] },
  registration: { exit: [E('registration_complete', 'Client', 'When registration is complete')] },
};
const JUNCTION_EMAILS: Record<string, Email[]> = {
  'enquiries->contract': [E('progress_update', 'Client', 'Investigation complete: searches back, enquiries answered')],
  'investigation->contract': [E('progress_update', 'Client', 'Investigation complete: searches back, enquiries answered')],
  'contract->completion': [E('exchanged', 'Client', 'When contracts are exchanged')],
  'completion->registration': [E('completed', 'Client', 'On completion')],
};
const emailsFor = (x: Tile): Email[] => (x.depth ? [] : STEP_EMAILS[x.key ?? ''] ?? STEP_EMAILS[x.label.replace(/\s·.*$/, '')] ?? STEP_EMAILS[x.label.split(' ')[0]] ?? []);
/** The kind of case the flowchart is drawn for, so an envelope opens the version of the template that case sends. */
const FlowCase = createContext<string | null>(null);
/** "completed__sale" → "Completed (Sale)"; "id_check_request" → "ID Check Request". */
const templateName = (key: string) => { const [base, kind] = key.split('__'); const n = base.split('_').map((w) => (w === 'id' ? 'ID' : w.replace(/^./, (c) => c.toUpperCase()))).join(' '); return kind ? `${n} (${kind === 'transfer' ? 'Transfer Of Equity' : kind.replace(/^./, (c) => c.toUpperCase())})` : n; };
/** One envelope for one email: its template's code and name, who it goes to and when; clicking opens that template. */
function EmailMark({ e, size = 16 }: { e: Email; size?: number }) {
  const key = emailTemplateFor(e.template, useContext(FlowCase));
  const code = templateCode(key);
  return <Tip label={`${code ? `${code} ` : ''}${templateName(key)}: opens the email template`} icon={<Mail size={size} />} href={`/conveyi/admin?tab=templates&t=${encodeURIComponent(key)}`} text={<><b>{code ? `${code} · ` : ''}{templateName(key)}</b><br /><span className="k">Email to</span> {e.to}<br /><span className="k">Sent</span> {e.when}<br /><span className="k">Click</span> to open this email template</>} />;
}
/** One page icon for a Word document the step creates: its template's code and name; clicking opens it under Doc Packs. */
function DocMark({ creates, size = 16 }: { creates: string; size?: number }) {
  const name = docTemplateFor(creates.replace(/\s*\(.*$/, '').replace(/\.docx$/i, '').trim(), useContext(FlowCase));
  const code = templateCode(name);
  return <Tip label={`${code ? `${code} ` : ''}${name}: opens the document template`} icon={<FileText size={size} />} href={`/conveyi/admin?tab=docpacks&doc=${encodeURIComponent(name)}`} text={<><b>{code ? `${code} · ` : ''}{name}</b><br /><span className="k">Creates</span> {creates}, filled from the case and filed under Documents<br /><span className="k">Click</span> to open this document template</>} />;
}

const aboutFor = (x: Tile): About | null => ABOUT[x.key ?? ''] ?? ABOUT[x.label.replace(/\s·.*$/, '')] ?? ABOUT[x.label.split(' ')[0]] ?? null;
/** Who has to sign a sub-block off, by its label. Nothing listed means the rules can clear it. */
const PERSON: Array<[RegExp, 'conveyancer' | 'client']> = [[/^Contract approved/, 'conveyancer'], [/^Client's authority/, 'client'], [/^Exchange$/, 'conveyancer'], [/^Report on title/, 'conveyancer'], [/^Proof of funds/, 'conveyancer'], [/^Mortgage deed/, 'client'], [/^Certificate of title/, 'conveyancer'], [/^Completion payment/, 'conveyancer'], [/^Balance to the client/, 'conveyancer'], [/^Payment to the lender/, 'conveyancer'], [/^AP1/, 'conveyancer'], [/^SDLT/, 'conveyancer'], [/^Transfer deed/, 'client'], [/^Declaration of trust/, 'client'], [/^How they hold/, 'client'], [/^Forms/, 'client'], [/^Completion$/, 'conveyancer']];
const personFor = (label: string) => PERSON.find(([re]) => re.test(label))?.[1] ?? null;
export interface LaneDef { id: string; title: string; state: 'done' | 'open' | 'blocked' | 'idle'; note?: string; tiles: Tile[]; actions?: ReactNode; extra?: ReactNode; /** a map, not a case: no state label, no progress bar, no status pills */ plain?: boolean; /** the gate this box holds when it is not the exit of its own band, e.g. 'Holds Exchange' */ holds?: string; /** sequence: the sub-blocks happen in this order and the last is the gate; parallel (default): they run side by side */ order?: 'sequence' | 'parallel' }
export type Notice = { kind: 'ok' | 'warn' | 'err'; text: string; at: number } | null;
const NoticeBox = ({ n }: { n: Notice }) => (n ? <div className={n.kind === 'ok' ? 'ep-ok' : n.kind === 'warn' ? 'ep-warn' : 'ep-err'} role={n.kind === 'err' ? 'alert' : 'status'}>{n.text}</div> : null);

const STATE_ICON: Record<LaneDef['state'], { Icon: typeof Circle; colour: string }> = { done: { Icon: CheckCircle, colour: '#16a34a' }, open: { Icon: Clock, colour: '#f59e0b' }, blocked: { Icon: AlertTriangle, colour: '#dc2626' }, idle: { Icon: Circle, colour: '#cbd5e1' } };

/** The ⓘ: a description rendered on the top layer, so no box or band can sit over it. */
function Tip({ text, label, icon, href }: { text: ReactNode; label: string; icon?: ReactNode; href?: string }) {
  const ref = useRef<HTMLElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ x: number; y: number; above: number } | null>(null);
  // Below the anchor by default; above it when there is no room below, so it is always in view.
  const show = () => { const r = ref.current?.getBoundingClientRect(); if (r) setPos({ x: Math.max(8, Math.min(r.left, window.innerWidth - 288)), y: r.bottom + 6, above: r.top - 6 }); };
  useLayoutEffect(() => {
    const el = tip.current;
    if (!el || !pos) return;
    const h = el.offsetHeight;
    if (pos.y + h > window.innerHeight - 8 && pos.above - h >= 8) el.style.top = `${pos.above - h}px`;
  }, [pos]);
  return (
    <>
      {href ? <a ref={ref as never} href={href} className={`ep-who${href ? ' doc' : ''}`} aria-label={label} onMouseEnter={show} onMouseLeave={() => setPos(null)} onFocus={show} onBlur={() => setPos(null)}>{icon}</a> : <span ref={ref} className={icon ? 'ep-who' : 'ep-i'} tabIndex={0} aria-label={label} onMouseEnter={show} onMouseLeave={() => setPos(null)} onFocus={show} onBlur={() => setPos(null)}>{icon ?? 'i'}</span>}
      {pos && createPortal(<div ref={tip} className="ep-tip" role="tooltip" style={{ left: pos.x, top: pos.y }}>{text}</div>, document.body)}
    </>
  );
}

/** One workstream as a box: state on the edge and the icon, progress as a bar. Open, it grows in place to show the sub-blocks and what a person may record now. */
function Box({ lane, open, onToggle, notice, unfed }: { lane: LaneDef; open: boolean; onToggle: () => void; notice?: Notice; unfed?: boolean }) {
  const r = RAG[lane.state];
  const { Icon, colour } = STATE_ICON[lane.state];
  const steps = lane.tiles.filter((x) => !x.depth);
  const done = steps.filter((x) => DONE_STATUSES.has(x.status)).length;
  const pct = steps.length ? Math.round((done / steps.length) * 100) : lane.state === 'done' ? 100 : 0;
  const [unfolded, setUnfolded] = useState<Set<number>>(new Set());
  const toggleFold = (n: number) => setUnfolded((cur) => { const next = new Set(cur); if (next.has(n)) next.delete(n); else next.add(n); return next; });
  return (
    <div className={`ep-box ${lane.state}${open ? ' on' : ''}`} id={`lane-${lane.id}`} data-lane={lane.id} data-unfed={unfed ? '' : undefined}>
      {!lane.plain && (LANE_EMAILS[lane.id]?.exit?.length ?? 0) > 0 && <div className="ep-exit">{LANE_EMAILS[lane.id]!.exit!.map((e) => <EmailMark key={e.template} e={e} size={12} />)}</div>}
      <button type="button" className="ep-box-h" onClick={onToggle} aria-expanded={open}>
        <span className="ep-box-t">{!lane.plain && <span className="ic" style={{ color: colour }}><Icon size={16} /></span>}{titleCase(lane.title)}{!lane.plain && (LANE_EMAILS[lane.id]?.start ?? []).map((e) => <EmailMark key={e.template} e={e} />)}</span>
        {!lane.plain && <span className="ep-box-m"><span style={{ color: r.fg }}>{r.label}</span><span className="n">{done}/{steps.length}</span></span>}
        {!lane.plain && <span className="ep-bar"><i style={{ width: `${pct}%`, background: colour }} /></span>}
      </button>
      {open && (
        <div className="ep-box-b">
          {lane.note && <div className="ep-note" style={{ padding: '4px 0 6px' }}>{lane.note}</div>}
          <div className={`${lane.order === 'sequence' ? 'ep-seq' : 'ep-tree'}${lane.tiles.length > 6 ? ' long' : ''}`}>
          {lane.tiles.map((x, n) => {
            const about = aboutFor(x);
            const who = personFor(x.label);
            const done = DONE_STATUSES.has(x.status);
            const last = lane.order === 'sequence' && !x.depth && steps[steps.length - 1] === x;
            const stepNo = steps.indexOf(x) + 1;
            const name = x.href ? <a href={x.href} className="ep-sub-a">{titleCase(x.label)}</a> : titleCase(x.label);
            return (
              <div key={`${x.label}-${n}`} className={`ep-sub${x.depth ? ' d1' : ''}${last ? ' gate' : ''}${done ? ' done' : ''}`}>
                {lane.order === 'sequence' && !x.depth && <span className="ep-n">{done ? <Check size={10} /> : stepNo}</span>}
                <b>
                  {name}
                  {who && <Tip label={who === 'client' ? "The client's decision" : "A conveyancer's sign-off"} icon={<User size={11} />} text={who === 'client' ? "The client decides this; it is recorded from their instruction, never assumed." : 'A conveyancer signs this off. The rules can prepare it but never complete it.'} />}
                  {about?.creates && /\.docx/.test(about.creates) && <DocMark creates={about.creates} />}
                  {emailsFor(x).map((e) => <EmailMark key={e.template} e={e} />)}
                  {about && <Tip label={`About ${x.label}`} text={<><span className="k">Starts</span> {about.starts}<br /><span className="k">Done</span> {about.done}{about.note && <><br /><span className="k">Note</span> {about.note}</>}{about.via && <><br /><span className="k">Via</span> {about.via}</>}{about.creates && <><br /><span className="k">Creates</span> {about.creates}</>}</>} />}
                </b>
                {!lane.plain && <Pill s={x.status} />}
                {x.detail && (x.detail.length > 160
                  ? <span className={`d fold${unfolded.has(n) ? ' open' : ''}`}>{x.detail}<button type="button" className="ep-more" onClick={() => toggleFold(n)}>{unfolded.has(n) ? 'Show Less' : 'Read More'}</button></span>
                  : <span className="d">{x.detail}</span>)}
                {x.action && <span className="a">{x.action}</span>}
              </div>
            );
          })}
          </div>
          {lane.extra}
          {/* No commands in a lane: every step is a task on the Tasks list (docs/spec/ui.md). */}
          <NoticeBox n={notice ?? null} />
        </div>
      )}
    </div>
  );
}

/** What sits between two phases: an automatic hand-off, or a person who has to sign. */
const JUNCTION: Record<string, { kind: 'auto' | 'person'; label: string; text: string }> = {
  'instruction->investigation': { kind: 'auto', label: 'Automatic', text: 'Once the ID check clears the case moves to pre-contract and every search on its list is ordered from InfoTrack. At Propose each order is put to you first.' },
  'enquiries->contract': { kind: 'person', label: 'Conveyancer', text: 'Nothing exchanges until each strand above is cleared by the rules or accepted by a conveyancer, every enquiry is answered to our satisfaction, the report on title has gone and source of funds is signed off.' },
  'investigation->contract': { kind: 'person', label: 'Conveyancer', text: 'Nothing exchanges until each strand above is cleared by the rules or accepted by a conveyancer, the report on title has gone and source of funds is signed off.' },
  'contract->completion': { kind: 'person', label: 'Conveyancer and client', text: 'Exchange. The client authorises it in writing; a conveyancer exchanges with the signed contract and deposit held, and records the completion date.' },
  'completion->registration': { kind: 'person', label: 'Conveyancer', text: 'Completion. Every payment out is authorised by a person against bank details verified out of band; the rules never move money.' },
};

/** The flowchart: tiers top to bottom, every box in a tier joined by a bus to every box in the next, so fan-out and fan-in read as concurrency. */
export function Flow({ tiers, current, toggle, noticeFor, transactionType = null }: { tiers: Array<{ id: string; label: string; items: LaneDef[]; unfed?: Set<string>; feeds?: string[] }>; current: string | null; toggle: (l: LaneDef) => void; noticeFor: (id: string) => Notice; /** the case's type: each envelope opens the version of the template it sends */ transactionType?: string | null }) {
  const ref = useRef<HTMLDivElement>(null);
  const [lines, setLines] = useState<{ bus: string[]; drops: string[]; arrows: string[]; junctions: Array<{ x: number; y: number; from: string; to: string }> }>({ bus: [], drops: [], arrows: [], junctions: [] });
  const measure = useCallback(() => {
    const root = ref.current;
    if (!root) return;
    const rr = root.getBoundingClientRect();
    const tierEls = Array.from(root.querySelectorAll<HTMLElement>('[data-tier]'));
    const bus: string[] = []; const drops: string[] = []; const arrows: string[] = []; const junctions: Array<{ x: number; y: number; from: string; to: string }> = [];
    const mid = (el: HTMLElement) => { const r = el.getBoundingClientRect(); return { x: r.left - rr.left + r.width / 2, top: r.top - rr.top, bottom: r.bottom - rr.top }; };
    const feedsOf = (el: HTMLElement | undefined) => (el?.dataset.feeds ? el.dataset.feeds.split(',') : null);
    const boxes = (el: HTMLElement, sel = '.ep-box') => Array.from(el.querySelectorAll<HTMLElement>(sel));
    for (let i = 0; i < tierEls.length - 1; i++) {
      // A band fed by named boxes only (enquiries: from title, searches, survey): only those draw into it, and the
      // rest of the band before carries past it to the band after (the mortgage goes to exchange, not to enquiries).
      const into = feedsOf(tierEls[i + 1]);
      const own = boxes(tierEls[i]).filter((el) => !into || into.includes(el.dataset.lane ?? ''));
      const carried = feedsOf(tierEls[i]) && i > 0 ? boxes(tierEls[i - 1]).filter((el) => !feedsOf(tierEls[i])!.includes(el.dataset.lane ?? '')) : [];
      const a = [...own, ...carried].map(mid);
      const b = boxes(tierEls[i + 1], '.ep-box:not([data-unfed])').map(mid);
      if (!a.length || !b.length) continue;
      // The bus sits just under the boxes it leaves, inside their own band, not on the band's edge.
      const y = Math.min(Math.max(...a.map((p) => p.bottom)) + 22, (Math.max(...a.map((p) => p.bottom)) + Math.min(...b.map((p) => p.top))) / 2);
      const from = tierEls[i].dataset.tier ?? ''; const to = tierEls[i + 1].dataset.tier ?? '';
      if (a.length === 1 && b.length === 1 && Math.abs(a[0].x - b[0].x) < 2) {
        arrows.push(`M${a[0].x},${a[0].bottom} V${b[0].top - 1}`);
        junctions.push({ x: a[0].x, y: (a[0].bottom + b[0].top) / 2, from, to });
        continue;
      }
      const xs = [...a, ...b].map((p) => p.x);
      bus.push(`M${Math.min(...xs)},${y} H${Math.max(...xs)}`);
      // The sign-off sits where the lines meet: over the drop into a single next box, else mid-bus.
      junctions.push({ x: b.length === 1 ? b[0].x : (Math.min(...xs) + Math.max(...xs)) / 2, y, from, to });
      for (const p of a) drops.push(`M${p.x},${p.bottom} V${y}`);
      for (const p of b) arrows.push(`M${p.x},${y} V${p.top - 1}`);
    }
    setLines({ bus, drops, arrows, junctions });
  }, []);
  useLayoutEffect(() => {
    measure();
    const root = ref.current;
    if (!root) return;
    const ro = new ResizeObserver(measure);
    ro.observe(root);
    for (const el of Array.from(root.querySelectorAll<HTMLElement>('.ep-box'))) ro.observe(el);
    window.addEventListener('resize', measure);
    return () => { ro.disconnect(); window.removeEventListener('resize', measure); };
  }, [measure, current, tiers]);
  return (
    <FlowCase.Provider value={transactionType}>
    <div className="ep-flow" ref={ref}>
      <svg aria-hidden="true">
        <defs><marker id="ep-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#94a3b8" /></marker></defs>
        {lines.bus.map((d, i) => <path key={`b${i}`} d={d} stroke="#cbd5e1" strokeWidth={2} fill="none" strokeLinecap="round" />)}
        {lines.drops.map((d, i) => <path key={`d${i}`} d={d} stroke="#cbd5e1" strokeWidth={2} fill="none" />)}
        {lines.arrows.map((d, i) => <path key={`a${i}`} d={d} stroke="#cbd5e1" strokeWidth={2} fill="none" markerEnd="url(#ep-arrow)" />)}
      </svg>
      {lines.junctions.map((j) => {
        const g = JUNCTION[`${j.from}->${j.to}`];
        const mails = JUNCTION_EMAILS[`${j.from}->${j.to}`] ?? [];
        // A person's sign-off is marked, and each email sent there; everything else is automatic by default.
        const person = g && g.kind === 'person' ? g : null;
        if (!person && !mails.length) return null;
        return (
          <div key={`${j.from}-${j.to}`} className={`ep-junction ${person ? 'person' : 'auto'}`} style={{ left: j.x, top: j.y, display: 'flex', gap: 4 }}>
            {person && <Tip label={person.label} icon={<User size={12} />} text={<><span className="k">{person.label}</span> {person.text}</>} />}
            {mails.map((e) => <EmailMark key={e.template} e={e} size={12} />)}
          </div>
        );
      })}
      {tiers.map((tier) => {
        const ps = phaseState(tier.items);
        return (
          <div key={tier.id} className="ep-tier" data-tier={tier.id} data-feeds={tier.feeds?.join(',') || undefined}>
            <div className="ep-tier-b">
              {tier.items.map((l) => <Box key={l.id} lane={l} open={current === l.id} onToggle={() => toggle(l)} notice={noticeFor(l.id)} unfed={tier.unfed?.has(l.id)} />)}
            </div>
            <span className={`ep-tier-l ${ps}`}><i style={{ background: RAG[ps].dot }} />{tier.label}</span>
          </div>
        );
      })}
    </div>
    </FlowCase.Provider>
  );
}

/** Who a wait is chased with, as a conveyancer would say it. */
const WAIT_PARTY: Record<string, string> = { client: 'the client', seller_solicitor: "the seller's solicitor", buyer_solicitor: "the buyer's solicitor", other_side: 'the other side', lender: 'the lender', broker: 'the mortgage broker', search_provider: 'the search provider', estate_agent: 'the estate agent', freeholder: 'the freeholder / managing agent', hmlr: 'HM Land Registry' };

/** Instruction first, the investigation strands in parallel, then contract, completion and registration. */
/** `unfed` lanes sit in the tier's row but nothing is drawn into them: they start when something arrives from someone else (the contract pack asked for at enrolment, the offer, the survey), not when the tier before is done. */
/** `feeds`: the band is fed only by these boxes of the band before; the others carry past it to the band after. */
/** A date n working days earlier (weekends only; the server's deadline also skips bank holidays). */
function workingDaysBefore(iso: string, n: number): string {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  let left = n;
  while (left > 0) { d.setUTCDate(d.getUTCDate() - 1); if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) left -= 1; }
  return d.toISOString();
}
const PHASES: ReadonlyArray<{ id: string; label: string; lanes: string[]; unfed?: string[]; feeds?: string[] }> = [
  { id: 'instruction', label: 'Instruction', lanes: ['id_aml', 'source_of_funds', 'co_ownership', 'property_forms'] },
  { id: 'investigation', label: 'Investigation', lanes: ['title', 'deed_work', 'searches', 'survey', 'leasehold', 'mortgage', 'redemption', 'lender_consent'], unfed: ['title', 'mortgage', 'survey'] },
  // Our enquiries come out of what the title, the searches, the survey and the lease turn up; the buyer's, out of our contract pack.
  { id: 'enquiries', label: 'Enquiries', lanes: ['enquiries'], feeds: ['title', 'searches', 'survey', 'leasehold'] },
  { id: 'contract', label: 'Contract & Exchange', lanes: ['exchange', 'signing'] },
  { id: 'completion', label: 'Completion', lanes: ['pre_completion_checks', 'completion'] },
  { id: 'registration', label: 'Registration', lanes: ['registration'] },
];
const phaseState = (ls: LaneDef[]): LaneDef['state'] => (ls.some((l) => l.state === 'blocked') ? 'blocked' : ls.some((l) => l.state === 'open') ? 'open' : ls.length && ls.every((l) => l.state === 'done') ? 'done' : 'idle');

type Cmd = (body: Record<string, unknown>) => Promise<boolean | void>;

/** Case shapes a case can be enrolled with. */
const SHAPES = CASE_SHAPES.map((id) => SHAPE_SPEC[id]);

/** Enrolment: the transaction type decides everything that follows. */
function EnrolForm({ busy, cmd, err }: { busy: boolean; cmd: Cmd; err: string | null }) {
  const [type, setType] = useState<TransactionType>('freehold_purchase');
  const [hasLender, setHasLender] = useState(true);
  const [hasExistingMortgage, setHasExistingMortgage] = useState(true);
  const [parties, setParties] = useState(1);
  const [consideration, setConsideration] = useState('');
  const [searches, setSearches] = useState('');
  const [shapes, setShapes] = useState<string[]>([]);
  const [names, setNames] = useState('');
  const [attorneys, setAttorneys] = useState('');
  const [officers, setOfficers] = useState('');
  const [executors, setExecutors] = useState('');
  const [occupiers, setOccupiers] = useState('');
  const [ftb, setFtb] = useState(false);
  const [additional, setAdditional] = useState(false);
  const [nonRes, setNonRes] = useState(false);
  const [mixedUse, setMixedUse] = useState(false);
  const [linked, setLinked] = useState('');
  const buyer = type === 'freehold_purchase' || type === 'leasehold_purchase';
  const seller = type === 'freehold_sale' || type === 'leasehold_sale';
  const remo = type === 'remortgage';
  const toe = type === 'transfer_of_equity';
  const deed = type === 'deed_registration';
  const [job, setJob] = useState<DeedJobId>('lease_extension');
  return (
    <div className="ep">
      <style>{WORK_CSS}</style>
      <div className="ep-enrol">
        <label>Transaction type
          <select value={type} onChange={(e) => setType(e.target.value as TransactionType)}>{TRANSACTION_TYPES.map((t) => <option key={t} value={t}>{TRANSACTION_LABEL[t]}</option>)}</select>
        </label>
        {deed && <label>What it is<select value={job} onChange={(e) => setJob(e.target.value as DeedJobId)}>{DEED_JOB_IDS.map((j) => <option key={j} value={j}>{DEED_JOBS[j].label}</option>)}</select></label>}
        {(buyer || remo) && <label>{remo ? 'New lender' : 'Buyer has a mortgage lender'}<select value={hasLender ? 'yes' : 'no'} onChange={(e) => setHasLender(e.target.value === 'yes')}><option value="yes">Yes, lender-funded</option><option value="no">No, cash</option></select></label>}
        {(seller || remo || toe || (deed && DEED_JOBS[job].consent)) && <label>Existing mortgage on the property<select value={hasExistingMortgage ? 'yes' : 'no'} onChange={(e) => setHasExistingMortgage(e.target.value === 'yes')}><option value="yes">Yes, charge to redeem / consent needed</option><option value="no">No, unencumbered</option></select></label>}
        {(buyer || toe || deed) && <label>{deed ? 'Clients' : 'Clients (co-owners after completion)'}<input type="number" min={1} max={4} value={parties} onChange={(e) => setParties(Math.max(1, Number(e.target.value) || 1))} /></label>}
        {parties > 1 && <label>Client names (comma-separated; each is identified in their own right)<input value={names} onChange={(e) => setNames(e.target.value)} placeholder="Tomasz Nowak, Ewa Nowak" /></label>}
        {(toe || (deed && DEED_JOBS[job].pays)) && <label>{deed ? 'Amount the client pays (£, 0 for none)' : 'Consideration (£, 0 for none)'}<input type="number" min={0} value={consideration} onChange={(e) => setConsideration(e.target.value)} placeholder="0" /></label>}
        <label>Attorneys acting for a client (comma-separated)<input value={attorneys} onChange={(e) => setAttorneys(e.target.value)} placeholder="blank if none" /></label>
        {buyer && shapes.includes('company_buyer') && <label>Directors and PSCs of the company (comma-separated)<input value={officers} onChange={(e) => setOfficers(e.target.value)} /></label>}
        <label>Executors / trustees acting (comma-separated)<input value={executors} onChange={(e) => setExecutors(e.target.value)} placeholder="blank if none" /></label>
        {buyer && <label>Adult occupiers who are not buying (comma-separated)<input value={occupiers} onChange={(e) => setOccupiers(e.target.value)} placeholder="blank if none" /></label>}
        {buyer && (
          <div className="ep-shapes">
            <label className="ep-shape"><input type="checkbox" checked={ftb} onChange={(e) => setFtb(e.target.checked)} />SDLT: first-time buyer relief</label>
            <label className="ep-shape"><input type="checkbox" checked={additional} onChange={(e) => setAdditional(e.target.checked)} />SDLT: additional property</label>
            <label className="ep-shape"><input type="checkbox" checked={nonRes} onChange={(e) => setNonRes(e.target.checked)} />SDLT: non-UK resident</label>
            <label className="ep-shape"><input type="checkbox" checked={mixedUse} onChange={(e) => setMixedUse(e.target.checked)} />SDLT: mixed use</label>
            <label className="ep-shape">SDLT: linked consideration £<input type="number" min={0} value={linked} onChange={(e) => setLinked(e.target.value)} style={{ width: 110 }} /></label>
          </div>
        )}
        {(buyer || seller || toe) && (
          <div className="ep-shapes">
            {SHAPES.filter((sh) => sh.sides.includes(buyer ? 'buyer' : seller ? 'seller' : 'owner')).map((sh) => (
              <label key={sh.id} className="ep-shape" title={sh.summary}>
                <input type="checkbox" checked={shapes.includes(sh.id)} onChange={(e) => setShapes((cur) => (e.target.checked ? [...cur, sh.id] : cur.filter((x) => x !== sh.id)))} />
                {sh.label}
              </label>
            ))}
          </div>
        )}
        {(buyer || remo) && <label>Searches (comma-separated; blank = the type's defaults)<input value={searches} onChange={(e) => setSearches(e.target.value)} placeholder={buyer ? 'LLC1, CON29, DRAINAGE_WATER, ENVIRONMENTAL' : 'none by default'} /></label>}
      </div>
      <button className="ep-btn primary" disabled={busy} onClick={() => {
        const body: Record<string, unknown> = { type: 'enrol', transactionType: type, hasLender: buyer || remo ? hasLender : false, hasExistingMortgage: seller || remo || toe || (deed && DEED_JOBS[job].consent) ? hasExistingMortgage : false, parties: buyer || toe || deed ? parties : 1 };
        if (deed) body.deedJob = job;
        if (toe || (deed && DEED_JOBS[job].pays)) body.considerationPennies = Math.round((Number(consideration) || 0) * 100);
        if (shapes.length && (buyer || seller || toe)) body.shapes = shapes;
        const partyNames = names.split(',').map((x) => x.trim()).filter(Boolean);
        if (partyNames.length) body.partyNames = partyNames;
        const split = (v: string) => v.split(',').map((x) => x.trim()).filter(Boolean);
        if (split(attorneys).length) body.attorneys = split(attorneys);
        if (buyer && shapes.includes('company_buyer') && split(officers).length) body.officers = split(officers);
        if (split(executors).length) body.executors = split(executors);
        if (buyer && split(occupiers).length) body.occupiers = split(occupiers);
        if (buyer && (ftb || additional || nonRes || mixedUse || Number(linked) > 0)) body.sdlt = { firstTimeBuyer: ftb, additionalProperty: additional, nonUkResident: nonRes, mixedUse, linkedConsiderationPennies: Number(linked) > 0 ? Math.round(Number(linked) * 100) : null };
        const list = searches.split(',').map((x) => x.trim().toUpperCase()).filter(Boolean);
        if (list.length) body.requiredSearches = list;
        void cmd(body);
      }}>Enrol as {TRANSACTION_LABEL[type].toLowerCase()}</button>
      {err && <div className="ep-err">{err}</div>}
    </div>
  );
}

const PAYER: Record<string, string> = { client: 'Client', lender: 'Lender', isa_provider: 'ISA Manager', buyer_solicitor: "Buyer's Solicitor", incoming_owner: 'Incoming Owner' };

type WorkPanelProps = { matterId: string; api: Api; view: EngineView; busy: boolean; err: string | null; cmd: Cmd; onChanged?: () => void; notice?: Notice; section?: 'flow' | 'tasks' | 'step' | 'todo' | 'wait'; /** section 'step': the one due step whose action to show (the Tasks list opens it in place); section 'wait': the wait, as `key:subject`. */ stepKey?: string };
/** Remounted when the case is enrolled: the enrol form returns before the panel's own hooks. */
/**
 * Bank details recorded where they are needed (a payment or a funds request on the Tasks list), not only in the
 * case's Bank Details section. Recording them raises the out-of-band verification, which is its own task; until
 * that is done the step says so.
 */
function InlineBankDetails({ kind, label, details, busy, cmd }: { kind: string; label: string; details: EngineState['bankDetails']; busy: boolean; cmd: (body: Record<string, unknown>) => Promise<boolean | void> }) {
  const [f, setF] = useState({ accountName: '', sortCode: '', accountNumber: '', firmName: '' });
  const waiting = Object.values(details ?? {}).filter((b) => b.payeeKind === kind && b.status === 'unverified');
  if (waiting.length) return <span className="ep-note">{label}: Not Yet Verified By Phone</span>;
  const ready = f.accountName.trim() && /^\d{6}$/.test(f.sortCode) && /^\d{8}$/.test(f.accountNumber);
  return (
    <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
      <b style={{ fontSize: 12.5, flex: '1 0 100%' }}>{label}</b>
      <input className="ep-input" placeholder="Account Name" value={f.accountName} onChange={(e) => setF({ ...f, accountName: e.target.value })} style={{ minWidth: 200 }} />
      <input className="ep-input" placeholder="Sort Code (6 Digits)" inputMode="numeric" value={f.sortCode} onChange={(e) => setF({ ...f, sortCode: e.target.value.replace(/\D/g, '').slice(0, 6) })} style={{ width: 150 }} />
      <input className="ep-input" placeholder="Account No. (8 Digits)" inputMode="numeric" value={f.accountNumber} onChange={(e) => setF({ ...f, accountNumber: e.target.value.replace(/\D/g, '').slice(0, 8) })} style={{ width: 170 }} />
      <BusyButton disabled={busy || !ready} busyLabel="Recording…" doneLabel="Recorded" onClick={async () => (await cmd({ type: 'record_bank_details', payeeKind: kind, payeeRef: null, details: { sortCode: f.sortCode, accountNumber: f.accountNumber, accountName: f.accountName.trim(), firmName: f.firmName || null }, sourceChannel: 'email' })) !== false}>Record Bank Details</BusyButton>
    </span>
  );
}

/** The firm orders its searches in its case system on this case: where a search ordered outside CONVEYi was ordered. */
const CASE_SYSTEMS = ['InTouch', 'Clio', 'Actionstep', 'LEAP'];
const inCaseSystem = (s: unknown): string | null => Object.values((s as { searches?: Record<string, { provider?: string | null }> }).searches ?? {}).map((x) => x.provider ?? '').find((p) => CASE_SYSTEMS.includes(p)) ?? null;
/** The firm has ticked the step in its own system, or its paper (the SDLT5) is filed: it is done, and what is left is the record. */
const doneElsewhere = (s: unknown, step: string): boolean => Object.values((s as { caseTicks?: Record<string, { step: string | null }> }).caseTicks ?? {}).some((t) => t.step === step);
const orderedIn = (s: unknown): string => { const p = inCaseSystem(s); return p ? `Ordered In ${p}` : 'Ordered Elsewhere'; };

export function WorkPanel(props: WorkPanelProps) { return <WorkPanelBody key={props.view.state.enrolled ? 'enrolled' : 'enrol'} {...props} />; }

function WorkPanelBody({ matterId, api, view, busy, err, cmd, onChanged, notice, section = 'flow', stepKey }: WorkPanelProps) {
  // Tasks dismissed here: hidden at once, listed under Dismissed (restorable).
  const [goneSteps, setGoneSteps] = useState<Set<string>>(new Set());
  // The steps to do, kept still: one that is done says so where it was (docs/spec/ui.md).
  const dues = useSteadyList({ fresh: (view.due ?? []).filter((d) => d.stillNeeded || !goneSteps.has(d.key)), view: matterId, keyOf: (d) => d.key, said: () => 'Done' });
  const waits = useSteadyList({ fresh: (view.state.waits ?? []).filter((w) => !w.closedAt && !w.unasked), view: matterId, keyOf: (w) => `${w.key}:${w.subject}`, said: () => 'Closed' });
  const sawIssues = useRef(false);
  if (Object.values(view.state.issues ?? {}).some((i) => i.status === 'open' || i.status === 'negotiating')) sawIssues.current = true;
  const [disTick, setDisTick] = useState(0);
  const [restoreTick, setRestoreTick] = useState(0);
  const [disErr, setDisErr] = useState<string | null>(null);
  const dismissStep = async (key: string, title: string) => {
    setGoneSteps((cur) => new Set(cur).add(key));
    setDisErr(null);
    try { await dismissTask(api, matterId, `step:${key}`, title); setDisTick((n) => n + 1); onChanged?.(); }
    catch (e: unknown) { setGoneSteps((cur) => { const n = new Set(cur); n.delete(key); return n; }); setDisErr(e instanceof Error ? e.message : 'Could not dismiss it.'); }
  };
  // What a step's upload did: read as what the step needs, or filed but read as something else (the step stays, and says why).
  const [upMsg, setUpMsg] = useState<Record<string, UploadOutcome>>({});
  // A chase sent by hand shows as sent on its button for 20 seconds.
  const [chaseSent, setChaseSent] = useState<Record<string, number>>({});
  const [chasing, setChasing] = useState<string | null>(null);
  const [chaseFailed, setChaseFailed] = useState<string | null>(null);
  useEffect(() => {
    const live = Object.values(chaseSent);
    if (!live.length) return;
    const t = setTimeout(() => setChaseSent((m) => Object.fromEntries(Object.entries(m).filter(([, at]) => Date.now() - at < 20_000))), Math.max(0, Math.min(...live) + 20_000 - Date.now()));
    return () => clearTimeout(t);
  }, [chaseSent]);
  const [pofNote, setPofNote] = useState('');
  const [pofQuestion, setPofQuestion] = useState('');
  const [enquiry, setEnquiry] = useState({ id: '', subject: '' });
  const [inbound, setInbound] = useState('');
  const [replySel, setReplySel] = useState<Record<string, boolean>>({});
  const [completionDate, setCompletionDate] = useState('');
  // Who we would pay: the seller's solicitor on a purchase, the landlord's (or other owner's) on a deed or transfer; on a sale the lender (the redemption) or the client (the proceeds).
  const ourSide = view.profile?.side ?? 'buyer';
  const theirJob = deedJob(view.state.deedJob);
  const theirSolicitor = ourSide === 'buyer' ? "Seller's Solicitor" : ourSide === 'seller' ? null : theirJob ? (theirJob.other === 'seller_solicitor' ? asHeading(theirJob.otherWord) : null) : view.state.transactionType === 'transfer_of_equity' ? "Other Owner's Solicitor" : null;
  const payees = (theirSolicitor ? [['seller_solicitor', theirSolicitor]] : []).concat([['firm_client_account', 'Our Client Account'], ['client', 'Client'], ['lender', 'Lender'], ['estate_agent', 'Estate Agent'], ['hmrc', 'HMRC (Stamp Duty)'], ['other', 'Other']]) as Array<[string, string]>;
  const [bd, setBd] = useState({ payeeKind: ourSide === 'seller' ? (view.state.hasExistingMortgage ? 'lender' : 'client') : ourSide === 'owner' ? 'lender' : 'seller_solicitor', payeeRef: '', accountName: '', sortCode: '', accountNumber: '', firmName: '', sourceChannel: 'email' });
  const [payFrom, setPayFrom] = useState<Record<string, string>>({});
  const [payAmount, setPayAmount] = useState<Record<string, string>>({});
  const [openLane, setOpenLane] = useState<string | null | undefined>(undefined);
  // The lane whose button was last pressed: the outcome of that press is shown there, not
  // at the foot of the page. Any click inside a lane (capture phase) sets it.
  const [activeLane, setActiveLane] = useState<string | null>(null);
  const noticeFor = (id: string): Notice => (activeLane === id ? (notice ?? (err ? { kind: 'err', text: err, at: 0 } : null)) : null);
  const s = view.state;
  if (!s.enrolled) return <EnrolForm busy={busy} cmd={cmd} err={err} />;

  const p: ProfileView = view.profile ?? { type: (s.transactionType ?? 'freehold_purchase') as TransactionType, label: 'Freehold purchase', side: 'buyer', tenure: 'freehold', hasExchange: true, stages: ['instruction', 'pre_contract', 'contract_review', 'pre_exchange', 'exchanged', 'pre_completion', 'completed', 'post_completion'], stageLabels: {}, workstreams: [], subflows: [], defaultSearches: [], counterparty: '', fundsFrom: ['lender', 'client'], registration: 'ap1', note: '', lifecycle: [], gates: ['exchange', 'completion', 'registration', 'close'] };
  const has = (ws: string) => p.workstreams.includes(ws);
  const buyer = p.side === 'buyer';
  const seller = p.side === 'seller';
  const remo = p.type === 'remortgage';
  const toe = p.type === 'transfer_of_equity';
  const job = deedJob(s.deedJob);
  const leasehold = p.tenure === 'leasehold';
  const atLeast = (st: string) => p.stages.indexOf(s.stage) >= p.stages.indexOf(st);
  const openWaits = view.waits;
  // Requests not sent yet are on the To Do list, not waited for.
  const asked = openWaits.filter((w) => !w.unasked);
  const completed = !!s.completion.confirmedAt;
  const exchanged = !!s.exchange.exchangedAt;
  const closed = !!s.closedAt;
  const deeds = s.deeds ?? { mortgageDeedAt: null, certificateOfTitleAt: null, transferDeedAt: null, deedOfTrustAt: null };
  const parties = s.parties ?? 1;
  const tic = (s.clientDecisions?.ownership_basis?.decision ?? '').startsWith('tenants_in_common');
  const verified = (kind: string) => Object.values(s.bankDetails).filter((b) => b.payeeKind === kind && b.status === 'verified');
  const paidTo = (kind: string, purpose?: string) => s.payments.some((x) => x.payeeKind === kind && (!purpose || x.purpose === purpose));
  // On a deed of its own the other solicitor is the landlord's, the housing provider's, the neighbour's.
  const payeeOwner = (kind: string): string => ({ lender: "Lender's", seller_solicitor: `${s.deedJob && deedJob(s.deedJob) ? asHeading(deedJob(s.deedJob)!.otherWord) : "Seller's Solicitor"}'s`, hmrc: 'HMRC', client: "Client's", estate_agent: "Estate Agent's" } as Record<string, string>)[kind] ?? titleCase(pretty(kind));
  const authorise = (kind: string, purpose: 'completion_monies' | 'deposit' | 'other', label: string, amountPennies?: number | null) => {
    const list = verified(kind);
    if (!list.length) return <InlineBankDetails kind={kind} label={`${payeeOwner(kind)} Bank Details`} details={s.bankDetails} busy={busy} cmd={cmd} />;
    const known = amountPennies ?? (buyer && purpose === 'deposit' ? s.deposit?.contractPennies : buyer && purpose === 'completion_monies' ? completionBalance(s) : null) ?? null;
    const typed = payAmount[`${kind}:${purpose}`] ?? (known != null ? (known / 100).toFixed(2) : '');
    const due = kind === 'hmrc' ? (s.completion.confirmedAt ? fmtDay(new Date(Date.parse(s.completion.confirmedAt) + 14 * 86_400_000).toISOString()) : null)
      : purpose === 'deposit' ? (s.exchange.exchangedAt ? `${fmtDay(s.exchange.exchangedAt)}, On Exchange` : null)
      : purpose === 'completion_monies' || (kind === 'lender' && !s.completion.confirmedAt) ? (s.exchange.completionDate ? `${fmtDay(s.exchange.completionDate)}, By 2pm` : null) : null;
    return (
      <PaymentInstruction
        title={label}
        accounts={list}
        accountId={payFrom[kind] ?? list[0].id}
        onAccount={(id) => setPayFrom({ ...payFrom, [kind]: id })}
        amount={typed}
        onAmount={(v) => setPayAmount({ ...payAmount, [`${kind}:${purpose}`]: v })}
        working={purpose === 'completion_monies' && known != null ? completionWorking(s) : null}
        reference={view.matter?.matterRef ?? null}
        by={due}
        note={purpose === 'completion_monies' ? 'Authorises accounts to send it. The CHAPS reference is recorded next.' : 'Authorises accounts to send it from the bank.'}
        busy={busy}
        onAuthorise={(pennies) => cmd({ type: 'payment_authorised', payeeKind: kind, bankDetailsId: payFrom[kind] ?? list[0].id, purpose, amountPennies: pennies })}
      />
    );
  };
  // A contracted milestone opens its completion sheet in the lane; the sheet gathers the
  // evidence the contract asks for and records the command with it.
  const contracts = view.contracts ?? {};
  const [sheet, setSheet] = useState<{ laneId: string; type: string; extra: Record<string, unknown> } | null>(null);
  const [quick, setQuick] = useState<QuickFormSpec | null>(null);
  const form = (spec: QuickFormSpec) => setQuick({ ...spec, run: async (v) => { await spec.run(v); setQuick(null); } });
  const opt = (pairs: Array<[string, string]>) => pairs.map(([value, label]) => ({ value, label }));
  const [docs, setDocs] = useState<CaseDocument[] | null>(null);
  // The documents (with what the engine read of each) feed the Document Review steps and the completion sheets; refreshed whenever the log moves.
  useEffect(() => {
    let live = true;
    api<{ documents: CaseDocument[] }>(`/matters/${matterId}/engine/documents`).then((r) => { if (live) setDocs(r.documents); }).catch(() => { if (live) setDocs([]); });
    return () => { live = false; };
  }, [api, matterId, view.state.stage, view.pendingDecisions.length, view.blockers.length]);
  const openSheet = (laneId: string, type: string, extra: Record<string, unknown>) => setSheet({ laneId, type, extra });
  const inPlace = section === 'step' || section === 'wait';
  const rendered = useRef<Array<{ laneId: string; type: string; extra: Record<string, unknown>; form: boolean; primary?: boolean }>>([]);
  // Only the shown step's own buttons count (the lanes build theirs too, on every render).
  const capturing = useRef(false);
  const capture = (f: () => ReactNode): ReactNode => { rendered.current = []; capturing.current = true; try { return f(); } finally { capturing.current = false; } };
  const autoOpened = useRef(false);
  useEffect(() => {
    if (!inPlace || autoOpened.current) return;
    const acts = rendered.current;
    // Several ways to do it (the return filed, or none due): the row's own one opens, the others stay beside it.
    if (acts[0]?.form && (acts.length === 1 || (acts[0].primary && !acts.slice(1).some((a) => a.primary)))) { autoOpened.current = true; openSheet(acts[0].laneId, acts[0].type, acts[0].extra); }
  });
  const act = (laneId: string, type: string, label: string, extra: Record<string, unknown> = {}, opts: { primary?: boolean; disabled?: boolean; title?: string; /** The other way, beside the step's own screen: never opened in its place. */ aside?: boolean } = {}) => {
    const c: CompletionContract | undefined = contracts[type];
    // Opened from the Tasks list: a step that is one form opens straight onto it (the row's button already said what it is).
    if (capturing.current && !opts.disabled && !opts.aside) rendered.current.push({ laneId, type, extra, form: !!c, primary: !!opts.primary });
    return (
      c
        ? <button className={`ep-btn${opts.primary ? ' primary' : ''}`} disabled={busy || opts.disabled} title={opts.title ?? c?.effect} onClick={() => openSheet(laneId, type, extra)}>{label}</button>
        : <BusyButton className={`ep-btn${opts.primary ? ' primary' : ''}`} disabled={busy || opts.disabled} title={opts.title} doneLabel="Recorded" onClick={() => cmd({ type, ...extra })}>{label}</BusyButton>
    );
  };
  // Read a filed report again from scratch (new questions, or a bad first read).
  const [rereading, setRereading] = useState<string | null>(null);
  const [rereadNote, setRereadNote] = useState<string | null>(null);
  /** A report being read again: its document, the reading it had before, and when it started. Cleared when a new reading lands. */
  const [readingNow, setReadingNow] = useState<{ documentId: string; before: string | null; since: number } | null>(null);
  const [readChoice, setReadChoice] = useState<string | null>(null);
  const [recoBusy, setRecoBusy] = useState(false);
  const sendRecommendations = async (documentId: string) => {
    setRecoBusy(true); setRereadNote(null);
    try { await api(`/documents/${documentId}/recommendations`, { method: 'POST', body: '{}' }); setRereadNote('Recommendations drafted: they are in Tasks.'); onChanged?.(); }
    catch (e: unknown) { setRereadNote(e instanceof Error ? e.message : 'Could not draft the recommendations.'); }
    finally { setRecoBusy(false); }
  };
  const readAgain = async (documentId: string, before: string | null, replaceTasks = false) => {
    setRereading(documentId); setRereadNote(null); setReadChoice(null);
    try {
      await api(`/documents/${documentId}/read-again`, { method: 'POST', body: JSON.stringify({ replaceTasks }) });
      setReadingNow({ documentId, before, since: Date.now() });
      // A long report takes a minute or two: look again until the new reading lands.
      for (const ms of [20_000, 40_000, 60_000, 90_000, 120_000, 180_000, 240_000]) setTimeout(() => onChanged?.(), ms);
    } catch (e: unknown) { setRereadNote(e instanceof Error ? e.message : 'Could not read it again.'); }
    finally { setRereading(null); }
  };
  const [packBusy, setPackBusy] = useState(false);
  const [packNote, setPackNote] = useState<string | null>(null);
  const sendPack = async () => {
    setPackBusy(true); setPackNote(null);
    try { await api(`/matters/${matterId}/signing/pack`, { method: 'POST', body: '{}' }); setPackNote('Sent'); onChanged?.(); }
    catch (e: unknown) { setPackNote(e instanceof Error ? e.message : 'Could not send the pack.'); }
    finally { setPackBusy(false); }
  };
  useEffect(() => {
    if (!sheet) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) setSheet(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sheet, busy]);
  const lastSurvey = (s.survey?.reports ?? []).filter((r) => !r.forIssueId).slice(-1)[0];
  const readDialog = readChoice ? (
    <div className="ep-veil" onMouseDown={(e) => { if (e.target === e.currentTarget) setReadChoice(null); }}>
      <div className="rd" role="dialog" aria-label="Read the survey again">
        <style>{READ_DIALOG_CSS}</style>
        <div className="rd-h">Read the Survey Again</div>
        <button className="rd-opt" disabled={busy} onClick={() => void readAgain(readChoice, lastSurvey?.receivedAt ?? null, false)}>
          <b>Just Read Again</b><span>Refresh what was read. Tasks stay as they are.</span>
        </button>
        <button className="rd-opt primary" disabled={busy} onClick={() => void readAgain(readChoice, lastSurvey?.receivedAt ?? null, true)}>
          <b>Read Again and Replace Tasks</b><span>Withdraw the pending survey tasks and draft a new letter and enquiries from the new reading.</span>
        </button>
        {lastSurvey && !lastSurvey.unread && (
          <button className="rd-opt" disabled={busy || recoBusy} onClick={() => { const id = readChoice; setReadChoice(null); void sendRecommendations(id); }}>
            <b>Send Recommendations</b><span>Keep this reading; draft a new letter and enquiries from it, replacing pending ones.</span>
          </button>
        )}
        <div className="rd-a"><button className="ep-btn" onClick={() => setReadChoice(null)}>Cancel</button></div>
      </div>
    </div>
  ) : null;
  // What a step waiting on us records, and the form it opens: the same as the flowchart's own.
  // The figure to ask for, from what the file already says: the client's balance from the statement, the advance from the offer.
  const askFor = (role: string): number | undefined => (role === 'lender' ? (s.mortgage.facts as { amountPennies?: number } | null)?.amountPennies : role === 'client' ? (s.money?.statementBalancePennies != null ? Math.abs(s.money.statementBalancePennies) : undefined) : undefined) ?? undefined;
  // Joint clients each authorise exchange themselves (parties.md 2.7): one button per client still to say so.
  const authorityAction = (): ReactNode => ((s.partyNames?.length ?? 0) > 1
    ? <>{s.partyNames!.filter((n) => s.authorityByParty?.[n] !== 'authorised').map((n) => <span key={n}>{act('exchange', 'client_decision_recorded', `${n.split(' ')[0]} Authorised`, { subject: 'exchange_authority', decision: 'authorised', party: n })}</span>)}</>
    : act('exchange', 'client_decision_recorded', 'Client Authorised', { subject: 'exchange_authority', decision: 'authorised' }));
  // The declaration's shares, from what each co-owner put in (co-owners.ts), filled in for the person to check.
  const deedShares = s.coOwnership?.shares?.length ? s.coOwnership.shares.map((x) => `${x.party} ${(x.shareBp / 100).toFixed(x.shareBp % 100 ? 2 : 0)}%`).join(', ') : undefined;
  const WAIT_RECORD: Record<string, string> = { id_check: 'ID And AML Check', proof_of_funds: 'Source Of Funds', property_forms: 'Property Forms', management_pack: 'Management Pack', mortgage_offer: 'Mortgage Offer', search: 'Search Result', enquiry: 'Enquiry' };
  const dueAction = (key: string): ReactNode => {
    // A send that carries a form or a document (the proof-of-funds form, the report on title, a held-back pack): previewed before it goes.
    const ds = directStep(key);
    if (ds && sendPlan(s as never, { step: key })) return <>{key === 'client_terms' && act('id_aml', 'terms_agreed', 'Already Agreed', {}, { aside: true })}{key === 'draft_transfer' && act('exchange', 'draft_transfer_sent', 'Already Sent', {}, { aside: true })}{key === 'contract_pack' && act('exchange', 'contract_pack_sent', 'Already Sent', {}, { aside: true })}<PreviewSend api={api} matterId={matterId} target={{ step: key }} sendLabel={ds.label} disabled={busy} onSend={async () => { await api(`/matters/${matterId}/engine`, { method: 'POST', body: JSON.stringify(ds.body) }); onChanged?.(); return true; }} /></>;
    const unreplied = Object.values(s.inboundEnquiries ?? {}).filter((q) => !q.repliedAt).map((q) => q.id);
    if (key.startsWith('funds_cleared:')) return <BusyButton className="ep-btn primary" busyLabel="Recording…" doneLabel="Cleared" disabled={busy} onClick={() => cmd({ type: 'funds_cleared', receiptId: key.slice('funds_cleared:'.length) })}>Record Cleared</BusyButton>;
    if (key.startsWith('shortfall_request:')) return act('completion', 'funds_requested', 'Ask The Client', { fromRole: 'client', amountPennies: Number(key.slice('shortfall_request:'.length)) }, { primary: true });
    if (key.startsWith('charge_statement:')) return act('redemption', 'charge_statement_received', 'Record Figure', { chargeId: key.slice('charge_statement:'.length) }, { primary: true });
    if (key.startsWith('charge_redeemed:')) return act('redemption', 'charge_redeemed', 'Record Paid Off', { chargeId: key.slice('charge_redeemed:'.length), amountPennies: (s.otherCharges ?? []).find((c) => c.id === key.slice('charge_redeemed:'.length))?.redemptionPennies ?? undefined }, { primary: true });
    if (key === 'deposit_again' && ds) return <>{act('exchange', 'deposit_received', 'Record Received', {}, { aside: true })}<BusyButton className="ep-btn primary" busyLabel={ds.busy} doneLabel={ds.done} disabled={busy} onClick={() => cmd(ds.body)}>{ds.label}</BusyButton></>;
    if (key === 'deposit_in') return act('exchange', 'deposit_received', 'Record Received', {}, { primary: true });
    if (key === 'abortive_bill') return <>{act('completion', 'final_bill_delivered', 'Record Bill', {}, { primary: true })}<BusyButton className="ep-btn" busyLabel="Recording…" doneLabel="Recorded" disabled={busy} onClick={() => cmd({ type: 'final_bill_delivered', amountPennies: 0 })}>No Bill</BusyButton></>;
    if (key === 'held_money') return <>{act('completion', 'client_money_reviewed', 'Record Why', {}, { primary: true })}<BusyButton className="ep-btn" busyLabel="Recording…" doneLabel="Recorded" disabled={busy} onClick={() => cmd({ type: 'return_client_money' })}>Return It</BusyButton></>;
    if (key.startsWith('destroy_records:')) { const what = key.slice('destroy_records:'.length); return <>{act('registration', 'records_destroyed', 'Record Destroyed', { what }, { primary: true })}{act('registration', 'records_kept_longer', 'Keep Longer', { what })}</>; }
    const paper = (which: string, other: React.ReactNode) => <PaperForm key={which} api={api} matterId={matterId} paper={which} busy={busy} onSubmit={(body) => cmd(body)} other={other} />;
    if (key === 'final_bill' && doneElsewhere(s, 'final_bill')) return act('registration', 'final_bill_delivered', 'Record Sent', {}, { primary: true });
    if (key === 'final_bill') return paper('final_bill', act('registration', 'final_bill_delivered', 'Already Sent', {}, { aside: true }));
    if (key === 'draft_contract') return paper('sale_contract', null);
    if (key === 'lender_panel') return act('mortgage', 'lender_panel_checked', 'Record Panel Check', {}, { primary: true });
    if (key.startsWith('lender_chase:')) { const x = (s as unknown as { lenderSubmissions?: Record<string, Submission> }).lenderSubmissions?.[key.slice('lender_chase:'.length)]; return x ? <LenderSubmission x={x} chase busy={busy} onSubmit={(body) => cmd(body)} /> : null; }
    if (key === 'completion_payment_sent') return act('completion', 'completion_payment_sent', 'Record Sent', {}, { primary: true });
    if (key === 'confirm_placement') return <PlacementForm s={s} busy={busy} onSubmit={(body) => cmd(body)} />;
    if (key === 'trust_deed') return <TrustDeedForm api={api} matterId={matterId} state={s} busy={busy} onSubmit={(body) => cmd(body)} />;
    if (key === 'lender_instructions') return act('mortgage', 'lender_instructions_received', 'File Mortgage Deed', {}, { primary: true });
    if (key === 'bankruptcy_search_result') return <>{act('pre_completion_checks', 'bankruptcy_search_clear', 'Record Clear', {}, { primary: true })}{act('pre_completion_checks', 'bankruptcy_search_entry', 'Record An Entry')}</>;
    if (key === 'priority_search_result') return act('pre_completion_checks', 'priority_search_made', 'Record Result', {}, { primary: true });
    if (key === 'register_check') return act('registration', 'register_checked', 'Record Checked', {}, { primary: true });
    if (key.startsWith('requisition_extend:')) return act('registration', 'requisition_extended', 'Record More Time', { requisitionEventId: key.slice('requisition_extend:'.length) });
    if (key === 'sdlt_facts') return act('exchange', 'record_sdlt_facts', 'Record Answers', {}, { primary: true });
    if (key === 'cgt_facts') return act('exchange', 'record_cgt_facts', 'Record Answers', {}, { primary: true });
    if (key === 'longstop_date') return act('exchange', 'longstop_date_recorded', 'Record Date', {}, { primary: true });
    if (key === 'auction_result') return act('exchange', 'auction_result', 'Record Result', {}, { primary: true });
    if (key === 'completion_notice') return act('completion', 'change_completion_date', 'Record Date', { reason: "The developer's notice of completion" }, { primary: true });
    const letter = (other: React.ReactNode) => <LetterForm key={key} api={api} matterId={matterId} step={key} docs={docs} busy={busy} onSend={(body) => cmd(body)} other={other} />;
    if (key === 'undertaking') return letter(act('redemption', 'undertaking_given', 'Already Given', { to: "The buyer's solicitor" }, { aside: true }));
    if (key === 'signed_contract_out') return letter(act('exchange', 'signed_contract_sent', 'Already Sent', {}, { aside: true }));
    if (key === 'transfer_out') return letter(act('completion', 'transfer_sent', 'Already Sent', {}, { aside: true }));
    if (key.startsWith('lender_submission:')) { const x = (s as unknown as { lenderSubmissions?: Record<string, Submission> }).lenderSubmissions?.[key.slice('lender_submission:'.length)]; return x ? <LenderSubmission x={x} busy={busy} onSubmit={(body) => cmd(body)} /> : null; }
    if (key === 'advance_return') return <>{act('completion', 'advance_returned', 'Record Returned', {}, { primary: true })}{act('completion', 'advance_held', 'Lender Agrees To Hold')}</>;
    if (key === 'completion_information_reply') return letter(act('completion', 'completion_information_replied', 'Already Sent', {}, { aside: true }));
    if (key === 'transfer_approve') return letter(act('exchange', 'draft_transfer_approved', 'Already Approved', {}, { aside: true }));
    if (key === 'deposit_payment') return authorise('seller_solicitor', 'deposit', 'Deposit Payment', s.deposit.amountPennies ?? s.deposit.contractPennies);
    if (key === 'block_insurance') return act('pre_completion_checks', 'buildings_insurance_confirmed', 'Record Checked', {}, { primary: true });
    // A deed back signed: its own record form (every signatory, witnessed, the original held; the scan attached).
    if (key.startsWith('signed_deed:')) {
      const deed = key.slice('signed_deed:'.length);
      const CMD: Record<string, string> = { contract: 'signed_contract_held', transfer: 'transfer_deed_executed', mortgage_deed: 'mortgage_deed_executed', deed_of_trust: 'deed_of_trust_executed' };
      const LABEL: Record<string, string> = { contract: 'Record Signed Contract', transfer: 'Record Signed TR1', mortgage_deed: 'Record Signed Mortgage Deed', deed_of_trust: 'Record Signed Declaration' };
      const extra: Record<string, unknown> = deed === 'transfer' ? { witnessed: true, parties: s.partyNames?.length ? s.partyNames : undefined } : deed === 'mortgage_deed' ? { witnessed: true } : deed === 'deed_of_trust' ? { parties: s.partyNames, shares: deedShares } : {};
      return CMD[deed] ? act('signing', CMD[deed], LABEL[deed], extra, { primary: true }) : null;
    }
    if (key === 'undertaking_discharge') return <BusyButton className="ep-btn primary" busyLabel="Sending…" doneLabel="Sent" disabled={busy} onClick={() => cmd({ type: 'undertaking_discharged' })}>Send</BusyButton>;
    if (key.startsWith('refund:')) return act('completion', 'refund_paid', 'Record Sent', { refundId: key.slice('refund:'.length) }, { primary: true });
    // In, by the firm's own case system: its paper filed (and read), or the step recorded with what it asks for.
    if (key.startsWith('arrived:')) {
      const [, kind, ...rest] = key.split(':'), subject = rest.join(':'), wa = WAIT_ACTIONS[kind];
      const byHand: Record<string, string> = { id_check: 'id_check', proof_of_funds: 'proof_of_funds', property_forms: 'property_forms', management_pack: 'management_pack', mortgage_offer: 'mortgage', contract_pack: '', search: `search:${subject}`, enquiry: `enquiry:${subject}` };
      const step = byHand[kind];
      return <>
        {wa?.upload && <UploadButton label={wa.label} onFiles={async (files, progress) => {
          setUpMsg((m) => { const n = { ...m }; delete n[key]; return n; });
          try { const out = await uploadFor(api, matterId, { ...wa.upload!, routing: wa.upload!.routing?.(subject) }, files, progress); setUpMsg((m) => ({ ...m, [key]: out })); onChanged?.(); return out.ok; }
          catch (e: unknown) { setUpMsg((m) => ({ ...m, [key]: { ok: false, text: e instanceof Error ? e.message : 'The upload failed.' } })); return false; }
        }} />}
        {step ? <MarkComplete key={`mc-${step}`} matterId={matterId} api={api} step={step} label={WAIT_RECORD[kind] ?? 'Step'} busy={busy} cmd={cmd} lender={step === 'mortgage' ? s.mortgage.facts?.lender ?? null : null} /> : waitConfirm(kind, subject)}
      </>;
    }
    switch (key) {
      case 'official_copies': return <RegistryForm api={api} matterId={matterId} kind="official_copies" busy={busy} onDone={() => onChanged?.()} other={<UploadButton label={STEP_UPLOADS.official_copies.label} onFiles={async (files, progress) => {
        setUpMsg((m) => { const n = { ...m }; delete n[key]; return n; });
        try { const out = await uploadForStep(api, matterId, key, files, progress); setUpMsg((m) => ({ ...m, [key]: out })); onChanged?.(); return out.ok; }
        catch (e: unknown) { setUpMsg((m) => ({ ...m, [key]: { ok: false, text: e instanceof Error ? e.message : 'The upload failed.' } })); return false; }
      }} />} />;
      case 'contract_pack': return act('exchange', 'contract_pack_sent', 'Record Sent', {}, { primary: true });
      case 'management_pack_sale': return act('leasehold', 'management_pack_requested', 'Request The Pack', {}, { primary: true });
      case 'contract_approved_sale': return act('exchange', 'contract_approved', 'Record Approved', {}, { primary: true });
      case 'report_on_title_redraft': return <BusyButton busyLabel="Drafting…" doneLabel="Drafted" disabled={busy} onClick={() => cmd({ type: 'draft_report_on_title' })}>Draft Again</BusyButton>;
      case 'report_on_title_send': return <BusyButton busyLabel="Sending…" doneLabel="Sent" disabled={busy} onClick={() => cmd({ type: 'send_report_on_title' })}>Send To Client</BusyButton>;
      case 'proof_of_funds_followup':
      case 'proof_of_funds_request': return <BusyButton busyLabel="Sending…" doneLabel="Sent" disabled={busy} onClick={() => cmd({ type: 'request_proof_of_funds' })}>Send The Form</BusyButton>;
      case 'contract_approve': return act('exchange', 'contract_approved', 'Approve Contract', {}, { primary: true });
      case 'buyer_enquiries': return letter(act('enquiries', 'enquiry_replies_sent', 'Already Sent', { enquiryIds: unreplied }, { aside: true }));
      case 'exchange': return act('exchange', 'contracts_exchanged', 'Contracts Exchanged', {}, { primary: true });
      case 'completion_statement': return <StatementForm api={api} matterId={matterId} busy={busy} onSubmit={(body) => cmd(body)} other={act('exchange', 'completion_statement_generated', 'Already Sent', {}, { aside: true })} />;
      case 'certificate_of_title': {
        const k = s as unknown as { lenderInstructions?: { certificateVia?: string | null } | null; lenderRequirements?: { dealing?: { certificateVia?: string | null } | null } | null };
        return (k.lenderInstructions?.certificateVia ?? k.lenderRequirements?.dealing?.certificateVia) === 'email' ? letter(act('pre_completion_checks', 'certificate_of_title_sent', 'Already Sent', {}, { aside: true })) : act('pre_completion_checks', 'certificate_of_title_sent', 'Record Submitted', {}, { primary: true });
      }
      case 'bankruptcy_search': return <RegistryForm api={api} matterId={matterId} kind="k16" busy={busy} onDone={() => onChanged?.()} other={<>{act('pre_completion_checks', 'order_completion_search', orderedIn(s), { search: 'k16', ...(inCaseSystem(s) ? { via: 'case_system' } : {}) }, { aside: true })}{act('pre_completion_checks', 'bankruptcy_search_clear', 'Result Already Back: Clear', {}, { aside: true })}{act('pre_completion_checks', 'bankruptcy_search_entry', 'Result Already Back: Entry', {}, { aside: true })}</>} />;
      case 'priority_search': return <RegistryForm api={api} matterId={matterId} kind="os1" busy={busy} onDone={() => onChanged?.()} other={<>{act('pre_completion_checks', 'order_completion_search', orderedIn(s), { search: 'os1', ...(inCaseSystem(s) ? { via: 'case_system' } : {}) }, { aside: true })}{act('pre_completion_checks', 'priority_search_made', 'Result Already Back', {}, { aside: true })}</>} />;
      case 'funds_request': {
        // The client's money (and an ISA bonus): the lender's advance is asked for by the certificate of title.
        const asked = (f: string) => (s.waits ?? []).some((w: { key: string; subject: string }) => w.key === 'funds' && w.subject === f);
        return <>{[...p.fundsFrom, ...(s.shapes ?? []).map((sh: string) => (sh === 'lifetime_isa' || sh === 'help_to_buy_isa' ? 'isa_provider' : null)).filter(Boolean)].filter((f, i, all) => (f === 'client' || f === 'isa_provider') && all.indexOf(f) === i && !asked(f as string)).map((f) => <span key={f as string}>{act('completion', 'funds_requested', f === 'client' ? 'Request From The Client' : 'Request The ISA Bonus', { fromRole: f, amountPennies: askFor(f as string) }, { primary: true })}</span>)}</>;
      }
      case 'completion_monies': return act('completion', 'funds_received', 'Record Received', { fromRole: 'buyer_solicitor' }, { primary: true });
      case 'consideration': return act('completion', 'funds_received', 'Record Received', { fromRole: 'incoming_owner' }, { primary: true });
      case 'completion_payment': return authorise('seller_solicitor', 'completion_monies', 'Completion Payment');
      case 'redemption_payment': return authorise('lender', 'other', 'Mortgage Redemption Payment', s.redemption?.redemptionPennies);
      case 'completion': return act('completion', 'completion_confirmed', 'Confirm Completion', {}, { primary: true });
      case 'balance_to_client': return authorise('client', 'other', 'Balance To Client');
      case 'death_close': return <BusyButton busyLabel="Closing…" doneLabel="Closed" disabled={busy} onClick={() => cmd({ type: 'abandon_matter', reason: 'client_died', detail: 'Our client has died' })}>Close The Case</BusyButton>;
      case 'agent_commission': return authorise('estate_agent', 'other', 'Estate Agent Commission');
      case 'sdlt_payment': return authorise('hmrc', 'other', 'SDLT Payment', (s as { sdltFiledPennies?: number | null }).sdltFiledPennies ?? view.sdlt?.estimatePennies);
      case 'mortgage_redeemed': return act('redemption', 'mortgage_redeemed', 'Record Redeemed', {}, { primary: true });
      case 'sdlt': {
        const why = noReturnReason(s as never), none = act('registration', 'sdlt_not_required', 'No Return Due', why ? { reason: why } : {}, why ? { primary: true } : { aside: true });
        if (doneElsewhere(s, 'sdlt')) return act('registration', 'sdlt_submitted', 'Record Filed', {}, { primary: true });
        return why ? <>{none}{act('registration', 'sdlt_submitted', 'Record Filed', {}, { aside: true })}</> : paper('sdlt_return', <>{act('registration', 'sdlt_submitted', 'Record Filed', {}, { aside: true })}{none}</>);
      }
      case 'ap1': return doneElsewhere(s, 'registration_submitted') ? act('registration', 'ap1_submitted', 'Record Lodged', {}, { primary: true }) : paper('ap1', act('registration', 'ap1_submitted', 'Record Lodged', {}, { aside: true }));
      case 'notice_of_assignment': return letter(act('leasehold', 'notice_of_assignment_served', 'Already Served', {}, { aside: true }));
      case 'close_file': return act('registration', 'close_matter', 'Close File', {}, { primary: true });
      default:
        // Something a person held back that the case still needs: send it after all.
        if (key.startsWith('resend:')) return <BusyButton busyLabel="Sending…" doneLabel="Sent" disabled={busy} onClick={() => cmd({ type: 'retry_action', proposalEventId: key.slice('resend:'.length) })}>Send It</BusyButton>;
        return null;
    }
  };
  // What someone else owed us, confirmed when it is in (where nothing reads it in by itself).
  const waitConfirm = (key: string, subject: string): ReactNode => {
    switch (key) {
      case 'redemption': return act('redemption', 'redemption_statement_received', 'Record Received');
      case 'lender_consent': return act('lender_consent', 'lender_consent_received', 'Record Received');
      case 'seller_discharge': return act('registration', 'seller_discharge_received', 'Record Received');
      case 'retention_release': return act('registration', 'retention_released', 'Record Released');
      case 'discharge': return subject ? act('registration', 'charge_discharged', 'Record Received', { chargeId: subject }) : act('registration', 'discharge_confirmed', 'Record Confirmed');
      case 'registration': return act('registration', 'ap1_confirmed', 'Record Registered');
      case 'deposit': return act('exchange', 'deposit_received', 'Record Received');
      case 'insurance': return act('pre_completion_checks', 'buildings_insurance_confirmed', 'Record Insurance');
      case 'terms': return act('id_aml', 'terms_agreed', 'Record Agreed');
      case 'transfer_deed': return act('registration', 'completed_transfer_received', 'Record Dated TR1', {}, { primary: true });
      case 'completion_information': return act('completion', 'completion_information_received', 'Record Replies', {}, { primary: true });
      // Each deed the client was sent, recorded as it comes back signed (the form takes the scan).
      case 'signed_documents': {
        const SIGN_CMD = { contract: 'signed_contract_held', transfer: 'transfer_deed_executed', mortgage_deed: 'mortgage_deed_executed', deed_of_trust: 'deed_of_trust_executed' } as const;
        const SIGN_LABEL = { contract: 'Signed Contract', transfer: 'Signed TR1', mortgage_deed: 'Signed Mortgage Deed', deed_of_trust: 'Signed Declaration' } as const;
        const signedAt = (d: keyof typeof SIGN_CMD) => (d === 'contract' ? s.readiness.signedContractHeldAt : d === 'transfer' ? s.deeds?.transferDeedAt : d === 'mortgage_deed' ? s.deeds?.mortgageDeedAt : s.deeds?.deedOfTrustAt);
        const extra = (d: keyof typeof SIGN_CMD): Record<string, unknown> => (d === 'contract' ? {} : d === 'transfer' ? { witnessed: true, parties: s.partyNames?.length ? s.partyNames : undefined } : d === 'mortgage_deed' ? { witnessed: true } : { parties: s.partyNames, shares: deedShares });
        const out = (s.signing?.documents ?? []).filter((d) => !signedAt(d as keyof typeof SIGN_CMD)) as Array<keyof typeof SIGN_CMD>;
        return out.length ? <>{out.map((d) => <span key={d}>{act('signing', SIGN_CMD[d], `Record ${SIGN_LABEL[d]}`, extra(d), { primary: true })}</span>)}</> : null;
      }
      case 'funds': return act('completion', 'funds_received', 'Record Received', { fromRole: subject });
      // Answers the client gave another way (a call, an email): recorded here, and the wait closes.
      case 'tax_answers': return subject === 'cgt' ? act('exchange', 'record_cgt_facts', 'Record Answers', {}, { primary: true }) : act('exchange', 'record_sdlt_facts', 'Record Answers', {}, { primary: true });
      case 'client_decision': return subject === 'exchange_authority'
        ? authorityAction()
        : <>{(['joint_tenants', 'tenants_in_common_equal', 'tenants_in_common_unequal'] as const).map((d) => <span key={d}>{act('co_ownership', 'client_decision_recorded', pretty(d), { subject: 'ownership_basis', decision: d })}</span>)}</>;
      default: return null;
    }
  };
  // What the case is waiting for, when it arrives some other way: its record form, or the document uploaded (read, and the wait closes).
  const waitAction = (key: string, subject: string): ReactNode => {
    const confirm = waitConfirm(key, subject);
    if (confirm) return confirm;
    const up = WAIT_ACTIONS[key]?.upload;
    if (!up) return null;
    const mk = `wait:${key}:${subject}`;
    return <UploadButton label={WAIT_ACTIONS[key].label} onFiles={async (files, progress) => {
      setUpMsg((m) => { const n = { ...m }; delete n[mk]; return n; });
      try { const out = await uploadFor(api, matterId, { ...up, routing: up.routing?.(subject) }, files, progress); setUpMsg((m) => ({ ...m, [mk]: out })); onChanged?.(); return out.ok; }
      catch (e: unknown) { setUpMsg((m) => ({ ...m, [mk]: { ok: false, text: e instanceof Error ? e.message : 'The upload failed.' } })); return false; }
    }} />;
  };
  const sheetDialog = sheet && sheet.type === 'client_decision_recorded' ? (
    <div className={inPlace ? 'ep-inplace' : 'ep-veil'} onMouseDown={(e) => { if (!inPlace && e.target === e.currentTarget && !busy) setSheet(null); }}>
      <ClientDecisionSheet
        matterId={matterId}
        api={api}
        subject={String(sheet.extra.subject ?? '')}
        decision={String(sheet.extra.decision ?? '')}
        about={typeof sheet.extra.scopeLabel === 'string' ? sheet.extra.scopeLabel : null}
        docs={docs}
        busy={busy}
        onCancel={() => setSheet(null)}
        onSubmit={async (body) => {
          const { scopeLabel: _l, ...extra } = sheet.extra as Record<string, unknown>;
          await cmd({ type: sheet.type, ...extra, ...body });
          setSheet(null);
        }}
      />
    </div>
  ) : sheet && contracts[sheet.type] ? (
    <div className={inPlace ? 'ep-inplace' : 'ep-veil'} onMouseDown={(e) => { if (!inPlace && e.target === e.currentTarget && !busy) setSheet(null); }}>
      <CompletionSheet
        api={api}
        matterId={matterId}
        command={sheet.type}
        upload={async (file) => {
          // Filed as the document this step asks for: the step refuses any other kind.
          const roles = contracts[sheet.type].documentRoles ?? [];
          const docType = roles.find((r) => r === 'SIGNED_DEED') ?? roles.find((r) => r === r.toUpperCase()) ?? roles[0];
          const r = await uploadCaseFile(api, matterId, file, { role: 'evidence', ...(docType ? { docType } : {}) });
          return { id: r.documentId, fileName: file.name, docType: docType ?? null, webUrl: null, createdAt: new Date().toISOString() };
        }}
        contract={(() => { const c = contracts[sheet.type]; const fits = (x: { shape?: string; lender?: boolean }) => (!x.shape || (s.shapes ?? []).includes(x.shape)) && (!x.lender || s.hasLender); const checklist = c.checklist?.filter((x) => fits(x as { shape?: string })); return { ...c, fields: c.fields?.filter((x) => fits(x as { shape?: string })), checklist: checklist?.length ? checklist : undefined }; })()}
        initial={sheet.extra}
        docs={docs}
        busy={busy}
        onCancel={() => setSheet(null)}
        onSubmit={async (body) => {
          await cmd({ type: sheet.type, ...sheet.extra, ...body });
          setSheet(null);
        }}
      />
    </div>
  ) : null;
  const inboundOpen = Object.values(s.inboundEnquiries ?? {}).filter((q) => !q.repliedAt);
  const inboundAll = Object.values(s.inboundEnquiries ?? {}).sort((a, b) => a.receivedAt.localeCompare(b.receivedAt));
  const red = s.redemption ?? { status: 'not_applicable' as const, lender: null, redemptionPennies: null, validUntil: null, dailyInterestPennies: null, requestedAt: null, receivedAt: null, redeemedAt: null, dischargedAt: null };
  const redemptionApplies = !!s.hasExistingMortgage && (seller || remo);
  const consent = s.lenderConsent ?? { status: 'not_applicable' as const, lender: null, conditions: null, requestedAt: null, receivedAt: null };
  const forms = s.propertyForms ?? { status: 'not_applicable' as const, forms: [], requestedAt: null, receivedAt: null, facts: null };

  const resolved = (st: string) => st === 'cleared' || st === 'reviewed';
  const lanes: LaneDef[] = [];
  const reviewOf = (id: string | null | undefined) => (id ? docs?.find((d) => d.id === id)?.review ?? null : null);
  /** Reading a document is a step of its own: under every tile that has a document, what the engine read and verified. */
  const withReview = (tiles: Tile[]): Tile[] => tiles.flatMap((t) => {
    if (!t.documentId || t.depth) return [t];
    const r = reviewOf(t.documentId);
    if (!r) return [t]; // nothing was page-reviewed (a survey is read for its findings): no empty "not read" line
    const status = !r ? 'not_read' : r.complete && r.unreadable === 0 ? 'read' : 'partly_read';
    const detail = r ? `${r.read}/${r.pages} pages · ${r.verified}/${r.facts} facts verified${r.unreadable ? ` · ${r.unreadable} unreadable` : ''}` : docs ? 'no review on file' : undefined;
    return [t, { label: 'Document review', key: 'Document review', status, detail, documentId: t.documentId, depth: 1 as const }];
  });
  // Manual handling: every step the engine tracks can be marked complete by hand (a note, and any supporting documents).
  const manual = !!s.manualHandling?.required;
  const stepFor = (t: Tile): string | null => {
    if (t.depth) return null;
    if (t.key?.startsWith('search:')) return t.key;
    if (t.key?.startsWith('enq:')) return `enquiry:${t.key.slice(4)}`;
    const l = t.label;
    if (l.startsWith('ID/AML check')) return 'id_check';
    if (l.startsWith('Proof of funds')) return 'proof_of_funds';
    if (l.startsWith('Official copies')) return 'title';
    if (l === 'Report on title') return 'report_on_title';
    if (l === 'Offer') return 'mortgage';
    if (l.startsWith('Management pack')) return 'management_pack';
    if (l.startsWith('Forms')) return 'property_forms';
    if (l === 'Contract pack') return 'contract_pack';
    if (l.startsWith('Contract approved')) return 'contract_approved';
    if (l === 'Deposit') return 'deposit';
    if (l === 'Redemption statement') return 'redemption';
    return null;
  };
  const withManual = (tiles: Tile[]): Tile[] => tiles.map((t) => {
    const step = stepFor(t);
    if (!step) return t;
    // Done: taken back (Undo, if marked by hand in error) or reopened (Mark Incomplete, if it no longer holds).
    if (DONE_STATUSES.has(t.status)) {
      const canUndo = !!s.manualSteps?.[step] && !closed;
      const canReopen = !closed && (step in REOPENABLE_STEP_EFFECT || /^search:/.test(step));
      if (!canUndo && !canReopen) return t;
      const back = <ReopenStep key={`ro-${step}`} step={step} label={t.label} canUndo={canUndo} canReopen={canReopen} effect={REOPENABLE_STEP_EFFECT[step] ?? 'The search has to be ordered again'} busy={busy} cmd={cmd} />;
      return { ...t, action: t.action ? <>{t.action}{back}</> : back };
    }
    if (!manual) return t;
    const mark = <MarkComplete key={`mc-${step}`} matterId={matterId} api={api} step={step} label={t.label} busy={busy} cmd={cmd} lender={step === 'mortgage' ? s.mortgage.facts?.lender ?? null : step === 'redemption' ? s.redemption?.lender ?? null : null} />;
    return { ...t, action: t.action ? <>{t.action}{mark}</> : mark };
  });
  // A request still on the Tasks list has not been sent: its step says so, and the box is not under way because of it.
  const LANE_WAIT: Record<string, string> = { id_aml: 'id_check', source_of_funds: 'proof_of_funds', property_forms: 'property_forms', redemption: 'redemption', lender_consent: 'lender_consent', leasehold: 'management_pack' };
  const notSent = (id: string) => view.waits.some((w) => w.unasked && w.key === LANE_WAIT[id]);
  const lane = (l: LaneDef | null | false) => {
    if (!l) return;
    const held = notSent(l.id) && l.tiles.some((t) => t.status === 'requested');
    const x: LaneDef = held ? { ...l, state: l.state === 'open' && !l.tiles.some((t) => !['requested', 'not_started', 'awaiting'].includes(t.status)) ? 'idle' : l.state, tiles: l.tiles.map((t) => (t.status === 'requested' ? { ...t, status: 'to_send' } : t)) } : l;
    lanes.push({ ...x, tiles: withManual(withReview(x.tiles)) });
  };

  const clientChecks = Object.values(s.partyChecks ?? {}).filter((pc) => pc.role !== 'donor');
  const donorChecks = Object.values(s.partyChecks ?? {}).filter((pc) => pc.role === 'donor');
  const idStatuses = [s.idCheck.status, ...clientChecks.map((pc) => pc.status)];
  lane({ id: 'id_aml', title: 'ID/AML', state: idStatuses.every((x) => resolved(x)) ? 'done' : idStatuses.some((x) => x === 'flagged') ? 'blocked' : idStatuses.some((x) => x === 'requested') ? 'open' : 'idle', note: parties > 1 ? `${parties} clients: every party is identified` : undefined,
    tiles: [
      { label: s.shapes?.includes('company_buyer') ? 'ID/AML check (company, directors and PSCs)' : clientChecks.length ? 'ID/AML check · first client' : 'ID/AML check', status: s.idCheck.status, documentId: s.idCheck.documentId, focus: 'id_check' },
      ...clientChecks.map((pc) => ({ label: `ID/AML check · ${pc.label}`, status: pc.status, documentId: pc.documentId, focus: 'id_check' })),
    ],
    actions: <>
      {s.stage === 'instruction' && s.idCheck.status === 'not_started' && <button className="ep-btn primary" disabled={busy} onClick={() => cmd({ type: 'request_id_check' })}>Request ID/AML Check</button>}
      {!completed && <button className="ep-btn" disabled={busy} onClick={() => form({ title: 'Add A Party To Identify', submitLabel: 'Add Party', fields: [{ key: 'name', label: 'Full name', required: true }, { key: 'role', label: 'Who they are', kind: 'select', required: true, initial: buyer ? 'buyer' : seller ? 'seller' : 'owner', options: opt([['buyer', 'Buyer'], ['seller', 'Seller'], ['owner', 'Owner'], ['donor', 'Giving Money (Donor)'], ['attorney', 'Attorney For A Client'], ['director', 'Director Or PSC Of A Company Client'], ['executor', 'Executor Or Trustee']]) }, { key: 'email', label: 'Their email' }], run: (v) => cmd({ type: 'add_party', name: v.name, role: v.role, email: v.email || null }) })}>Add Party</button>}
      {!completed && <button className="ep-btn" disabled={busy} onClick={() => form({ title: 'Name Change Evidenced', submitLabel: 'Record', fields: [{ key: 'from', label: 'Name on the older document', required: true }, { key: 'to', label: 'Name now', required: true }, { key: 'reason', label: 'Evidence seen', kind: 'select', required: true, options: opt([['Marriage certificate', 'Marriage Certificate'], ['Civil partnership certificate', 'Civil Partnership Certificate'], ['Deed poll', 'Deed Poll'], ['Decree absolute or final order', 'Decree Absolute Or Final Order'], ['Other evidence', 'Other Evidence']]) }], run: (v) => cmd({ type: 'name_change_evidenced', from: v.from, to: v.to, reason: v.reason }) })}>Name Change Evidenced</button>}
      {!exchanged && buyer && <button className="ep-btn" disabled={busy} onClick={() => form({ title: s.hasLender ? 'Now A Cash Purchase' : 'Now With A Mortgage', submitLabel: 'Record', fields: [{ key: 'reason', label: s.hasLender ? 'Why, and where the money now comes from' : 'Lender or broker, and why', kind: 'textarea', required: true }], run: (v) => cmd({ type: 'set_funding', hasLender: !s.hasLender, reason: v.reason }) })}>{s.hasLender ? 'Now A Cash Purchase' : 'Now With A Mortgage'}</button>}
    </> });

  if (has('source_of_funds')) {
    const pof = s.proofOfFunds;
    const st = pof?.status === 'reviewed' ? (pof.resolution === 'approve' ? 'done' : 'blocked') : pof?.status === 'submitted' ? 'blocked' : pof?.status === 'requested' ? 'open' : 'idle';
    const qs = Object.values(pof?.queries ?? {}).sort((a, b) => a.raisedAt.localeCompare(b.raisedAt) || (a.id > b.id ? 1 : -1));
    const open = qs.filter((q) => q.status === 'draft' || q.status === 'sent');
    const QCHIP: Record<string, { bg: string; fg: string }> = { draft: { bg: '#fef3c7', fg: '#78350f' }, sent: { bg: '#e0e7ff', fg: '#3730a3' }, answered: { bg: '#dcfce7', fg: '#14532d' }, withdrawn: { bg: '#f1f5f9', fg: '#94a3b8' } };
    lane({ id: 'source_of_funds', title: 'Source of funds', holds: s.requireProofOfFunds ? 'Holds Exchange' : undefined, state: st, note: pof?.risk ? `${cap(pof.risk)} risk${pof.approvedAt ? ` · signed off ${fmtDay(pof.approvedAt)}` : ''}` : undefined,
      tiles: [
        { label: `Proof of funds${pof?.rounds ? ` · round ${pof.rounds}` : ''}`, documentId: pof?.documentId, focus: 'proof_of_funds', status: pof?.status === 'reviewed' ? (pof.resolution === 'approve' ? 'reviewed' : pof.resolution === 'reject' ? 'rejected' : 'reviewed') : pof?.status === 'submitted' ? 'awaiting_sign_off' : pof?.status === 'requested' ? 'requested' : 'not_started', detail: pof?.facts ? `declared ${gbp(pof.facts.totalDeclaredPennies)}${pof.facts.requiredPennies != null ? ` of ${gbp(pof.facts.requiredPennies)} needed` : ''}${pof.facts.giftedPennies ? ' · includes a gift' : ''}` : pof?.status === 'requested' ? `form with the client since ${fmtDay(pof.requestedAt)}` : undefined },
        ...donorChecks.map((pc) => ({ label: `ID/AML check · ${pc.label}`, status: pc.status, documentId: pc.documentId, focus: 'id_check', key: 'donor_id' })),
        ...(qs.length ? [{ label: 'Queries to the client', depth: 1 as const, focus: 'proof_of_funds_query', status: open.length ? 'raised' : 'replied', detail: `${qs.length} raised · ${open.length} open` }] : []),
      ],
      extra: pof && pof.status !== 'not_started' ? (
        <div style={{ marginTop: 8 }}>
          {pof.channel === 'unsent' && pof.formUrl && (
            <div className="ep-warn" style={{ marginTop: 0, marginBottom: 8 }}>
              Not sent{pof.sendError ? `: ${pof.sendError}` : '.'} Send the client this link: <a href={pof.formUrl} target="_blank" rel="noreferrer">{pof.formUrl}</a>
            </div>
          )}
          {pof.status === 'requested' && pof.formUrl && !exchanged && (
            <div className="acts" style={{ marginBottom: 8 }}>
              <button className="ep-btn" style={{ margin: 0, padding: '3px 9px', fontSize: 11.5 }} disabled={busy} onClick={() => cmd({ type: 'resend_proof_of_funds' })}>{pof.channel === 'unsent' ? 'Try Sending Again' : 'Resend The Form'}</button>
            </div>
          )}
          {(pof.statements?.length ?? 0) > 0 && <div style={{ fontSize: 12.5, marginBottom: 6 }}><b>Statements read:</b> {pof.statements!.map((x) => `${x.fileName ?? x.documentId}${x.readable ? ` (${x.holder ?? '?'}, ${x.from ?? '?'}–${x.to ?? '?'}, ${x.transactions} lines)` : ' (unreadable)'}`).join(' · ')}</div>}
          {(pof.flags?.length ?? 0) > 0 && <div style={{ fontSize: 12.5, marginBottom: 6 }}><b>Points:</b> {pof.flags!.map((f) => (f as { description?: string }).description || cap(f.code.split(':')[0].replace(/_/g, ' ').toLowerCase())).join(' · ')}</div>}
                    {qs.map((q) => (
            <div key={q.id} className="ep-row" style={{ display: 'block' }}>
              <div style={{ display: 'flex', gap: 6, alignItems: 'baseline', flexWrap: 'wrap' }}>
                <b>{q.id}</b><span className="ep-pill" style={{ background: QCHIP[q.status].bg, color: QCHIP[q.status].fg, marginTop: 0 }}>{cap(q.status)}</span><span className="ep-note">{pretty(q.flagCode.split(':')[0].toLowerCase())}{q.raisedBy === 'system' ? ' · drafted by the rules' : ' · added by a person'}</span>
                {(q.status === 'draft' || q.status === 'sent') && <button className="ep-btn" style={{ margin: '0 0 0 auto', padding: '2px 8px', fontSize: 11.5 }} disabled={busy} onClick={() => form({ title: `Withdraw ${q.id}`, submitLabel: 'Withdraw', fields: [{ key: 'reason', label: 'Why it is not needed', kind: 'textarea', required: true }], run: (v) => cmd({ type: 'withdraw_proof_of_funds_query', queryId: q.id, reason: v.reason }) })}>Withdraw</button>}
              </div>
              <div>{q.question}</div>
              {q.transaction && <div className="ep-note">Line: {q.transaction.date} · {q.transaction.description} · {gbp(Math.abs(q.transaction.amountPennies))}</div>}
              {q.answer != null && <div style={{ marginTop: 3, padding: '4px 8px', background: '#f0fdf4', borderRadius: 6 }}><b>Client:</b> {q.answer || '(evidence only)'}{q.answerEvidenceDocumentIds.length ? ` · ${q.answerEvidenceDocumentIds.length} document${q.answerEvidenceDocumentIds.length === 1 ? '' : 's'}` : ''}</div>}
            </div>
          ))}
          {!pof.approvedAt && (
            <div style={{ display: 'flex', gap: 6, marginTop: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <input className="ep-input" placeholder="Add a query for the client…" value={pofQuestion} onChange={(e) => setPofQuestion(e.target.value)} style={{ width: 420, maxWidth: '100%' }} />
              <button className="ep-btn" style={{ margin: 0 }} disabled={busy || pofQuestion.trim().length < 5} onClick={() => { void cmd({ type: 'raise_proof_of_funds_query', question: pofQuestion.trim() }); setPofQuestion(''); }}>Add Query</button>
              {open.length > 0 && <span className="ep-note">{open.length} open, sign-off is unavailable until each is sent (query from the decision) or withdrawn with a reason.</span>}
            </div>
          )}
        </div>
      ) : null,
      actions: <>
        {!completed && <button className="ep-btn" disabled={busy} onClick={() => form({ title: 'Receipt On Client Account', submitLabel: 'Record Receipt', fields: [{ key: 'remitter', label: 'Name on the sending account', required: true, placeholder: 'As the bank shows it' }, { key: 'purpose', label: 'What it is for', kind: 'select', required: true, options: opt([['fees', 'Fees'], ['deposit', 'Deposit'], ['completion', 'Completion Money'], ['other', 'Other']]) }, { key: 'amount', label: 'Amount', kind: 'money' }], run: (v) => cmd({ type: 'client_account_receipt', remitter: v.remitter, purpose: v.purpose, amountPennies: v.amount }) })}>Receipt On Client Account</button>}
        {!exchanged && (pof?.status === 'not_started' || (pof?.status === 'reviewed' && pof.resolution !== 'approve')) ? (
        <span><input className="ep-input" placeholder="Note to the client (optional)" value={pofNote} onChange={(e) => setPofNote(e.target.value)} style={{ width: 260 }} /><button className="ep-btn primary" disabled={busy} onClick={() => { void cmd({ type: 'request_proof_of_funds', noteToClient: pofNote.trim() || null }); setPofNote(''); }}>Send Proof-of-Funds Form</button></span>
      ) : null}
      </> });
  }

  if (has('property_forms')) lane({ id: 'property_forms', order: 'sequence', title: 'Property forms (TA6 / TA10 / TA7)', state: forms.status === 'received' ? 'done' : forms.status === 'requested' ? 'open' : 'idle', 
    tiles: [{ label: `Forms${forms.forms.length ? ` · ${forms.forms.join(', ')}` : ''}`, status: forms.status, detail: forms.requestedAt && !forms.receivedAt ? `requested ${fmtDay(forms.requestedAt)}` : forms.receivedAt ? `received ${fmtDay(forms.receivedAt)}` : undefined }],
    actions: <>
      {forms.status === 'not_started' && <button className="ep-btn primary" disabled={busy} onClick={() => cmd({ type: 'request_property_forms' })}>Send The Forms To The Client</button>}
      {forms.status !== 'received' && forms.status !== 'not_applicable' && act('property_forms', 'property_forms_received', 'Forms Received', { forms: leasehold ? ['TA6', 'TA10', 'TA7'] : ['TA6', 'TA10'] })}
    </> });

  lane({ id: 'title', order: 'sequence', title: 'Title', state: resolved(s.title.status) ? (has('report_on_title') && s.reportOnTitle.status !== 'sent' ? 'open' : 'done') : s.title.status === 'flagged' ? 'blocked' : buyer && s.contractPack?.requestedAt && !s.title.documentId ? 'open' : 'idle', note: p.tenure === 'any' ? 'freehold or leasehold' : `expected ${p.tenure}`,
    tiles: [
      { label: `Official copies${s.title.facts?.titleNumber ? ` · ${s.title.facts.titleNumber}` : ''}`, documentId: s.title.documentId, focus: 'title', status: s.title.status, detail: s.title.facts?.tenure ?? (buyer && s.contractPack?.requestedAt && !s.title.documentId ? `contract pack asked for ${fmtDay(s.contractPack.requestedAt)}` : undefined) },
      ...(buyer ? (() => {
        // The forms as a set, across however many files they came in: which are in, which are still to come.
        const expected = leasehold ? ['TA6', 'TA10', 'TA7'] : ['TA6', 'TA10'];
        const got = s.sellerForms?.forms ?? [];
        const missing = expected.filter((f) => !got.includes(f));
        return [{ label: `Seller's forms (${expected.join(' / ')})`, documentId: s.sellerForms?.documentId ?? undefined, status: !got.length ? 'not_started' : missing.length ? 'in_progress' : 'read', detail: !got.length ? undefined : missing.length ? `In: ${got.filter((f) => f !== 'OTHER').join(', ')} · to come: ${missing.join(', ')}` : `All in: ${expected.join(', ')}` }];
      })() : []),
      ...(((s.title as { supporting?: unknown[] }).supporting?.length ?? 0) > 0 ? [{ label: `Supporting documents · ${(s.title as { supporting?: unknown[] }).supporting!.length}`, status: 'read', detail: ((s.title as { supporting?: Array<{ facts: { title: string; kind: string } }> }).supporting ?? []).map((x) => x.facts.title || x.facts.kind.replace(/_/g, ' ')).join(' · ') }] : []),
      ...(has('report_on_title') ? [{ label: 'Report on title', focus: 'report_on_title', status: s.reportOnTitle.status, detail: s.reportOnTitle.sentAt ? `sent ${fmtDay(s.reportOnTitle.sentAt)}` : undefined }] : []),
    ],
    actions: has('report_on_title') ? <>
      {['not_started', 'rejected'].includes(s.reportOnTitle.status) && (() => {
        // Always shown, so it can be found; greyed out with the reason until the case has reached the point it can be written.
        const why = !resolved(s.title.status) ? (s.title.documentId ? 'The title is not resolved yet' : 'The official copies are not in yet') : s.stage !== 'pre_contract' && s.stage !== 'contract_review' ? 'Past the report stage' : null;
        // Before searches, enquiries and the offer are all in, it is an interim report; the supplementary follows before exchange.
        const interim = s.stage === 'pre_contract';
        const supplementary = !interim && !!s.reportOnTitle.interimSentAt;
        return <button className="ep-btn primary" disabled={busy || !!why} title={why ?? (interim ? 'Searches, enquiries or the offer are still to come: an interim report, with a supplementary one before exchange' : 'Drafted from the file; a conveyancer approves it before it goes')} onClick={() => cmd({ type: 'draft_report_on_title' })}>{interim ? 'Draft Interim Report On Title' : supplementary ? 'Draft Supplementary Report' : s.reportOnTitle.status === 'rejected' ? 'Draft Report On Title Again' : 'Draft Report On Title'}</button>;
      })()}
      {s.reportOnTitle.status === 'drafted' && <a className="ep-btn" href="?tab=tasks">Review Draft In Tasks</a>}
      {s.reportOnTitle.status === 'approved' && <button className="ep-btn primary" disabled={busy} onClick={() => cmd({ type: 'send_report_on_title' })}>Send Report To Client</button>}
    </> : null });

  if (has('searches') && s.requiredSearches.length > 0) lane({ id: 'searches', title: 'Searches', state: s.requiredSearches.every((t) => resolved(s.searches[t]?.status ?? '')) ? 'done' : s.requiredSearches.some((t) => s.searches[t]?.status === 'flagged') ? 'blocked' : 'open', 
    tiles: s.requiredSearches.map((t) => ({ key: `search:${t}`, label: SEARCH_NAME[t] ?? t, documentId: s.searches[t]?.documentId, focus: t, status: s.searches[t]?.status ?? 'not_started', detail: s.searches[t]?.flags.length ? s.searches[t].flags.map((f) => (f as { description?: string }).description || cap(f.code.toLowerCase())).join(' · ') : undefined })) });

  if (has('enquiries') && buyer) {
    const qs = Object.values(s.enquiries).sort((a, b) => a.raisedAt.localeCompare(b.raisedAt));
    const closed = (q: (typeof qs)[number]) => ['cleared', 'reviewed', 'withdrawn'].includes(q.status);
    // A short name for each: what it is about, else its first words; the whole enquiry sits under it, folded when long.
    const shortName = (q: (typeof qs)[number]) => { const about = q.origin?.about?.trim(); const first = (about || q.subject).split(/(?<=[.?!])\s|\n/)[0].trim(); return first.length > 70 ? `${first.slice(0, 67).trimEnd()}…` : first; };
    const nextId = `E${qs.reduce((m, q) => Math.max(m, Number(/^E(\d+)$/i.exec(q.enquiryId)?.[1] ?? 0)), 0) + 1}`;
    lane({ id: 'enquiries', title: 'Our Enquiries', state: qs.length === 0 ? 'idle' : qs.every(closed) ? 'done' : qs.some((q) => q.status === 'flagged') ? 'blocked' : 'open', note: qs.length === 0 ? 'None raised yet.' : `${qs.filter(closed).length} of ${qs.length} resolved`,
      tiles: qs.map((q) => ({ key: `enq:${q.enquiryId}`, label: shortName(q), documentId: q.documentId, focus: q.enquiryId, status: q.status, detail: shortName(q) === q.subject.trim() ? undefined : q.subject })),
      actions: !exchanged && ['instruction', 'pre_contract', 'contract_review', 'pre_exchange'].includes(s.stage) ? (
        <div className="ep-raise">
          <textarea className="ep-input" rows={2} placeholder="A new enquiry for the seller's solicitor" value={enquiry.subject} onChange={(e) => setEnquiry({ ...enquiry, subject: e.target.value })} />
          <button className="ep-btn" disabled={busy || enquiry.subject.trim().length < 5} onClick={() => { void cmd({ type: 'raise_enquiry', enquiryId: nextId, subject: enquiry.subject.trim() }); setEnquiry({ id: '', subject: '' }); }}>Raise Enquiry</button>
        </div>
      ) : null });
  }

  if (has('enquiries') && seller) lane({ id: 'enquiries', title: "Buyer's Enquiries", state: inboundAll.length === 0 ? (s.contractPack?.sentAt ? 'open' : 'idle') : inboundOpen.length ? 'blocked' : 'done', note: inboundAll.length ? `${inboundAll.length} received · ${inboundOpen.length} awaiting our reply` : s.contractPack?.sentAt ? "pack out, awaiting the buyer's enquiries" : 'arrive once the pack is out',
    tiles: inboundAll.map((q) => ({ label: q.id, status: q.repliedAt ? 'replied' : 'raised', detail: `round ${q.round} · ${fmtDay(q.receivedAt)}${q.repliedAt ? ` · replied ${fmtDay(q.repliedAt)}` : ''}` })),
    extra: inboundAll.length ? <div style={{ marginTop: 8 }}>{inboundAll.map((q) => (
      <div key={q.id} className="ep-row">
        <b>{q.id}</b><span style={{ flex: 1 }}>{q.question}</span><Pill s={q.repliedAt ? 'replied' : 'raised'} />
      </div>
    ))}</div> : null,
    actions: <>
      {s.contractPack?.sentAt && !exchanged && <span><input className="ep-input" placeholder="Enquiries received, one per line" value={inbound} onChange={(e) => setInbound(e.target.value)} style={{ width: 360, maxWidth: '100%' }} /><button className="ep-btn" disabled={busy || !inbound.trim()} onClick={() => { const qs = inbound.split(/\n|;/).map((x) => x.trim()).filter(Boolean).map((question) => ({ question })); void cmd({ type: 'buyer_enquiries_received', enquiries: qs }); setInbound(''); }}>Record buyer&apos;s enquiries</button></span>}
      {inboundOpen.length > 0 && act('enquiries', 'enquiry_replies_sent', `Replies Sent (${Object.values(replySel).filter(Boolean).length})`, { enquiryIds: Object.keys(replySel).filter((k) => replySel[k]) }, { primary: true, disabled: !Object.values(replySel).some(Boolean) })}
    </> });

  if (has('mortgage') && s.hasLender) lane({ id: 'mortgage', order: 'sequence', title: remo ? 'New mortgage' : 'Mortgage', state: resolved(s.mortgage.status) ? 'done' : s.mortgage.status === 'flagged' ? 'blocked' : 'open', note: s.mortgage.facts?.lender ?? undefined,
    tiles: [
      { label: 'Offer', status: s.mortgage.status, documentId: s.mortgage.documentId, focus: 'mortgage', detail: (() => {
        const w = (s.waits ?? []).find((x) => x.key === 'mortgage_offer' && x.closedAt === null);
        if (w) return `The client is asked how it is going every two weeks until it arrives${w.chasesSentAt.length ? ` (asked ${w.chasesSentAt.length === 1 ? 'once' : w.chasesSentAt.length === 2 ? 'twice' : `${w.chasesSentAt.length} times`})` : ''}.`;
        const f = s.mortgage.facts as { lender?: string; amountPennies?: number; expiryDate?: string } | null;
        const skipped = s.manualSteps?.mortgage?.skipReason;
        return [f?.amountPennies ? gbp(f.amountPennies) : null, f?.expiryDate ? `expires ${f.expiryDate}` : null, skipped ? `details skipped: ${skipped}` : null].filter(Boolean).join(' · ') || undefined;
      })() },
      ...(resolved(s.mortgage.status) || s.lenderRequirements ? [{ label: 'Lender requirements', depth: 1 as const, status: s.lenderRequirements ? 'noted' : 'not_started', detail: (() => {
        const r = s.lenderRequirements;
        if (!r) return 'none recorded for this lender';
        return [r.minUnexpiredYears != null ? `lease ${r.minUnexpiredYears}+ years` : null, r.maxSearchAgeMonths != null ? `searches under ${r.maxSearchAgeMonths} months old` : null, r.acceptsNonFamilyGift != null ? `non-family gifts ${r.acceptsNonFamilyGift ? 'accepted' : 'not accepted'}` : null, r.requiresEws1 ? 'EWS1 required' : null].filter(Boolean).join(' · ') || (r.note ?? 'recorded');
      })(), action: <a className="ep-sub-a" href="/conveyi/engine/lenders" style={{ fontSize: 12 }}>Lender Directory</a> }] : []),
    ] });

  if (has('redemption') && redemptionApplies) lane({ id: 'redemption', order: 'sequence', title: 'Redemption of the existing mortgage', state: red.status === 'redeemed' || red.status === 'discharged' ? 'done' : red.status === 'received' ? (completed ? 'open' : 'done') : red.status === 'requested' ? 'open' : 'blocked', note: red.lender ?? undefined,
    tiles: [
      { label: 'Redemption statement', status: red.status, detail: red.redemptionPennies != null ? `${gbp(red.redemptionPennies)}${red.validUntil ? ` · valid to ${red.validUntil}` : ''}${red.dailyInterestPennies ? ` · ${gbp(red.dailyInterestPennies)}/day` : ''}` : undefined },
      { label: 'Payment to the lender', status: paidTo('lender') ? 'approved' : 'not_started' },
      { label: 'Redeemed', status: red.status === 'redeemed' || red.status === 'discharged' ? 'redeemed' : 'not_started', detail: red.redeemedAt ? fmtDay(red.redeemedAt) : undefined },
    ],
    actions: <>
      {red.status === 'not_started' && <button className="ep-btn primary" disabled={busy} onClick={() => form({ title: 'Request Redemption Statement', submitLabel: 'Request', fields: [{ key: 'lender', label: 'Lender', initial: red.lender ?? '' }], run: (v) => cmd({ type: 'request_redemption_statement', lender: v.lender ?? undefined }) })}>Request Redemption Statement</button>}
      {(red.status === 'not_started' || red.status === 'requested') && act('redemption', 'redemption_statement_received', 'Statement Received')}
      {red.status === 'received' && atLeast('pre_completion') && !paidTo('lender') && authorise('lender', 'other', 'Mortgage Redemption Payment', red.redemptionPennies)}
      {red.status === 'received' && completed && paidTo('lender') && act('redemption', 'mortgage_redeemed', 'Mortgage Redeemed', {}, { primary: true })}
    </> });

  if (job) {
    const agreed = Object.values(s.issues ?? {}).find((i) => i.event === `job:${s.deedJob}`);
    const isAgreed = !!agreed && agreed.status !== 'open' && agreed.status !== 'negotiating';
    lane({ id: 'deed_work', title: job.label, state: isAgreed ? 'done' : 'open', tiles: [{ label: job.deed ? `${asHeading(job.deed)} agreed` : 'Papers complete', status: isAgreed ? 'done' : 'in_progress', detail: isAgreed ? undefined : 'its steps are on the Tasks tab' }] });
  }

  if (has('lender_consent') && s.hasExistingMortgage) lane({ id: 'lender_consent', order: 'sequence', title: "Lender's consent", state: consent.status === 'received' ? 'done' : consent.status === 'requested' ? 'open' : 'blocked', note: consent.lender ?? undefined,
    tiles: [{ label: 'Consent', status: consent.status, detail: consent.conditions ?? undefined }],
    actions: <>
      {consent.status === 'not_started' && <button className="ep-btn primary" disabled={busy} onClick={() => form({ title: "Request The Lender's Consent", submitLabel: 'Request', fields: [{ key: 'lender', label: 'Lender' }], run: (v) => cmd({ type: 'request_lender_consent', lender: v.lender ?? undefined }) })}>Request Consent</button>}
      {consent.status !== 'received' && consent.status !== 'not_applicable' && act('lender_consent', 'lender_consent_received', 'Consent Received')}
    </> });

  if (has('co_ownership') && parties > 1) lane({ id: 'co_ownership', title: `Co-ownership · ${parties} clients`, holds: toe ? 'Holds Execution' : 'Holds Completion', state: !s.clientDecisions?.ownership_basis ? 'blocked' : tic && !deeds.deedOfTrustAt ? 'open' : 'done', note: "the clients' decision, advised separately where their interests differ",
    tiles: [
      { label: 'How they hold', status: s.clientDecisions?.ownership_basis ? 'done' : 'not_started', detail: s.clientDecisions?.ownership_basis ? `${pretty(s.clientDecisions.ownership_basis.decision)} · ${fmtDay(s.clientDecisions.ownership_basis.at)}${s.clientDecisions.ownership_basis.note ? ` · ${s.clientDecisions.ownership_basis.note}` : ''}` : undefined },
      ...(tic ? [{ label: 'Declaration of trust', status: deeds.deedOfTrustAt ? 'done' : 'not_started', detail: deeds.deedOfTrustAt ? `executed ${fmtDay(deeds.deedOfTrustAt)}` : undefined }] : []),
    ],
    actions: <>
      {!completed && ['joint_tenants', 'tenants_in_common_equal', 'tenants_in_common_unequal'].map((d) => (
        <span key={d}>{act('co_ownership', 'client_decision_recorded', pretty(d), { subject: 'ownership_basis', decision: d }, { primary: !s.clientDecisions?.ownership_basis, disabled: s.clientDecisions?.ownership_basis?.decision === d })}</span>
      ))}
    </> });

  if (has('survey') && s.survey) {
    const fi = s.clientDecisions?.further_investigation?.decision ?? null;
    const pc = s.clientDecisions?.physical_condition?.decision ?? null;
    const lastReport = s.survey.reports.filter((r) => !r.forIssueId).slice(-1)[0];
    const clientView = pc ?? (fi === 'pursue' ? 'investigating' : fi === 'evidence' ? 'asking_for_evidence' : fi === 'waive' ? 'waived_investigation' : s.survey.status === 'not_started' ? 'not_started' : 'awaiting_client');
    const current = (on: boolean) => (on ? ' ✓' : '');
    // What the surveyor suggested, named once: the client's answer (read from their email) drives what happens next.
    const suggested = [...new Set(Object.values(s.issues ?? {}).filter((i) => i.kind === 'survey_further_investigation' && i.status !== 'withdrawn').map((i) => i.title.replace(/^Further investigation:\s*/, '').replace(/ report recommended:.*$/, '')))];
    const investigations: Tile[] = suggested.length ? [{ label: 'Checks suggested', depth: 1, status: 'noted', detail: suggested.join(' · ') }] : [];
    const readingThis = !!readingNow && readingNow.documentId === lastReport?.documentId && (lastReport?.receivedAt ?? null) === readingNow.before;
    const stuck = readingThis && Date.now() - (readingNow?.since ?? 0) > 5 * 60_000;
    const found = lastReport && !lastReport.unread ? [
      lastReport.urgent ? `${lastReport.urgent} urgent` : null,
      lastReport.toInvestigate ? `${lastReport.toInvestigate} to investigate` : null,
      lastReport.legalPoints ? `${lastReport.legalPoints} legal point${lastReport.legalPoints === 1 ? '' : 's'} for us` : null,
    ].filter(Boolean).join(' · ') : '';
    const findings: Tile | null = lastReport ? {
      label: 'Findings',
      depth: 1,
      status: readingThis ? (stuck ? 'stuck' : 'reading') : lastReport.unread ? 'not_read' : 'read',
      detail: readingThis
        ? (stuck ? 'Still reading after five minutes.' : 'Reading…')
        : lastReport.unread ? 'The report could not be read. Read it again, or record the findings by hand.'
        : found || (lastReport.urgent === undefined ? 'Read before the legal points were asked for; read it again to get them.' : 'Nothing in it needs action.'),
      action: lastReport.documentId ? <button className="ep-btn" disabled={busy || rereading === lastReport.documentId || (readingThis && !stuck)} onClick={() => setReadChoice(lastReport.documentId!)}>{readingThis && !stuck ? <Spin>Reading…</Spin> : 'Read Again'}</button> : undefined,
    } : null;
    const plan = s.survey.plan ?? null;
    const surveyWait = (s.waits ?? []).find((w) => w.key === 'survey' && w.closedAt === null) ?? null;
    lane({ id: 'survey', title: 'Survey', holds: 'Holds Exchange', state: s.survey.status === 'client_satisfied' || (s.survey.status === 'not_started' && plan?.plan === 'none') ? 'done' : s.survey.status === 'not_started' ? (plan?.plan === 'booked' ? 'open' : 'idle') : s.survey.status === 'further_investigation' || s.survey.status === 'client_renegotiating' ? 'blocked' : 'open', note: s.survey.status === 'not_started' ? (plan?.plan === 'none' ? 'Not having one: the client\'s choice.' : plan?.plan === 'booked' ? `Booked${plan.date ? ` for ${fmtDay(plan.date)}` : ''}; the client is not asked again before then.` : surveyWait ? `The client is asked every week or so until they book one or say they are not having one${surveyWait.chasesSentAt.length ? ` (asked ${surveyWait.chasesSentAt.length === 1 ? 'once' : surveyWait.chasesSentAt.length === 2 ? 'twice' : `${surveyWait.chasesSentAt.length} times`})` : ''}.` : 'The client arranges this.') : `${s.survey.reports.length} report${s.survey.reports.length === 1 ? '' : 's'} on file`,
      tiles: [...([{ label: 'Report', status: s.survey.reports.length ? 'on_file' : 'not_started', href: lastReport?.documentId ? `/api/v1/documents/${lastReport.documentId}/raw` : undefined }, ...(findings ? [findings] : [])] as Tile[]), ...investigations, { label: "Client's view", status: clientView }],
      // The client can change their mind until exchange: every option stays, the one on record is ticked.
      actions: !exchanged && s.survey.status === 'not_started' ? <>
        <button className="ep-btn" disabled={busy} onClick={() => form({ title: 'Survey Booked', submitLabel: 'Record', fields: [{ key: 'date', label: 'Survey date', kind: 'date', initial: plan?.date ?? '' }], run: (v) => cmd({ type: 'record_survey_plan', plan: 'booked', date: v.date }) })}>Survey Booked</button>
        {plan?.plan !== 'none' && <button className="ep-btn" disabled={busy} onClick={() => { if (confirm('Record that the client has chosen not to have a survey? They will no longer be asked about one.')) void cmd({ type: 'record_survey_plan', plan: 'none' }); }}>No Survey</button>}
      </> : !exchanged && s.survey.status !== 'not_started' ? <>
        {act('survey', 'client_decision_recorded', `Satisfied${current(pc === 'satisfied')}`, { subject: 'physical_condition', decision: 'satisfied' }, { primary: s.survey.status === 'awaiting_client', disabled: pc === 'satisfied' })}
        {act('survey', 'client_decision_recorded', `Further Checks${current(pc === 'further_investigation')}`, { subject: 'physical_condition', decision: 'further_investigation' }, { disabled: pc === 'further_investigation' })}
        {act('survey', 'client_decision_recorded', `Renegotiate${current(pc === 'renegotiate')}`, { subject: 'physical_condition', decision: 'renegotiate' }, { disabled: pc === 'renegotiate' })}
        {act('survey', 'client_decision_recorded', `Withdraw${current(pc === 'withdraw')}`, { subject: 'physical_condition', decision: 'withdraw' }, { disabled: pc === 'withdraw' })}
        {rereadNote && <span className="ep-note">{rereadNote}</span>}
      </> : null });
  }

  if (has('leasehold')) lane({ id: 'leasehold', order: 'sequence', title: 'Leasehold', state: resolved(s.managementPack?.status ?? '') ? (buyer && completed && !s.postCompletion.noticeOfAssignmentAt ? 'open' : 'done') : s.managementPack?.status === 'flagged' ? 'blocked' : s.managementPack?.status === 'requested' ? 'open' : 'idle', note: seller ? 'the pack is obtained from the freeholder / agent for the buyer' : 'LPE1 reviewed as client-advice points',
    tiles: [
      { label: 'Lease', status: s.title?.lease ? 'read' : 'not_started', detail: s.title?.lease ? [s.title.lease.unexpiredYears != null ? `${s.title.lease.unexpiredYears} years left` : null, s.title.lease.groundRentPenniesPa != null ? `ground rent £${(s.title.lease.groundRentPenniesPa / 100).toLocaleString('en-GB')} a year` : null].filter(Boolean).join(' · ') || undefined : undefined, documentId: s.title?.leaseDocumentId ?? undefined, focus: 'title' },
      { label: 'Management pack (LPE1)', status: s.managementPack?.status ?? 'not_started', documentId: s.managementPack?.documentId, focus: 'management_pack' },
      ...(buyer ? [{ label: 'Notice of assignment', status: s.postCompletion.noticeOfAssignmentAt ? 'sent' : 'not_started' }] : []),
    ],
    actions: <>
      {['pre_contract', 'contract_review', 'pre_exchange'].includes(s.stage) && s.managementPack?.status === 'not_started' && <button className="ep-btn primary" disabled={busy} onClick={() => form({ title: 'Management Pack Requested', submitLabel: 'Record', fields: [{ key: 'from', label: 'Asked of', required: true, initial: seller ? '' : "The seller's solicitor", placeholder: 'The managing agent or landlord' }], run: (v) => cmd({ type: 'management_pack_requested', from: v.from }) })}>Management Pack Requested</button>}
      {buyer && completed && !s.postCompletion.noticeOfAssignmentAt && act('leasehold', 'notice_of_assignment_served', 'Notice of Assignment Served')}
    </> });

  if (p.hasExchange) {
    const contractTask = Object.values(s.decisions ?? {}).some((d) => d.kind === 'contract' && d.status === 'pending');
    const openSigning = <button type="button" className="ep-btn" disabled={busy} onClick={() => { setOpenLane('signing'); requestAnimationFrame(() => document.getElementById('lane-signing')?.scrollIntoView({ behavior: 'smooth', block: 'center' })); }}>Open Signing</button>;
    const live = !exchanged && !completed && ['contract_review', 'pre_exchange'].includes(s.stage);
    lane({ id: 'exchange', order: 'sequence', title: seller ? 'Contract pack & exchange' : 'Contract & exchange', state: exchanged ? 'done' : s.stage === 'pre_exchange' ? (s.exchange.conditionsMet ? 'open' : 'blocked') : 'idle', note: exchanged ? `exchanged ${fmtDay(s.exchange.exchangedAt)} · completion ${s.exchange.completionDate}` : s.targetExchangeDate ? `target exchange ${fmtDay(s.targetExchangeDate)}` : undefined,
      tiles: [
        ...(seller ? [{ label: 'Contract pack', status: s.contractPack?.sentAt ? 'sent' : 'not_started', detail: s.contractPack?.sentAt ? `sent ${fmtDay(s.contractPack.sentAt)}` : forms.status !== 'received' ? 'waits for the property forms' : s.title.status === 'awaiting' ? 'waits for the official copies' : undefined,
          action: !s.contractPack?.sentAt && atLeast('pre_contract') && !completed ? act('exchange', 'contract_pack_sent', 'Record Sent', {}, { primary: true, disabled: forms.status !== 'received' || s.title.status === 'awaiting' }) : undefined }] : []),
        { label: 'Contract approved', status: s.readiness.contractApprovedAt ? 'approved' : contractTask ? 'awaiting' : 'not_started',
          detail: s.readiness.contractApprovedAt ? fmtDay(s.readiness.contractApprovedAt) : buyer ? (contractTask ? 'on the Tasks tab to approve' : s.readiness.contractDocumentId ? 'goes on the Tasks tab at contract review' : 'waits for the contract') : undefined,
          action: seller && live && !s.readiness.contractApprovedAt ? act('exchange', 'contract_approved', 'Record Approved') : undefined },
        { label: 'Contract signed', status: s.readiness.signedContractHeldAt ? 'signed' : s.signing?.packSentAt ? 'with_client' : 'not_started', detail: s.readiness.signedContractHeldAt ? `signed copy on file ${fmtDay(s.readiness.signedContractHeldAt)}` : 'goes out in the signing pack once approved; recorded under Signing',
          action: !s.readiness.signedContractHeldAt && !exchanged && s.readiness.contractApprovedAt ? openSigning : undefined },
        ...(buyer ? [{ label: 'Deposit', status: s.deposit.received ? 'received' : 'awaiting', action: live && !s.deposit.received ? act('exchange', 'deposit_received', 'Record Received') : undefined }] : []),
        ...(s.requireExchangeAuthority ? [{ label: "Client's authority to exchange", status: s.clientDecisions?.exchange_authority?.decision === 'authorised' ? 'done' : 'not_started',
          action: live && s.clientDecisions?.exchange_authority?.decision !== 'authorised' ? authorityAction() : undefined }] : []),
        { label: 'Exchange', status: exchanged ? 'done' : s.exchange.conditionsMet ? 'approved' : 'awaiting', detail: exchanged ? undefined : s.exchange.conditionsMet ? 'everything is in place; exchange when the client instructs' : 'waits on every item above and the client\'s go-ahead',
          action: s.stage === 'pre_exchange' && s.exchange.conditionsMet && !exchanged ? <>
            {act('exchange', 'contracts_exchanged', 'Contracts Exchanged', {}, { primary: true })}
            {s.exchange.release && Date.parse(s.exchange.release.until) > Date.now()
              ? act('exchange', 'formula_c_release_lapsed', `Release Until ${new Date(s.exchange.release.until).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })} Lapsed`)
              : act('exchange', 'formula_c_release_given', 'Give Formula C Release')}
          </> : undefined },
        ...(exchanged || s.stage === 'pre_exchange' ? [{ label: 'Completion statement', status: s.completion.statementGeneratedAt ? 'done' : 'not_started',
          action: completed || s.completion.statementGeneratedAt ? undefined : <>
            <button className="ep-btn" disabled={busy} onClick={() => cmd({ type: 'draft_completion_statement' })}>Draft</button>
            {s.stage === 'exchanged' && act('exchange', 'completion_statement_generated', 'Record Produced', {}, { primary: true })}
          </> }] : []),
      ] });
  }

  // Signing: every deed the client signs, wet ink or electronic, with the signed copy as the gate.
  {
    const sg = s.signing ?? { packSentAt: null, documents: [], methods: {}, envelopes: {} };
    const toSign: Array<'contract' | 'transfer' | 'mortgage_deed' | 'deed_of_trust'> = [];
    if (p.hasExchange && (buyer || seller) && (s.readiness.contractApprovedAt || s.readiness.signedContractHeldAt)) toSign.push('contract');
    if (seller || toe || job?.deed || (buyer && (parties >= 2 || (s.title?.facts as { covenants?: unknown[] } | null)?.covenants?.length))) toSign.push('transfer');
    if (s.hasLender && (buyer || remo)) toSign.push('mortgage_deed');
    if (tic) toSign.push('deed_of_trust');
    const LABEL = { contract: 'Contract', transfer: job?.deed ? asHeading(job.deed) : 'Transfer (TR1)', mortgage_deed: 'Mortgage deed', deed_of_trust: 'Declaration of trust' } as const;
    const CMD = { contract: 'signed_contract_held', transfer: 'transfer_deed_executed', mortgage_deed: 'mortgage_deed_executed', deed_of_trust: 'deed_of_trust_executed' } as const;
    const done = (d: keyof typeof LABEL) => (d === 'contract' ? s.readiness.signedContractHeldAt : d === 'transfer' ? deeds.transferDeedAt : d === 'mortgage_deed' ? deeds.mortgageDeedAt : deeds.deedOfTrustAt);
    const extra = (d: keyof typeof LABEL): Record<string, unknown> => (d === 'contract' ? {} : d === 'transfer' ? { witnessed: true, parties: s.partyNames?.length ? s.partyNames : undefined } : d === 'mortgage_deed' ? { witnessed: true } : { parties: s.partyNames, shares: deedShares });
    if (toSign.length) lane({
      id: 'signing', title: 'Signing', holds: 'Holds Completion', order: 'parallel',
      state: toSign.every((d) => done(d)) ? 'done' : sg.packSentAt ? 'open' : 'idle',
      note: toSign.every((d) => done(d)) ? 'every deed signed and on file' : sg.packSentAt ? `pack sent ${fmtDay(sg.packSentAt)}` : job ? 'sent once it is agreed' : p.hasExchange ? 'sent once the contract is approved' : 'sent once the title is checked',
      tiles: toSign.map((d) => {
        const method = sg.methods[d] ?? 'wet';
        const env = sg.envelopes[d];
        const signed = done(d);
        return {
          label: LABEL[d],
          status: signed ? 'signed' : env ? 'out_for_e_signature' : sg.packSentAt ? 'with_client' : 'not_sent',
          detail: signed ? `signed copy on file ${fmtDay(signed)}` : method === 'electronic' ? `electronic${env ? ` via ${env.provider}` : ''}` : 'wet ink · original posted back to us',
          action: signed || completed ? undefined : <>
            {act('signing', CMD[d], 'Record Signed Copy', extra(d), { primary: !!sg.packSentAt })}
            {!env && <button className="ep-btn" disabled={busy} onClick={() => cmd({ type: 'set_signing_method', document: d, method: method === 'wet' ? 'electronic' : 'wet' })}>{method === 'wet' ? 'Sign Electronically' : 'Wet Ink Instead'}</button>}
          </>,
        };
      }),
      actions: !completed && toSign.some((d) => !done(d)) ? <>
        <button className="ep-btn primary" disabled={busy || packBusy} onClick={() => void sendPack()}>{packBusy ? <Spin>Sending…</Spin> : sg.packSentAt ? 'Send The Pack Again' : 'Send Signing Pack'}</button>
        {packNote && <span className="ep-note">{packNote}</span>}
      </> : null,
    });
  }

  if (buyer || remo) {
    const pc = s.preCompletion ?? { insuranceConfirmedAt: null, insurer: null, prioritySearchAt: null, prioritySearchExpiresAt: null, bankruptcySearchAt: null };
    const all = !!(pc.bankruptcySearchAt && pc.prioritySearchAt && pc.insuranceConfirmedAt);
    const os1Expired = !!(pc.prioritySearchExpiresAt && Date.parse(pc.prioritySearchExpiresAt) < Date.now() && !completed);
    const live = !completed && (atLeast('exchanged') || (remo && atLeast('pre_contract')));
    lane({ id: 'pre_completion_checks', title: s.hasLender ? "Lender's completion requirements" : 'Pre-completion checks', holds: (buyer || remo) && s.hasLender ? 'Holds Completion' : undefined, state: all && !os1Expired && (!s.hasLender || deeds.certificateOfTitleAt) ? 'done' : s.stage === 'pre_completion' ? (s.hasLender ? 'blocked' : 'open') : exchanged ? 'open' : 'idle', note: s.hasLender ? 'after exchange, in the days before completion' : 'good practice; not a gate without a lender',
      tiles: [
        ...(s.hasLender ? [{ label: 'Certificate of title', status: deeds.certificateOfTitleAt ? 'sent' : 'not_started', detail: deeds.certificateOfTitleAt ? `sent ${fmtDay(deeds.certificateOfTitleAt)}` : (s.exchange.completionDate ?? (remo ? s.targetCompletionDate : null)) ? `due ${fmtDay(workingDaysBefore((s.exchange.completionDate ?? s.targetCompletionDate)!, 5))}, 5 working days before completion; releases the advance` : "5 working days before completion, through the lender's portal; releases the advance",
          action: !deeds.certificateOfTitleAt && live && resolved(s.mortgage.status) ? act('pre_completion_checks', 'certificate_of_title_sent', 'Record Submitted', {}, { primary: true }) : undefined }] : []),
        { label: 'Bankruptcy search (K16)', status: pc.bankruptcySearchAt ? 'done' : 'not_started', detail: pc.bankruptcySearchAt ? `clear ${fmtDay(pc.bankruptcySearchAt)}` : 'against every borrower, close to completion',
          action: !pc.bankruptcySearchAt && live ? act('pre_completion_checks', 'bankruptcy_search_clear', 'Record Clear', { subjects: s.partyNames?.length ? s.partyNames : undefined }) : undefined },
        { label: 'Priority search (OS1)', status: pc.prioritySearchAt ? (os1Expired ? 'expired' : 'done') : 'not_started', detail: pc.prioritySearchExpiresAt ? `priority to ${pc.prioritySearchExpiresAt}` : '30 working days of priority: made just before completion so it covers registration' },
        { label: 'Buildings insurance', status: pc.insuranceConfirmedAt ? 'done' : 'not_started', detail: pc.insurer ?? 'from exchange: the client is asked for the schedule',
          action: !pc.insuranceConfirmedAt && live ? act('pre_completion_checks', 'buildings_insurance_confirmed', 'Record Insurance') : undefined },
      ] });
  }

  {
    const needsRequest = p.fundsFrom.includes('lender') || p.fundsFrom.includes('client');
    lane({ id: 'completion', order: 'sequence', title: 'Completion & money', state: completed ? (seller && !paidTo('client') ? 'open' : 'done') : s.stage === 'pre_completion' ? 'open' : 'idle', note: completed ? `completed ${fmtDay(s.completion.confirmedAt)}` : p.fundsFrom.length ? `money from: ${p.fundsFrom.map((f) => pretty(f)).join(', ')}` : undefined,
      tiles: [
        ...(p.fundsFrom.includes('lender') ? [{ label: remo ? 'Advance from the new lender' : 'Lender funds', status: s.completion.fundsReceivedAt ? 'received' : openWaits.some((w) => w.key === 'funds' && w.subject === 'lender') ? 'requested' : 'not_started' }] : []),
        ...(p.fundsFrom.includes('client') ? [{ label: "Client's balance", status: s.completion.fundsReceivedAt ? 'received' : openWaits.some((w) => w.key === 'funds' && w.subject === 'client') ? 'requested' : 'not_started' }] : []),
        ...(p.fundsFrom.includes('buyer_solicitor') ? [{ label: "Completion monies from the buyer's solicitor", status: s.completion.fundsReceivedAt ? 'received' : 'awaiting' }] : []),
        ...(p.fundsFrom.includes('incoming_owner') && (s.considerationPennies ?? 0) > 0 ? [{ label: `Consideration from the incoming owner · ${gbp(s.considerationPennies)}`, status: s.completion.fundsReceivedAt ? 'received' : 'awaiting' }] : []),
        ...(buyer ? [{ label: "Completion payment to the seller's solicitor", status: paidTo('seller_solicitor', 'completion_monies') ? 'approved' : 'not_started' }] : []),
        { label: 'Completion', status: completed ? 'done' : 'not_started', detail: completed ? fmtDay(s.completion.confirmedAt) : undefined },
        ...(seller && completed ? [{ label: 'Balance to the client', status: paidTo('client') ? 'approved' : 'not_started' }] : []),
      ],
      actions: s.stage === 'pre_completion' && !completed ? <>
        {p.fundsFrom.includes('client') && !openWaits.some((w) => w.key === 'funds' && w.subject === 'client') && !s.completion.fundsReceivedAt && act('completion', 'funds_requested', 'Request Client Funds', { fromRole: 'client', amountPennies: askFor('client') })}
        {p.fundsFrom.includes('isa_provider') && !openWaits.some((w) => w.key === 'funds' && w.subject === 'isa_provider') && !s.completion.fundsReceivedAt && act('completion', 'funds_requested', 'Request The ISA Bonus', { fromRole: 'isa_provider' })}
        {openWaits.filter((w) => w.key === 'funds').map((w) => <span key={w.subject}>{act('completion', 'funds_received', `${pretty(w.subject)} Funds Received`, { fromRole: w.subject })}</span>)}
        {p.fundsFrom.includes('buyer_solicitor') && !s.completion.fundsReceivedAt && act('completion', 'funds_received', "Completion Monies Received from the Buyer's Solicitor", { fromRole: 'buyer_solicitor' }, { primary: true })}
        {p.fundsFrom.includes('incoming_owner') && (s.considerationPennies ?? 0) > 0 && !s.completion.fundsReceivedAt && act('completion', 'funds_received', 'Consideration Received', { fromRole: 'incoming_owner' }, { primary: true })}
        {buyer && !paidTo('seller_solicitor', 'completion_monies') && authorise('seller_solicitor', 'completion_monies', 'Completion Payment')}
        {act('completion', 'completion_confirmed', 'Completion Confirmed', {}, { primary: true })}
        {s.exchange.completionDate && s.exchange.completionDate < new Date().toISOString().slice(0, 10) && !s.noticeToComplete && <BusyButton className="ep-btn" busyLabel="Drafting…" doneLabel="Drafted" disabled={busy} onClick={() => cmd({ type: 'draft_notice_to_complete' })}>Draft Notice To Complete</BusyButton>}
      </> : seller && completed && !paidTo('client') ? authorise('client', 'other', 'Balance To Client') : null });
  }

  lane({ id: 'registration', order: 'sequence', title: p.registration === 'ap1' ? 'Registration' : 'Discharge & close', state: closed ? 'done' : atLeast('completed') ? 'open' : 'idle', note: p.registration === 'ap1' ? 'SDLT within 14 days; AP1 within the priority period' : "the buyer's solicitor registers; we see the charge discharged and close",
    tiles: [
      ...(p.registration === 'ap1' && (buyer || toe) ? [{ label: 'SDLT', status: s.postCompletion.sdltSubmittedAt ? 'sent' : s.sdltNotRequiredAt ? 'not_required' : 'not_started', detail: view.sdlt ? `estimate ${gbp(view.sdlt.estimatePennies)} · ${view.sdlt.basis}${view.sdlt.declared ? '' : ' (no basis declared)'}` : undefined }] : []),
      ...(p.registration === 'ap1' ? [{ label: 'AP1', status: s.postCompletion.ap1ConfirmedAt ? 'done' : s.postCompletion.ap1SubmittedAt ? 'requested' : 'not_started', detail: s.postCompletion.ap1ConfirmedAt ? `registered ${fmtDay(s.postCompletion.ap1ConfirmedAt)}` : undefined }] : []),
      ...(redemptionApplies ? [{ label: 'Discharge (DS1 / e-DS1)', status: red.status === 'discharged' ? 'discharged' : red.status === 'redeemed' ? 'awaiting' : 'not_started' }] : []),
      { label: 'File', status: closed ? 'done' : 'not_started', detail: closed ? `closed ${fmtDay(s.closedAt)}` : undefined },
    ],
    actions: atLeast('completed') && !closed ? <>
      {p.registration === 'ap1' && !s.postCompletion.sdltSubmittedAt && !s.sdltNotRequiredAt && act('registration', 'sdlt_submitted', 'SDLT Return Filed')}
      {p.registration === 'ap1' && !s.postCompletion.sdltSubmittedAt && !s.sdltNotRequiredAt && <button className="ep-btn" disabled={busy} onClick={() => form({ title: 'No SDLT Return Due', submitLabel: 'Record', fields: [{ key: 'reason', label: 'Why no return is due', kind: 'textarea', required: true }], run: (v) => cmd({ type: 'sdlt_not_required', reason: v.reason }) })}>No SDLT Return Due</button>}
      {p.registration === 'ap1' && !s.postCompletion.ap1SubmittedAt && act('registration', 'ap1_submitted', 'AP1 Lodged')}
      {p.registration === 'ap1' && s.postCompletion.ap1SubmittedAt && !s.postCompletion.ap1ConfirmedAt && act('registration', 'ap1_confirmed', 'Registration Confirmed', {}, { primary: true })}
      {redemptionApplies && red.status === 'redeemed' && act('registration', 'discharge_confirmed', 'Discharge Confirmed', {}, { primary: true })}
      {s.stage === 'post_completion' && <button className="ep-btn" disabled={busy} onClick={() => { if (window.confirm('Close the file? Nothing further can be recorded except corrections.')) void cmd({ type: 'close_matter' }); }}>Close File</button>}
    </> : null });

  // A sub-block with a decision waiting on it links straight to that decision.
  const linkFor = (x: Tile): string | undefined => {
    const subj = x.key?.startsWith('search:') ? x.key.slice(7) : /^Enquiry (\S+)/.exec(x.label)?.[1] ?? null;
    const kind = x.key?.startsWith('search:') ? 'search' : x.label.startsWith('Enquiry ') ? 'enquiry' : x.label.startsWith('ID/AML') ? 'id_check' : x.label.startsWith('Offer') ? 'mortgage' : x.label.startsWith('Official copies') ? 'title' : x.label.startsWith('Report on title') ? 'report_on_title' : x.label.startsWith('Proof of funds') ? 'proof_of_funds' : x.label.startsWith('Management pack') ? 'management_pack' : null;
    const d = kind ? view.pendingDecisions.find((dd) => dd.kind === kind && (!subj || (dd.subject ?? '').split(':').pop() === subj)) : null;
    return d ? `/conveyi/decisions/${d.eventId}` : undefined;
  };
  for (const l of lanes) for (const x of l.tiles) if (!x.href) x.href = linkFor(x);
  const current = openLane === undefined ? (lanes.find((l) => l.state === 'blocked') ?? lanes.find((l) => l.state === 'open'))?.id ?? null : openLane;
  const toggle = (l: LaneDef) => setOpenLane(current === l.id ? null : l.id);

  return (
    <div className="ep" onClickCapture={(e) => { const l = (e.target as HTMLElement).closest('[data-lane]'); if (l) setActiveLane(l.getAttribute('data-lane')); }}>
      <style>{WORK_CSS}</style>
      {section !== 'step' && s.manualHandling.required && <div className="ep-err" style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}><span>Manual mode: {pretty(s.manualHandling.reason ?? '')}.</span><button className="ep-btn" style={{ margin: '0 0 0 auto' }} disabled={busy} onClick={() => { const r = window.prompt('Resume automation on this case? Say why (e.g. the tenure is confirmed freehold).'); if (r && r.trim().length >= 3) void cmd({ type: 'resume_automation', reason: r.trim() }); }}>Resume Automation</button></div>}

      {section === 'flow' && <Flow tiers={PHASES.map((ph) => ({ id: ph.id, label: ph.id === 'contract' && !p.hasExchange ? 'Signing' : ph.label, items: ph.lanes.map((id) => lanes.find((l) => l.id === id)).filter((l): l is LaneDef => !!l), unfed: new Set(ph.unfed ?? []), feeds: ph.feeds })).filter((c) => c.items.length)} current={current} toggle={toggle} noticeFor={noticeFor} transactionType={view.state.transactionType ?? null} />}
      {section === 'flow' && (
        <div className="ep-legend" aria-label="Legend">
          <span><i className="ep-who"><User size={10} /></i>Sign-off</span>
          <span><i className="ep-who doc"><FileText size={10} /></i>Creates a document</span>
          <span><i className="ep-who"><Lock size={10} /></i>Holds a later gate</span>
          <span><i className="ep-who"><Mail size={10} /></i>Sends an email</span>
        </div>
      )}

      {sheetDialog}
      {quick && <div className={inPlace ? 'ep-inplace' : 'ep-veil'} onMouseDown={(e) => { if (!inPlace && e.target === e.currentTarget && !busy) setQuick(null); }}><QuickForm spec={quick} busy={busy} onCancel={() => setQuick(null)} /></div>}
      {readDialog}

      {section === 'step' && stepKey && (
        // While its form is open, the form is the step: the button that opened it would say the same thing again.
        <div style={{ display: sheet ? 'none' : 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          {capture(() => dueAction(stepKey)) ?? <a className="ep-btn" style={{ margin: 0 }} href={`${paths.matter(matterId)}?tab=tasks`}>Open Case</a>}
        </div>
      )}
      {section === 'step' && stepKey && upMsg[stepKey] && <div className={`ep-upmsg${upMsg[stepKey].ok ? ' ok' : ''}`}>{upMsg[stepKey].text}</div>}
      {section === 'wait' && stepKey && (() => {
        const at = stepKey.indexOf(':');
        const key = at < 0 ? stepKey : stepKey.slice(0, at), subject = at < 0 ? '' : stepKey.slice(at + 1);
        const mk = `wait:${key}:${subject}`;
        return <>
          <div style={{ display: sheet ? 'none' : 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>{capture(() => waitAction(key, subject)) ?? <a className="ep-btn" style={{ margin: 0 }} href={`${paths.matter(matterId)}?tab=tasks`}>Open Case</a>}</div>
          {upMsg[mk] && <div className={`ep-upmsg${upMsg[mk].ok ? ' ok' : ''}`}>{upMsg[mk].text}</div>}
        </>;
      })()}

      {section === 'todo' && (<>
        <style>{STEADY_CSS}</style>
        {dues.rows.length > 0 && (
          <div className="ep-grid" style={{ marginBottom: 12 }}>
            {dues.rows.map(({ item: d, gone }) => gone ? <div key={d.key} className="ep-tile st-gone"><b style={{ color: '#64748b' }}>{d.title}</b><DoneMark gone={gone} /></div> : (
              <div key={d.key} className="ep-tile">
                <b>{d.title}</b>
                {d.dueDate && <span className="d" style={{ display: 'block', color: d.dueDate < new Date().toISOString().slice(0, 10) ? '#b91c1c' : '#b45309', fontWeight: 600 }}>By {fmtDay(d.dueDate)}</span>}
                <div className="acts" style={{ marginTop: 6, display: 'flex', gap: 6, flexWrap: 'wrap' }}>{dueAction(d.key) ?? <a className="ep-btn" style={{ margin: 0 }} href={`${paths.matter(matterId)}?tab=tasks`}>Open Case</a>}</div>
                {upMsg[d.key] && <div className={`ep-upmsg${upMsg[d.key].ok ? ' ok' : ''}`}>{upMsg[d.key].text}</div>}
              </div>
            ))}
          </div>
        )}
        <DecisionFeed api={api} matterId={matterId} onResolved={onChanged} hideWhenEmpty />
        {sawIssues.current && <div style={{ margin: '14px 0 0' }}><IssuesPanel api={api} state={s as never} busy={busy} cmd={cmd} onChanged={onChanged} err={err} /></div>}
      </>)}

      {section === 'tasks' && (<>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}><div className="ep-sec" style={{ marginRight: 'auto' }}>To Do ({view.pendingDecisions.length + (view.due?.length ?? 0)})</div>{buyer && !exchanged && <RaiseEnquiry busy={busy} cmd={cmd} nextId={`E${Object.values(s.enquiries ?? {}).reduce((m, q) => Math.max(m, Number(/^E(\d+)$/i.exec(q.enquiryId)?.[1] ?? 0)), 0) + 1}`} />}<AddNote busy={busy} cmd={cmd} /></div>
      {disErr && <div className="eg-err">{disErr}</div>}
      <style>{STEADY_CSS}</style>
      <NewTasks n={dues.held} onShow={dues.show} />
      {dues.rows.length > 0 && (
        <div className="ep-dues">
          {dues.rows.map(({ item: d, gone }) => gone ? (
            <div key={d.key} className="ep-due st-gone"><div className="ep-due-h"><b style={{ color: '#64748b' }}>{d.title}</b><DoneMark gone={{ ...gone, word: goneSteps.has(d.key) ? 'Deleted' : 'Done' }} /></div>{d.detail && <span className="d">{d.detail}</span>}</div>
          ) : (
            <div key={d.key} className="ep-due">
              <div className="ep-due-h">
                <b>{d.title}</b>
                {d.dueDate && <span style={{ fontSize: 12, color: d.dueDate < new Date().toISOString().slice(0, 10) ? '#b91c1c' : '#b45309', fontWeight: 600 }}>By {fmtDay(d.dueDate)}</span>}
                <div className="acts" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>{dueAction(d.key)}</div>
                {d.stillNeeded ? <span style={{ fontSize: 12, fontWeight: 700, color: '#b45309', whiteSpace: 'nowrap' }}>Deleted, Still Needed</span> : <DismissButton onClick={() => void dismissStep(d.key, d.title)} />}
              </div>
              {d.detail && <span className="d">{d.detail}</span>}
              {upMsg[d.key] && <div className={`ep-upmsg${upMsg[d.key].ok ? ' ok' : ''}`}>{upMsg[d.key].text}</div>}
            </div>
          ))}
        </div>
      )}
      <DecisionFeed api={api} matterId={matterId} onResolved={onChanged} onDismissed={() => { setDisTick((n) => n + 1); onChanged?.(); }} reloadKey={restoreTick} hideWhenEmpty={(view.due?.length ?? 0) > 0 || Object.values(s.issues ?? {}).some((i) => i.status === 'open' || i.status === 'negotiating')} />
      <div style={{ margin: '14px 0' }}><IssuesPanel api={api} state={s as never} busy={busy} cmd={cmd} onChanged={onChanged} err={err} raiseButton={false} /></div>
      <DismissedTasks api={api} matterId={matterId} reloadKey={disTick} onRestored={() => { setGoneSteps(new Set()); setRestoreTick((n) => n + 1); onChanged?.(); }} />

      {waits.rows.length > 0 && (
        <>
          <div className="ep-sec">Waiting On Others ({asked.length})</div>
          <div className="ep-grid">
            {waits.rows.map(({ item: w, gone }) => {
              if (gone) return <div key={`${w.key}:${w.subject}`} className="ep-tile st-gone"><b style={{ color: '#64748b' }}>{cap(w.key)}</b><DoneMark gone={gone} /></div>;
              const who = w.chase ? (WAIT_PARTY[w.chase.recipientRole] ?? w.chase.recipientRole.replace(/_/g, ' ')) : null;
              const proposes = (view.levels?.chase ?? 'propose') === 'propose';
              const chased = w.chasesSentAt.length;
              const lastChase = chased ? w.chasesSentAt[chased - 1] : null;
              const wk = `${w.key}:${w.subject}`;
              const justSent = chaseSent[wk] != null;
              return (
                <div key={`${w.key}:${w.subject}`} className="ep-tile">
                  <b>{cap(w.key)}{w.subject && !/^[0-9a-f-]{20,}$/i.test(w.subject) ? ` · ${w.subject}` : ''}{who ? <span style={{ fontWeight: 500, color: '#64748b' }}> from {who}</span> : null}</b>
                  <span className="d" style={{ display: 'block' }}>{w.fromBefore ? 'Outstanding when taken on' : 'Asked'} {fmtDay(w.openedAt)}{!w.fromBefore && w.openedBy && view.people?.[w.openedBy] ? ` by ${view.people[w.openedBy]}` : ''}{w.escalations.some((e) => !e.resolvedAt) ? ' · escalated' : ''}</span>
                  {lastChase && <span style={{ display: 'block', fontSize: 12, fontWeight: 600, color: '#334155' }}>Last chased {fmtWhen(lastChase)}{w.lastChasedBy ? ` by ${w.lastChasedBy}` : ''}{chased > 1 ? ` · ${chased} chases` : ''}</span>}
                  {w.chase ? (
                    <span className="d" style={{ display: 'block', color: w.chase.dueInWorkingDays <= 0 ? '#b45309' : undefined }}>
                      {w.chase.dueInWorkingDays > 0
                        ? `${proposes ? 'A chase is proposed to you' : 'The system chases them'} on ${fmtDay(w.chase.dueDate)} (${w.chase.dueInWorkingDays} working day${w.chase.dueInWorkingDays === 1 ? '' : 's'})`
                        : proposes ? 'Chase due: it is proposed to you on the next sweep' : 'Chase due: it goes on the next sweep'}
                    </span>
                  ) : <span className="d" style={{ display: 'block' }}>No further chase scheduled</span>}
                  <div className="acts" style={{ marginTop: 4, display: 'flex', gap: 6, flexWrap: 'wrap' }}>{waitAction(w.key, w.subject)}<button className="ep-btn" style={{ margin: 0, padding: '3px 9px', fontSize: 11.5, ...(justSent ? { background: '#16a34a', borderColor: '#16a34a', color: '#fff' } : {}) }} disabled={busy || !w.chase || justSent || chasing === wk} onClick={async () => { setChasing(wk); setChaseFailed(null); const ok = await cmd({ type: 'chase_now', waitKey: w.key, subject: w.subject || null }); setChasing(null); if (ok) setChaseSent((m) => ({ ...m, [wk]: Date.now() })); else setChaseFailed(wk); }}>{justSent ? <><Check size={12} /> Sent</> : chasing === wk ? <Spin>Sending…</Spin> : chased ? 'Chase Again' : 'Chase Now'}</button></div>
                  {upMsg[`wait:${w.key}:${w.subject}`] && <div className={`ep-upmsg${upMsg[`wait:${w.key}:${w.subject}`].ok ? ' ok' : ''}`}>{upMsg[`wait:${w.key}:${w.subject}`].text}</div>}
                  {chaseFailed === wk && notice?.kind === 'err' && <div style={{ display: 'flex', alignItems: 'flex-start', gap: 6, marginTop: 4, fontSize: 12, color: '#b91c1c' }}><span style={{ flex: 1 }}>Not sent: {notice.text}</span><button type="button" aria-label="Dismiss" onClick={() => setChaseFailed(null)} style={{ border: 0, background: 'none', color: '#b91c1c', cursor: 'pointer', padding: 0, lineHeight: 0 }}><X size={16} /></button></div>}
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* ── Money: payee bank details ── */}
      <div className="ep-sec">Bank Details</div>
      <div className="ep-block" style={{ background: '#fff', borderColor: '#e6e8ee' }} data-lane="money">
        {Object.values(s.bankDetails).length === 0 && <div className="ep-note">No bank details on file.</div>}
        {Object.values(s.bankDetails).sort((a, b) => b.recordedAt.localeCompare(a.recordedAt)).map((b) => (
          <div key={b.id} className="ep-row">
            <b style={{ minWidth: 150 }}>{titleCase(pretty(b.payeeKind))}{b.payeeRef && b.payeeRef.toLowerCase() !== pretty(b.payeeKind).toLowerCase() ? ` · ${b.payeeRef}` : ''}</b>
            <span style={{ fontFamily: 'ui-monospace, Menlo, monospace' }}>{b.details.sortCode.replace(/(\d{2})(\d{2})(\d{2})/, '$1-$2-$3')} ····{b.details.accountNumber.slice(-4)}</span>
            {b.details.accountName.toLowerCase() !== pretty(b.payeeKind).toLowerCase() && <span>{b.details.accountName}</span>}
            <Pill s={b.status === 'unverified' ? 'unverified' : b.status} />
            <span className="ep-note">via {b.sourceChannel} {fmtDay(b.recordedAt)}{b.verificationMethod ? ` · verified by ${pretty(b.verificationMethod)}${b.verificationRef ? ` (${b.verificationRef})` : ''}` : ''}</span>
          </div>
        ))}
        {!closed && <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginTop: 8 }}>
          <select className="ep-input" value={bd.payeeKind} onChange={(e) => setBd({ ...bd, payeeKind: e.target.value })}>
            {payees.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
          <input className="ep-input" placeholder="Who (Firm / Contact)" value={bd.payeeRef} onChange={(e) => setBd({ ...bd, payeeRef: e.target.value })} style={{ width: 150 }} />
          <input className="ep-input" placeholder="Account Name" value={bd.accountName} onChange={(e) => setBd({ ...bd, accountName: e.target.value })} style={{ width: 160 }} />
          <input className="ep-input" placeholder="Sort Code (6 Digits)" value={bd.sortCode} onChange={(e) => setBd({ ...bd, sortCode: e.target.value.replace(/\D/g, '') })} style={{ width: 130 }} maxLength={6} />
          <input className="ep-input" placeholder="Account No. (8 Digits)" value={bd.accountNumber} onChange={(e) => setBd({ ...bd, accountNumber: e.target.value.replace(/\D/g, '') })} style={{ width: 150 }} maxLength={8} />
          <select className="ep-input" value={bd.sourceChannel} onChange={(e) => setBd({ ...bd, sourceChannel: e.target.value })}>
            {([['email', 'By Email'], ['portal', 'By Portal'], ['phone', 'By Phone'], ['letter', 'By Letter'], ['in_person', 'In Person'], ['manual', 'Entered By Hand'], ['provider', 'From A Provider']] as const).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
          <button className="ep-btn" style={{ margin: 0 }} disabled={busy || !bd.accountName || bd.sortCode.length !== 6 || bd.accountNumber.length !== 8} onClick={() => { void cmd({ type: 'record_bank_details', payeeKind: bd.payeeKind, payeeRef: bd.payeeRef || null, details: { sortCode: bd.sortCode, accountNumber: bd.accountNumber, accountName: bd.accountName, firmName: bd.firmName || null }, sourceChannel: bd.sourceChannel }); setBd({ ...bd, accountName: '', sortCode: '', accountNumber: '' }); }}>Record Details</button>
        </div>}
        <NoticeBox n={noticeFor('money')} />
        {s.money && Object.keys({ ...s.money.requested, ...s.money.received }).length > 0 && <div style={{ marginTop: 8, fontSize: 12.5 }}><b>Money in:</b> {Object.keys({ ...s.money.requested, ...s.money.received }).map((r) => `${PAYER[r] ?? pretty(r)} ${gbp(s.money!.received[r] ?? 0)}${s.money!.requested[r] != null ? ` of ${gbp(s.money!.requested[r])}` : ''}`).join(' · ')}{s.money.uncleared.length > 0 ? ` · ${s.money.uncleared.length} not cleared` : ''}</div>}
        {s.money && s.money.refunds.length > 0 && <div style={{ marginTop: 4, fontSize: 12.5 }}><b>Owed back:</b> {s.money.refunds.map((r) => `${r.amountPennies != null ? gbp(r.amountPennies) : 'Amount'} to ${PAYER[r.toRole] ?? pretty(r.toRole)}${r.paidAt ? ` (sent ${fmtDay(r.paidAt)})` : ''}`).join(' · ')}</div>}
        {s.payments.length > 0 && <div style={{ marginTop: 8, fontSize: 12.5 }}><b>Payments authorised:</b> {s.payments.map((x) => `${pretty(x.purpose)} → ${pretty(x.payeeKind)}${x.amountPennies ? ` ${gbp(x.amountPennies)}` : ''} (${fmtDay(x.at)})`).join(' · ')}</div>}
      </div>

      {!closed && !s.abandoned && <div className="ep-sec">Case</div>}
      <div data-lane="case">
        {!s.manualHandling.required && !closed && <button className="ep-btn" disabled={busy} onClick={() => form({ title: 'Take Over Manually', submitLabel: 'Take Over', fields: [{ key: 'reason', label: 'Why', kind: 'textarea', required: true }], run: (v) => cmd({ type: 'mark_manual_handling', reason: v.reason }) })}>Take Over Manually</button>}
        {!completed && !s.abandoned && <button className="ep-btn" disabled={busy} onClick={() => form({ title: 'Abandon Case', submitLabel: 'Abandon Case', danger: true, fields: [{ key: 'reason', label: 'Why', kind: 'select', required: true, options: opt([['client_withdrew', 'The Client Withdrew'], ['seller_withdrew', buyer ? 'The Seller Withdrew' : 'The Buyer Withdrew'], ['chain_collapsed', 'The Chain Collapsed'], ['gazumped', 'Gazumped'], ['survey', 'The Survey'], ['finance_failed', 'The Mortgage Or Money Fell Through'], ['conflict', 'A Conflict Of Interest'], ['other', 'Other']]) }, ...(s.exchange.exchangedAt ? [{ key: 'ground', label: 'How The Contract Ended', kind: 'select' as const, required: true, options: opt(HOW_CONTRACT_ENDED) }] : []), { key: 'detail', label: s.exchange.exchangedAt ? 'What Happened, And The Deposit' : 'Detail', kind: 'textarea', required: !!s.exchange.exchangedAt }], run: (v) => cmd({ type: 'abandon_matter', reason: v.reason, ground: v.ground || undefined, detail: v.detail }) })}>Abandon Case</button>}
      </div>
      <NoticeBox n={noticeFor('case')} />
      </>)}
      {err && !activeLane && <div className="ep-err">{err}</div>}
    </div>
  );
}

export { Pill as WorkPill };
export type { EngineState as WorkState };

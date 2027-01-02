/**
 * How a lender is dealt with (docs/spec/triggers.md, "Lenders"): most take reports, certificates and redemption requests
 * through a portal and not by email. The firm's Lender Directory says which; what would have been emailed becomes a task
 * with the words ready to enter there. With no channel recorded and no address, it is a task too, never a lost message.
 */
import type { CertificateVia } from './types';

export type LenderPurpose = 'report' | 'certificate' | 'redemption';
export interface LenderDealing {
  reportVia?: CertificateVia | null; certificateVia?: CertificateVia | null; redemptionVia?: CertificateVia | null;
  portalUrl?: string | null; panelNumber?: string | null; phone?: string | null;
  /** Working days' notice for the advance. */ noticeDays?: number | null;
  /** Working days an advance may be held after completion is missed. */ returnDays?: number | null;
}
export interface LenderRoute { /** Null: no channel recorded and no address to write to. */ via: CertificateVia | null; lender: string | null; dealing: LenderDealing }
export const VIA_LABEL: Record<CertificateVia, string> = { lender_portal: "Lender's Own Portal", lms: 'LMS', lender_exchange: 'Lender Exchange', email: 'Email Or Post' };

export const aboutRedemption = (template: unknown): boolean => /^(request|chase)_(redemption_statement|discharge)/.test(String(template ?? ''));
const TEMPLATE: Record<string, string> = { request_redemption_statement: 'Request redemption statement from lender', chase_redemption_statement: 'Chase lender: redemption statement', request_lender_consent: "Request lender's consent", chase_discharge: 'Chase lender: discharge of mortgage', request_discharge: 'Request discharge from lender' };
/** The task's title: what the lender is to be told or asked. */
export function submissionTitle(detail: Record<string, unknown>): string {
  const t = String(detail.template ?? ''), s = (k: string) => (typeof detail[k] === 'string' ? (detail[k] as string).trim() : '');
  if (s('reports')) return `Report to lender: ${s('reports')}`;
  if (TEMPLATE[t]) return TEMPLATE[t];
  if (t) return t.startsWith('chase_') ? `Chase lender: ${t.slice(6).replace(/_/g, ' ')}` : `Write to lender: ${t.replace(/^request_/, '').replace(/_/g, ' ')}`;
  return `Write to lender: ${s('subject').split(': ').at(-1)?.replace(/^./, (c) => c.toLowerCase()) || 'message'}`;
}
export const viaWords = (via: CertificateVia | null): string => (via === 'lms' ? 'LMS' : via === 'lender_exchange' ? 'Lender Exchange' : via === 'lender_portal' ? 'portal' : 'no email address');

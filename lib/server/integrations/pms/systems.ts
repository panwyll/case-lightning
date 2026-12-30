/**
 * The case systems with an OAuth API, and how to reach each: its label, whether CONVEYi's app is registered with it
 * (the client id and secret, set once for every firm), and a client for a firm.
 *
 * On the local demo and the hosted dev server, a system with no app registered is served by its in-memory stand-in
 * (clio/mock.ts, actionstep/mock.ts), so Connect, the sync and write-back can be shown without a vendor account. Never
 * in production: there an unregistered system is simply not offered.
 */
import { config } from '../../config';
import { localOnly } from '../../local-demo';
import { ActionstepClient, actionstepOAuth, type ActionstepAppConfig } from '../actionstep/client';
import { MockActionstep } from '../actionstep/mock';
import { ClioClient, clioOAuth, type ClioAppConfig } from '../clio/client';
import { MockClio } from '../clio/mock';
import type { HttpTransport, OAuthConfig, PmsTokenStore } from './http';
import type { PmsApi, PmsSystemKey } from './types';

export const PMS_SYSTEMS: readonly PmsSystemKey[] = ['clio', 'actionstep'];
export const PMS_LABEL: Record<PmsSystemKey, string> = { clio: 'Clio', actionstep: 'Actionstep' };
/** What each calls the kind of work a matter is: the settings page asks which are conveyancing. */
export const PMS_AREA_WORD: Record<PmsSystemKey, { one: string; many: string }> = {
  clio: { one: 'practice area', many: 'practice areas' },
  actionstep: { one: 'action type', many: 'action types' },
};

export function isPmsSystem(s: unknown): s is PmsSystemKey {
  return typeof s === 'string' && (PMS_SYSTEMS as readonly string[]).includes(s);
}

/** CONVEYi's app is registered with the system (and tokens can be stored encrypted). */
export function pmsRegistered(system: PmsSystemKey): boolean {
  if (!config.appEncryptionKey) return false;
  return system === 'clio' ? !!(config.clioClientId && config.clioClientSecret) : !!(config.actionstepClientId && config.actionstepClientSecret);
}

/** Served by the stand-in: the demo, with no app registered. */
export function pmsStandIn(system: PmsSystemKey): boolean {
  return !pmsRegistered(system) && localOnly();
}

/** Offered to the firm at all. */
export function pmsAvailable(system: PmsSystemKey): boolean {
  return pmsRegistered(system) || pmsStandIn(system);
}

const standIns: { clio?: MockClio; actionstep?: MockActionstep } = {};
export function standIn(system: PmsSystemKey): MockClio | MockActionstep {
  if (system === 'clio') return (standIns.clio ??= new MockClio());
  return (standIns.actionstep ??= new MockActionstep());
}

function clioApp(): ClioAppConfig {
  return { clientId: config.clioClientId ?? 'demo', clientSecret: config.clioClientSecret ?? 'demo', redirectUri: config.clioRedirectUri, region: config.clioRegion, host: config.clioHost };
}
function actionstepApp(): ActionstepAppConfig {
  return { clientId: config.actionstepClientId ?? 'demo', clientSecret: config.actionstepClientSecret ?? 'demo', redirectUri: config.actionstepRedirectUri, scopes: config.actionstepScopes?.split(/[\s,]+/).filter(Boolean) ?? null };
}

export function pmsOAuthConfig(system: PmsSystemKey): OAuthConfig {
  return system === 'clio' ? clioOAuth(clioApp()) : actionstepOAuth(actionstepApp());
}

/** Tests and demos can swap in their own transport. */
let transportOverride: ((system: PmsSystemKey) => HttpTransport | undefined) | null = null;
export function setPmsTransport(f: ((system: PmsSystemKey) => HttpTransport | undefined) | null): void {
  transportOverride = f;
}

function transportFor(system: PmsSystemKey): HttpTransport | undefined {
  return transportOverride?.(system) ?? (pmsStandIn(system) ? standIn(system).transport : undefined);
}

export function pmsApiWith(system: PmsSystemKey, tenantId: string, tokens: PmsTokenStore): PmsApi {
  const t = transportFor(system);
  return system === 'clio' ? new ClioClient(clioApp(), tenantId, tokens, t) : new ActionstepClient(actionstepApp(), tenantId, tokens, t);
}

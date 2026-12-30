/** What every Clio and Actionstep route checks first: a system we connect to, offered here. */
import { isPmsSystem, pmsAvailable } from './systems';
import type { PmsSystemKey } from './types';

export async function systemParam(params: Promise<{ system: string }>): Promise<PmsSystemKey> {
  const { system } = await params;
  if (!isPmsSystem(system)) throw Object.assign(new Error('No such case system.'), { status: 404 });
  return system;
}

export function assertAvailable(system: PmsSystemKey): void {
  if (!pmsAvailable(system)) throw Object.assign(new Error('This case system is not set up on CONVEYi yet.'), { status: 503 });
}

/** The OAuth state cookie: one per system, scoped to its routes. */
export const oauthCookie = (system: PmsSystemKey) => `cl_${system}_oauth`;
export const oauthCookiePath = (system: PmsSystemKey) => `/api/v1/integrations/pms/${system}`;

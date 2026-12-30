/** Shared by the Clio, Actionstep and case-system sync tests: tokens kept in memory. */
import type { PmsTokenStore } from '../../../lib/server/integrations/pms/http';
import type { PmsSystemKey, PmsTokens } from '../../../lib/server/integrations/pms/types';

export class MemoryTokens implements PmsTokenStore {
  t = new Map<string, PmsTokens>();
  disconnected: string[] = [];
  async load(tenantId: string, system: PmsSystemKey) { return this.t.get(`${tenantId}:${system}`) ?? null; }
  async save(tenantId: string, system: PmsSystemKey, tokens: PmsTokens) { this.t.set(`${tenantId}:${system}`, tokens); }
  async markDisconnected(_t: string, _s: PmsSystemKey, reason: string) { this.disconnected.push(reason); }
}

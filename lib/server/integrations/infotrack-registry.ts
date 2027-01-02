/** HM Land Registry orders placed on the firm's InfoTrack account: the same three orders, and results, as going direct (hmlr.ts). */
import { InfoTrackError, type InfoTrackClient } from './infotrack';
import { HmlrError, tidyTitle, type RegistryContact, type RegistryGateway, type RegistryKind, type RegistryOrder, type RegistryReply } from './hmlr';

export class InfoTrackRegistry implements RegistryGateway {
  constructor(private client: InfoTrackClient) {}
  async check(): Promise<void> { await this.client.accessToken(); }
  async submit(o: RegistryOrder, _messageId: string, matterRef: string, contact: RegistryContact): Promise<RegistryReply> {
    try {
      const r = o.kind === 'official_copies' ? await this.client.orderOfficialCopies({ matterRef, titleNumber: tidyTitle(o.titleNumber), address: o.property })
        : o.kind === 'k16' ? await this.client.orderCompletionSearch({ matterRef, path: 'orderBankruptcySearch', body: { names: o.names, orderedBy: contact } })
        : await this.client.orderCompletionSearch({ matterRef, path: 'orderPrioritySearch', body: { titleNumber: tidyTitle(o.titleNumber), property: { address: o.property }, searchFrom: o.searchFrom, registeredProprietor: o.proprietor, applicant: o.applicant, priorityType: o.priority, orderedBy: contact } });
      return { status: 'pending', reference: r.reference, expectedAt: null, note: null };
    } catch (err) {
      // A plain refusal ordered nothing; anything else may have arrived.
      const s = err instanceof InfoTrackError ? err.status : 0;
      if (s >= 400 && s < 500 && s !== 429) return { status: 'rejected', code: null, reason: s === 401 || s === 403 ? 'InfoTrack did not accept the sign-in. Check it in Tools.' : (err as Error).message };
      throw new HmlrError((err as Error).message, null, true);
    }
  }
  async collect(kind: RegistryKind, reference: string): Promise<RegistryReply> {
    const o = await this.client.getOrder(reference);
    if (/fail|reject|cancel/i.test(o.status)) return { status: 'rejected', code: null, reason: 'InfoTrack could not complete the order. See InfoTrack for the reason.' };
    if (!/complete|return/i.test(o.status)) return { status: 'pending', reference, expectedAt: null, note: null };
    return { status: 'returned', reference, note: null, files: [{ name: `${kind}.pdf`, bytes: await this.client.downloadDocument(reference, o.documentUrl) }] };
  }
}

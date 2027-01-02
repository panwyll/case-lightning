'use client';
import { BusyButton } from './BusyButton';
import { CS_CSS, FactRows } from './CompletionSheet';
import { fmtDay, pretty } from './types';

export interface PayAccount { id: string; details: { accountName: string; sortCode: string; accountNumber: string }; verifiedAt: string | null; verificationMethod: string | null }
const VERIFIED: Record<string, string> = { phone_callback_known_number: 'By Phone, On A Known Number' };

/**
 * A payment to authorise: who is paid, into which verified account, how much and why, what to quote and by when. CONVEYi
 * moves no money: authorising is the firm's approval for whoever sends it from the bank, and the payment is recorded after.
 */
export function PaymentInstruction({ title, accounts, accountId, onAccount, amount, onAmount, working, reference, by, note, busy, onAuthorise }: {
  title: string;
  accounts: PayAccount[];
  accountId: string;
  onAccount: (id: string) => void;
  amount: string;
  onAmount: (v: string) => void;
  working: string | null;
  reference: string | null;
  by: string | null;
  note: string;
  busy: boolean;
  onAuthorise: (pennies: number) => Promise<unknown>;
}) {
  const a = accounts.find((x) => x.id === accountId) ?? accounts[0];
  const pennies = /\d/.test(amount) ? Math.round(Number(amount.replace(/[£,\s]/g, '')) * 100) : NaN;
  const sort = a.details.sortCode.replace(/\D/g, '').replace(/(\d\d)(?=\d)/g, '$1-');
  return (
    <div className="cs">
      <style>{CS_CSS}</style>
      <div className="cs-form">
        <div className="cs-h">{title}</div>
        {accounts.length > 1 && <div className="cs-row"><div className="cs-k">Account</div><div className="cs-v"><select className="ep-input wide" aria-label="Account" value={a.id} onChange={(e) => onAccount(e.target.value)}>{accounts.map((x) => <option key={x.id} value={x.id}>{x.details.accountName}, ending {x.details.accountNumber.slice(-4)}</option>)}</select></div></div>}
        <FactRows rows={[
          { label: 'Pay To', value: a.details.accountName },
          { label: 'Account', value: `${sort}, ending ${a.details.accountNumber.slice(-4)}`, against: a.verifiedAt ? `Verified ${fmtDay(a.verifiedAt)}${a.verificationMethod ? ` ${VERIFIED[a.verificationMethod] ?? pretty(a.verificationMethod)}` : ''}` : null },
          ...(reference ? [{ label: 'Reference', value: reference }] : []),
          ...(by ? [{ label: 'Pay By', value: by }] : []),
          ...(working ? [{ label: 'Working', value: working }] : []),
        ]} />
        <div className="cs-row"><div className="cs-k">Amount</div><div className="cs-v"><span className="cs-money"><input className="ep-input" inputMode="decimal" aria-label="Amount" value={amount} onChange={(e) => onAmount(e.target.value)} /></span></div></div>
        <div className="cs-a">
          <BusyButton className="ep-btn primary" disabled={busy || !(pennies > 0)} busyLabel="Authorising…" doneLabel="Authorised" onClick={() => onAuthorise(pennies)}>Authorise Payment</BusyButton>
          <span className="cs-read" style={{ margin: 0 }}>{note}</span>
        </div>
      </div>
    </div>
  );
}

/** The demo identity check's reference: the whole of its link, so nobody can guess one (demo-id-check.ts). */
import crypto from 'node:crypto';

export const newDemoReference = (): string => `IDV-${crypto.randomBytes(9).toString('hex')}`;
export const DEMO_REFERENCE = /^IDV-[a-f0-9]{18}$/;

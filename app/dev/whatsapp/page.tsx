import { notFound } from 'next/navigation';
import { localOnly } from '@/lib/server/local-demo';
import { DevPhone } from './DevPhone';

/** Local only: a phone for demos. Be a client or one of the firm's people and message the firm's WhatsApp number. */
export default function DevWhatsAppPage() {
  if (!localOnly()) notFound();
  return <DevPhone />;
}

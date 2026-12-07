'use client';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { ProofOfFundsForm } from '@/app/pof/ProofOfFundsForm';

/**
 * The proof-of-funds form as the client will see it, framed in a send's preview on the Tasks list (signed in,
 * read-only: nothing is issued or submitted). `?m=<matter>&src=decision:<id>|step:<key>` names the send;
 * `?dev=1` (local development only) shows the dev form, for /dev/harness.
 */
function Preview() {
  const q = useSearchParams();
  const m = q.get('m') ?? '';
  const src = q.get('src') ?? '';
  const dev = process.env.NODE_ENV === 'development' && q.get('dev') === '1';
  const url = dev ? '/api/v1/pof/dev-preview-pof-000000' : `/api/v1/matters/${encodeURIComponent(m)}/send-preview/pof?src=${encodeURIComponent(src)}`;
  return <ProofOfFundsForm token="preview" preview={url} />;
}

export default function ProofOfFundsPreviewPage() {
  return <Suspense fallback={null}><Preview /></Suspense>;
}

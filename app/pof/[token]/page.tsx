'use client';
import { useParams } from 'next/navigation';
import { ProofOfFundsForm } from '../ProofOfFundsForm';

/** The client's proof-of-funds form at its secret link (docs/proof-of-funds.md). */
export default function ProofOfFundsPage() {
  const { token } = useParams<{ token: string }>();
  return <ProofOfFundsForm token={token} />;
}

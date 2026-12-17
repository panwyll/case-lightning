import { NavHeader, SiteFooter, ROUTES } from '../../_components/shared';
import { availableSlots, DEMO_HOST, DEMO_MEETING_URL } from '@/lib/server/demo/bookings';
import { DemoScheduler } from './DemoScheduler';
import { TrustCluster } from '../../_components/TrustBadges';

export const dynamic = 'force-dynamic';

/** Book a demo: the visitor picks a free time and both diaries get the invite (lib/server/demo/bookings.ts). */
export default async function DemoPage() {
  const days = await availableSlots().catch((e) => { console.error('demo slots failed', e); return []; });
  return (
    <main className="bg-paper text-ink antialiased">
      <NavHeader signupHref={ROUTES.demo} noCta />
      <section className="px-6 py-12 md:py-16">
        <div className="mx-auto grid max-w-6xl gap-10 md:grid-cols-[1fr_1.45fr] md:gap-14">
          <div>
            <h1 className="font-serif text-4xl font-bold uppercase leading-tight tracking-tight md:text-5xl">Book A Demo</h1>
            <p className="mt-4 text-lg text-ink-soft">With {DEMO_HOST.name}, Case Lightning</p>
            <div className="hidden md:block"><TrustCluster className="mt-8" /></div>
          </div>
          <DemoScheduler initial={days} phoneCall={!DEMO_MEETING_URL} host={DEMO_HOST.name} />
          <TrustCluster className="justify-center md:hidden" />
        </div>
      </section>
      <SiteFooter badge={false} />
    </main>
  );
}

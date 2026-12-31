'use client';

import { LandingNavbar } from './landing-navbar';
import { HeroSection } from './hero-section';
import { MarqueeStrip } from './marquee-strip';
import { FeaturesSection } from './features-section';
import { ShowcaseSection } from './showcase-section';
import { NotificationsSection } from './notifications-section';
import { ChatSection } from './chat-section';
import { StatsSection } from './stats-section';
import { HowItWorksSection } from './how-it-works-section';
import { TestimonialsSection } from './testimonials-section';
import { CtaSection } from './cta-section';
import { LandingFooter } from './landing-footer';
import { ScrollPilo, ScrollProgress } from './scroll-pilo';
import { PricingSection } from './pricing-section';
import type { PublicPlan } from '@/lib/public-plans';
import { PresentationSection } from './presentation-section';
import type { UpcomingFeatures } from './features-section';

export function LandingPage({ plans = [], hasDemo = false, upcoming }: { plans?: PublicPlan[]; hasDemo?: boolean; upcoming?: UpcomingFeatures }) {
  return (
    <div className="min-h-screen bg-white dark:bg-gray-950 overflow-x-clip">
      <ScrollProgress />
      <LandingNavbar showPricing={plans.length > 0} />
      <HeroSection hasDemo={hasDemo} />
      <MarqueeStrip />
      <FeaturesSection upcoming={upcoming} />
      {/* Presentacion de la cotizacion frente al cliente */}
      <PresentationSection />
      <ShowcaseSection />
      <NotificationsSection />
      <ChatSection />
      <StatsSection />
      <HowItWorksSection />
      <TestimonialsSection />
      {/* Planes de /admin/planes (sin planes no aparece) */}
      <PricingSection plans={plans} />
      <CtaSection />
      <LandingFooter />
      {/* Pilo acompaña el recorrido por la pagina */}
      <ScrollPilo />
    </div>
  );
}

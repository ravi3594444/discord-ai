'use client';

import React from 'react';
import { LandingHero } from './LandingHero';
import { DeviceShowcase } from './DeviceShowcase';
import { LandingAsciiTransition } from './LandingAsciiTransition';

export function LandingPage() {
  return (
    <main className="min-h-dvh bg-[#000000] text-white selection:bg-white/20">
      <LandingHero />
      <DeviceShowcase />
      <LandingAsciiTransition />
    </main>
  );
}

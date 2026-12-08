'use client';

/**
 * Afzal Healthcare — Manager Partner Accommodations Page
 * Flush grid wrapper delegating to the shared PartnerAccommodationsWorkspace component.
 */

import PartnerAccommodationsWorkspace from '@/components/accommodations/PartnerAccommodationsWorkspace';

export default function ManagerAccommodationsPage() {
  return <PartnerAccommodationsWorkspace role="MANAGER" />;
}

'use client';

/**
 * Afzal Healthcare — Admin Partner Accommodations Page
 */

import PartnerAccommodationsWorkspace from '@/components/accommodations/PartnerAccommodationsWorkspace';

export default function AdminAccommodationsPage() {
  return (
    <div className="space-y-6">
      <PartnerAccommodationsWorkspace role="ADMIN" />
    </div>
  );
}

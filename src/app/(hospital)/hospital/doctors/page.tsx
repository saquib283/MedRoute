'use client';

/**
 * Afzal Healthcare (MediRoute India) — Hospital Specialist Doctors Roster
 */

import { useState, useEffect, useCallback } from 'react';
import { useTranslations } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { PageHeader } from '@/components/ui/PageHeader';
import { EmptyState } from '@/components/ui/EmptyState';
import { PriceTag } from '@/components/ui/PriceTag';
import { toast } from '@/components/ui/Toast';
import { formatDoctorDisplayName } from '@/lib/validation/booking-helpers';
import {
  Stethoscope,
  GraduationCap,
  IndianRupee,
  Languages,
} from 'lucide-react';

interface DoctorItem {
  id: string;
  fullName: string;
  qualification: string | null;
  consultationFee: number | null;
  languages: string[] | null;
  availableDays: string[] | null;
  isActive: boolean;
  specialisation: {
    name: string;
    description: string | null;
  };
}

export default function HospitalDoctorsPage() {
  const t = useTranslations('portals.hospital.doctors');
  const [doctors, setDoctors] = useState<DoctorItem[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchDoctors = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/v1/hospital/doctors');
      const json = await res.json();
      if (json.success && json.data?.doctors) {
        setDoctors(json.data.doctors);
      }
    } catch {
      toast.error(t('loadError'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    queueMicrotask(() => fetchDoctors());
  }, [fetchDoctors]);

  return (
    <div className="space-y-6 animate-fade-in">
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle')}
        breadcrumbs={[
          { label: t('breadcrumbRoot'), href: '/hospital/dashboard' },
          { label: t('breadcrumbDoctors') },
        ]}
      />

      {loading ? (
        <div className="py-24 flex justify-center"><div className="w-8 h-8 border-4 border-primary-600 border-t-transparent rounded-full animate-spin" /></div>
      ) : doctors.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Stethoscope className="w-6 h-6" />}
            title={t('emptyTitle')}
            description={t('emptyDesc')}
          />
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {doctors.map((doc) => (
            <Card key={doc.id} className="p-5 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-full bg-primary-50 text-primary-700 font-semibold flex items-center justify-center shrink-0">
                    <Stethoscope className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-sm font-semibold text-surface-900 truncate">
                      {formatDoctorDisplayName(doc.fullName)}
                    </h2>
                    <span className="text-xs font-medium text-primary-700 block truncate">
                      {doc.specialisation?.name || t('defaultSpec')}
                    </span>
                  </div>
                </div>
                <Badge variant={doc.isActive ? 'success' : 'default'} size="sm">
                  {doc.isActive ? t('activeBadge') : t('inactiveBadge')}
                </Badge>
              </div>

              <div className="space-y-1.5 text-xs text-surface-600 pt-2.5 border-t border-surface-200">
                {doc.qualification && (
                  <div className="flex items-center gap-2">
                    <GraduationCap className="w-3.5 h-3.5 text-surface-500 shrink-0" aria-hidden="true" />
                    <span>{doc.qualification}</span>
                  </div>
                )}
                <div className="flex items-center gap-2">
                  <IndianRupee className="w-3.5 h-3.5 text-surface-500 shrink-0" aria-hidden="true" />
                  <span>
                    {t('consultFeeLabel')}{' '}
                    {doc.consultationFee != null ? (
                      <PriceTag amountInINR={doc.consultationFee} />
                    ) : (
                      t('onRequest')
                    )}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <Languages className="w-3.5 h-3.5 text-surface-500 shrink-0" aria-hidden="true" />
                  <span>
                    {t('languagesLabel')}{' '}
                    {doc.languages && doc.languages.length > 0
                      ? doc.languages.join(', ')
                      : t('notSpecified')}
                  </span>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

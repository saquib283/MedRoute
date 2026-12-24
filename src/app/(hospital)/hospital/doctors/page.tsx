'use client';

/**
 * Afzal Healthcare (MediRoute India) — Hospital Specialist Doctors Roster
 */

import { useState, useEffect, useCallback } from 'react';
import { useTranslations } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { PageHeader } from '@/components/ui/PageHeader';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageLoader } from '@/components/ui/PageLoader';
import { PriceTag } from '@/components/ui/PriceTag';
import { toast } from '@/components/ui/Toast';
import { translateApiError } from '@/lib/i18n/format';
import { formatDoctorDisplayName } from '@/lib/validation/booking-helpers';
import {
  Stethoscope,
  GraduationCap,
  Banknote,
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
  const tErrors = useTranslations('errors');
  const [doctors, setDoctors] = useState<DoctorItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const fetchDoctors = useCallback(async () => {
    try {
      setLoading(true);
      setErrorMessage(null);
      const res = await fetch('/api/v1/hospital/doctors');
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.success && Array.isArray(json.data?.doctors)) {
        setDoctors(json.data.doctors);
      } else {
        const msg = translateApiError(json.error, tErrors, t('loadError'));
        setErrorMessage(msg);
        toast.error(msg);
      }
    } catch {
      const msg = t('loadError');
      setErrorMessage(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [t, tErrors]);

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
        <PageLoader />
      ) : errorMessage ? (
        <Card className="p-5 border-danger-200 bg-danger-50/50">
          <div role="alert" className="flex flex-wrap items-center justify-between gap-4">
            <p className="text-sm font-medium text-danger-800">{errorMessage}</p>
            <Button size="sm" variant="secondary" onClick={() => void fetchDoctors()}>
              {t('retry')}
            </Button>
          </div>
        </Card>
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
                    <h2 className="text-[15px] font-semibold text-surface-900 truncate">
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
                  <Banknote className="w-3.5 h-3.5 text-surface-500 shrink-0" aria-hidden="true" />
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

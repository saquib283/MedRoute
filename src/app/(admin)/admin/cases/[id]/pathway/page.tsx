'use client';

/**
 * Afzal Healthcare — Admin Configurable Patient Clinical Pathway Page
 */

import { use } from 'react';
import { useTranslations } from 'next-intl';
import { PathwayBuilderEditor } from '@/components/clinical/PathwayBuilderEditor';

export default function AdminCasePathwayPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id: caseId } = use(params);
  const t = useTranslations('admin.cases');
  return (
    <div className="space-y-6">
      <PathwayBuilderEditor
        caseId={caseId}
        backHref="/admin/cases"
        backLabel={t('backToAllCases')}
        role="ADMIN"
      />
    </div>
  );
}

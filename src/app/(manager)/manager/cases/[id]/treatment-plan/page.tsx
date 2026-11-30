import { redirect } from 'next/navigation';

interface CaseSubRouteRedirectProps {
  params: Promise<{ id: string }>;
}

export default async function TreatmentPlanRedirectPage({
  params,
}: CaseSubRouteRedirectProps) {
  const { id } = await params;
  redirect(`/manager/cases/${id}?tab=treatment_plan`);
}

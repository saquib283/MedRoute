import { redirect } from 'next/navigation';

interface CaseSubRouteRedirectProps {
  params: Promise<{ id: string }>;
}

export default async function VisaRedirectPage({
  params,
}: CaseSubRouteRedirectProps) {
  const { id } = await params;
  redirect(`/manager/cases/${id}?tab=visa_travel`);
}

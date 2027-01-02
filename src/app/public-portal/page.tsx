import { redirect } from 'next/navigation';
import { DEFAULT_LOCALE } from '@/marketing/i18n/config';

export default function PublicPortalIndexPage() {
  redirect(`/public-portal/${DEFAULT_LOCALE}`);
}

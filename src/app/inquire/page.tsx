import { redirect } from 'next/navigation';

interface InquireRedirectPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function InquireRedirectPage({
  searchParams,
}: InquireRedirectPageProps) {
  const resolvedParams = await searchParams;
  const queryParams = new URLSearchParams();

  for (const [key, value] of Object.entries(resolvedParams)) {
    if (Array.isArray(value)) {
      for (const item of value) {
        if (item !== undefined) {
          queryParams.append(key, item);
        }
      }
    } else if (value !== undefined) {
      queryParams.set(key, value);
    }
  }

  const query = queryParams.toString();
  redirect(query ? `/inquiry?${query}` : '/inquiry');
}

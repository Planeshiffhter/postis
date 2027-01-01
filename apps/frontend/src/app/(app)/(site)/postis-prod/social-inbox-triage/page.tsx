import { notFound } from 'next/navigation';
import { InboxWorkspace } from '@gitroom/frontend/components/postis-prod/InboxWorkspace';
export const dynamic = 'force-dynamic';
export default function Page() {
  if (
    !process.env.POSTIS_ENABLED_FEATURES?.split(',').some(
      (id) => id.trim() === 'R12-F05'
    )
  )
    notFound();
  return <InboxWorkspace />;
}

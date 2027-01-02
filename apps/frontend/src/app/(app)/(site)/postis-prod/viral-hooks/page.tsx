import { notFound } from 'next/navigation';
import { ThreadWorkspace } from '@gitroom/frontend/components/postis-prod/ThreadWorkspace';
export const dynamic = 'force-dynamic';
export default function Page() {
  if (
    !process.env.POSTIS_ENABLED_FEATURES?.split(',').some(
      (id) => id.trim() === 'R12-F02'
    )
  )
    notFound();
  return <ThreadWorkspace />;
}

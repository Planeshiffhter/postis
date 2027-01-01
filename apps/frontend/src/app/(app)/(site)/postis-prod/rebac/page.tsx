import { notFound } from 'next/navigation';
import { RebacWorkspace } from '@gitroom/frontend/components/postis-prod/RebacWorkspace';
export const dynamic = 'force-dynamic';
export default function Page() {
  if (
    !process.env.POSTIS_ENABLED_FEATURES?.split(',').some(
      (id) => id.trim() === 'R12-F09'
    )
  )
    notFound();
  return <RebacWorkspace />;
}

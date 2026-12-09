# Postis Node SDK

Use the SDK from this checkout with your instance's API key and public API base URL. The package name is `@postiz/node`.

```typescript
import Postis from '@postiz/node';

const postis = new Postis(
  process.env.POSTIS_API_KEY!,
  'http://localhost:4007/api'
);
const channels = await postis.integrations();
```

Pass the base URL as the second constructor argument or set `POSTIS_API_BASE_URL`. The argument takes precedence. Include the API proxy prefix if your deployment uses one and omit `/public/v1`, which the SDK appends.

The SDK can schedule posts with `post`, list them with `postList`, upload files with `upload`, list connected channels with `integrations`, and delete posts with `deletePost`. See the [public API documentation](../../README.md#public-api) for a curl example.

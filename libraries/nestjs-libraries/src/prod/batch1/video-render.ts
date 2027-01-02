import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  PutObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { createHash } from 'node:crypto';
import type { VideoAspectRatio } from './r12_f03_short_form_video_gen.service';

type Scene = { caption: string; durationSec: number };
const dimensions = { '9:16': '720x1280', '1:1': '720x720', '16:9': '1280x720' };
export async function renderVideo(
  aspect: VideoAspectRatio,
  scenes: Scene[],
  key: string
) {
  const endpoint = process.env.POSTIS_GPU_RENDER_URL;
  if (endpoint) {
    const token = process.env.POSTIS_GPU_RENDER_TOKEN;
    if (!endpoint.startsWith('https://') || !token)
      throw new Error('Invalid render configuration');
    const res = await fetch(endpoint, {
      method: 'POST',
      redirect: 'error',
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
        'Idempotency-Key': key,
      },
      signal: AbortSignal.timeout(120000),
      body: JSON.stringify({ aspect, scenes }),
    });
    if (
      !res.ok ||
      !res.body ||
      res.headers.get('content-type')?.split(';')[0] !== 'video/mp4'
    )
      throw new Error('Render rejected');
    const chunks: Buffer[] = [];
    let bytes = 0;
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes > 100 * 1024 * 1024) {
        await reader.cancel();
        throw new Error('Render too large');
      }
      chunks.push(Buffer.from(value));
    }
    const video = Buffer.concat(chunks);
    if (video.toString('ascii', 4, 8) !== 'ftyp')
      throw new Error('Invalid video');
    return video;
  }
  const dir = await mkdtemp(join(tmpdir(), 'postis-video-'));
  try {
    let seconds = 0;
    const filters: string[] = [];
    for (const [index, scene] of scenes.entries()) {
      const path = 'caption' + index + '.txt';
      await writeFile(join(dir, path), scene.caption, { mode: 0o600 });
      const end = seconds + scene.durationSec;
      filters.push(
        'drawtext=textfile=' +
          path +
          ":expansion=none:fontsize=32:fontcolor=white:x=(w-tw)/2:y=(h-th)/2:enable='gte(t," +
          seconds +
          ')*lt(t,' +
          end +
          ")'"
      );
      seconds = end;
    }
    await promisify(execFile)(
      'ffmpeg',
      [
        '-nostdin',
        '-loglevel',
        'error',
        '-f',
        'lavfi',
        '-i',
        'color=c=0x111827:s=' + dimensions[aspect] + ':r=24:d=' + seconds,
        '-vf',
        filters.join(','),
        '-an',
        '-c:v',
        'libx264',
        '-threads',
        '2',
        '-pix_fmt',
        'yuv420p',
        '-movflags',
        '+faststart',
        'output.mp4',
      ],
      { cwd: dir, timeout: 180000 }
    );
    return await readFile(join(dir, 'output.mp4'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
export function objectKey(tenant: string, id: string, version: number) {
  return (
    'postis/' +
    createHash('sha256').update(tenant).digest('hex') +
    '/' +
    id +
    '/' +
    version +
    '.mp4'
  );
}
export class RenderStorage {
  private readonly client = new S3Client({
    region: process.env.POSTIS_RENDER_REGION ?? 'auto',
    endpoint: process.env.POSTIS_RENDER_ENDPOINT,
  });
  private target(Key: string) {
    return { Bucket: process.env.POSTIS_RENDER_BUCKET, Key };
  }
  put(key: string, video: Buffer) {
    return this.client.send(
      new PutObjectCommand({
        ...this.target(key),
        ContentType: 'video/mp4',
        Body: video,
      })
    );
  }
  remove(key: string) {
    return this.client.send(new DeleteObjectCommand(this.target(key)));
  }
  url(key: string) {
    return getSignedUrl(this.client, new GetObjectCommand(this.target(key)), {
      expiresIn: 120,
    });
  }
  close() {
    this.client.destroy();
  }
}

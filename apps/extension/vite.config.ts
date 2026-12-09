import { resolve } from 'path';
import { defineConfig, loadEnv } from 'vite';
import manifest from './manifest.json';

function buildManifest(frontendUrl: string) {
  const url = new URL(frontendUrl);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('FRONTEND_URL must be an HTTP(S) URL');
  }

  const frontendMatch = `${url.protocol}//${url.hostname}/*`;
  return {
    ...manifest,
    externally_connectable: {
      matches: [
        ...new Set([...manifest.externally_connectable.matches, frontendMatch]),
      ],
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [
    {
      name: 'postis-extension-manifest',
      generateBundle() {
        const { FRONTEND_URL } = loadEnv(
          mode,
          resolve(__dirname, '../..'),
          'FRONTEND_URL'
        );
        this.emitFile({
          type: 'asset',
          fileName: 'manifest.json',
          source: JSON.stringify(
            buildManifest(FRONTEND_URL || 'http://localhost:4200'),
            null,
            2
          ),
        });
      },
    },
  ],
  build: {
    outDir: resolve(__dirname, 'dist'),
    emptyOutDir: true,
    lib: {
      entry: resolve(__dirname, 'src/background.ts'),
      formats: ['es'],
      fileName: () => 'background.js',
    },
    rollupOptions: {
      output: {
        entryFileNames: 'background.js',
      },
    },
    target: 'esnext',
    minify: false,
    sourcemap: process.env.NODE_ENV === 'development',
  },
  publicDir: resolve(__dirname, 'public'),
}));

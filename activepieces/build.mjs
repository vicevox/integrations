// Activepieces installs a piece without the framework, so the bundle holds it.

import { build } from 'esbuild';

await build({
  entryPoints: ['src/index.ts'],
  outfile: 'dist/index.js',
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  minify: true,
  // Activepieces finds the piece by the name of its class.
  keepNames: true,
  legalComments: 'linked',
  logLevel: 'warning',
});

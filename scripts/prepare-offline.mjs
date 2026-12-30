import { readFile, readdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

// Cache exactly the files shipped with this build, including the camera worker.
const assets = (await readdir('dist/assets')).filter(name =>
  /^(index-|detect\.worker-|twelve-)/.test(name)
).sort();
const files = ['index.html', 'manifest.webmanifest', 'manifest.pt.webmanifest',
  ...assets.map(name => 'assets/' + name)];
const worker = await readFile('public/sw.js', 'utf8');
const hash = createHash('sha256').update(worker);
for (const file of files) hash.update(file).update(await readFile('dist/' + file));
const version = hash.digest('hex').slice(0, 16);
await writeFile('dist/sw.js', worker
  .replace('__BUILD__', version)
  .replace('/* ASSETS */', files.map(name => JSON.stringify(name)).join(', ')));

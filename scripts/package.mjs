import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { relative, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipSync, unzipSync } from 'fflate';

const distribution = fileURLToPath(new URL('../dist/', import.meta.url));
const output = new URL('../release/', import.meta.url);
const entries = {};
for (const item of await readdir(distribution, { recursive: true, withFileTypes: true })) {
  if (!item.isFile()) continue;
  const path = join(item.parentPath, item.name);
  const name = relative(distribution, path).split('\\').join('/');
  if (!name.startsWith('downloads/') || name.startsWith('downloads/body/')) entries[name] = await readFile(path);
}
for (const needed of ['index.html', 'sw.js', 'manifest.webmanifest']) {
  if (!(needed in entries)) throw new Error('Missing build file: ' + needed);
}
await mkdir(output, { recursive: true });
const zip = zipSync(entries, { level: 6 });
const file = new URL('MotionSport-PWA.zip', output);
await writeFile(file, zip);
const verification = unzipSync(await readFile(file));
for (const [name, content] of Object.entries(entries)) {
  if (!content.equals(verification[name])) throw new Error('ZIP verification failed for ' + name);
}
console.log(`release/MotionSport-PWA.zip: ${Object.keys(verification).length} verified files, ${zip.length} bytes`);

import { cp, mkdir, readFile, writeFile, readdir, stat, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { APP_VERSION, GAME } from '../src/config.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = path.join(root, '.pages-output');
const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
const lock = JSON.parse(await readFile(path.join(root, 'package-lock.json'), 'utf8'));
if (APP_VERSION !== pkg.version || lock.version !== pkg.version || lock.packages[''].version !== pkg.version) {
  throw new Error('Release versions differ');
}
const engine = ['build/three.module.js', 'build/three.core.js', 'LICENSE'];
const sources = (await readdir(path.join(root, 'src'))).filter(name => name.endsWith('.js') || name.endsWith('.css'));
const files = sources.filter(name => name !== 'dev.js').map(name => ['src/' + name, 'src/' + name]);
for (const file of engine) files.push(['node_modules/three/' + file, 'vendor/three/' + file]);
const html = (await readFile(path.join(root, 'index.html'), 'utf8')).replaceAll('./node_modules/three/', './vendor/three/');
let bytes = Buffer.byteLength(html);
for (const [file] of files) bytes += (await stat(path.join(root, file))).size;
if (bytes > GAME.maxPackageBytes) throw new Error('Deployment exceeds 10 MB');

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
for (const [file, destination] of files) {
  const target = path.join(output, destination);
  await mkdir(path.dirname(target), { recursive: true });
  await cp(path.join(root, file), target);
}
await writeFile(path.join(output, 'index.html'), html);
await writeFile(path.join(output, '.nojekyll'), '');
console.info('Thunder Strike static package prepared', { bytes, output });

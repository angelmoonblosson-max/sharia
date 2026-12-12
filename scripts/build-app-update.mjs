/**
 * Construye el paquete pequeño de actualización y lo firma con Ed25519.
 *
 * Genera en dist/update/:
 *   SharIA-app-<version>.tar.gz   app (src, public, assets y package.json)
 *   update-manifest.json          lista de archivos con su SHA-256 y la versión
 *   update-manifest.json.sig      firma Ed25519 del manifiesto (base64)
 *
 * La firma se calcula sobre los bytes EXACTOS de update-manifest.json, que es
 * lo que verifica el cliente con la clave pública incluida en src/update.mjs.
 *
 * Uso:
 *   node scripts/build-app-update.mjs
 *   node scripts/build-app-update.mjs --notes "texto de novedades"
 */
import fs from 'node:fs';
import path from 'node:path';
import { createHash, createPrivateKey, sign } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const outDir = path.join(root, 'dist', 'update');
const privateKeyPath = path.join(root, 'keys', 'update-signing-private.pem');
const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = String(packageJson.version ?? '');
const APP_ROOTS = ['src', 'public', 'assets', 'docs'];

if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) {
  console.error(`Versión no válida en package.json: ${version}`);
  process.exit(1);
}
if (!fs.existsSync(privateKeyPath)) {
  console.error(
    'Falta la clave privada de firma en keys/update-signing-private.pem.\n' +
      'Créala con: node scripts/make-update-key.mjs',
  );
  process.exit(1);
}

const notesIndex = process.argv.indexOf('--notes');
const notes = notesIndex >= 0 ? String(process.argv[notesIndex + 1] ?? '') : '';

fs.mkdirSync(outDir, { recursive: true });
const packageName = `SharIA-app-${version}.tar.gz`;
const archive = path.join(outDir, packageName);

/* ------------------------- 1. Empaquetar ---------------------------- */
fs.rmSync(archive, { force: true });
const tar = spawnSync('tar', ['-czf', archive, '-C', root, 'package.json', ...APP_ROOTS], {
  stdio: 'inherit',
  windowsHide: true,
});
if (tar.status !== 0 || !fs.existsSync(archive)) {
  console.error('No pude crear el paquete .tar.gz (¿falta tar en el sistema?).');
  process.exit(1);
}

/* ------------------- 2. Lista de archivos con huellas --------------- */
function listFiles(dir, prefix) {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue;
    const full = path.join(dir, entry.name);
    const rel = `${prefix}/${entry.name}`;
    if (entry.isDirectory()) {
      files.push(...listFiles(full, rel));
    } else if (entry.isFile()) {
      files.push({ path: rel, size: fs.statSync(full).size });
    }
  }
  return files;
}

const entries = [{ path: 'package.json', size: fs.statSync(path.join(root, 'package.json')).size }];
for (const dirName of APP_ROOTS) {
  const full = path.join(root, dirName);
  if (fs.existsSync(full)) entries.push(...listFiles(full, dirName));
}
entries.sort((a, b) => a.path.localeCompare(b.path, 'en'));

const files = entries.map((entry) => {
  const full = path.join(root, ...entry.path.split('/'));
  const sha256 = createHash('sha256').update(fs.readFileSync(full)).digest('hex');
  return { path: entry.path, size: entry.size, sha256 };
});

const packageBuffer = fs.readFileSync(archive);
const packageSha = createHash('sha256').update(packageBuffer).digest('hex');

const manifest = {
  schema: 1,
  app: 'sharia',
  version,
  createdAt: new Date().toISOString(),
  notes,
  package: {
    name: packageName,
    size: packageBuffer.length,
    sha256: packageSha,
  },
  files,
};

// JSON compacto y estable: la firma cubre estos bytes exactos.
const manifestBytes = Buffer.from(JSON.stringify(manifest), 'utf8');
fs.writeFileSync(path.join(outDir, 'update-manifest.json'), manifestBytes);

/* -------------------------- 3. Firmar ------------------------------- */
const privateKey = createPrivateKey(fs.readFileSync(privateKeyPath, 'utf8'));
const signature = sign(null, manifestBytes, privateKey).toString('base64');
fs.writeFileSync(path.join(outDir, 'update-manifest.json.sig'), `${signature}\n`, 'utf8');

const sizeKb = (packageBuffer.length / 1024).toFixed(1);
console.log('');
console.log(`Paquete:   ${archive} (${sizeKb} KB, ${files.length} archivos)`);
console.log(`Manifiesto: ${path.join(outDir, 'update-manifest.json')}`);
console.log(`Firma:     ${path.join(outDir, 'update-manifest.json.sig')}`);
console.log(`Versión:   ${version}`);
console.log(`SHA-256:   ${packageSha}`);

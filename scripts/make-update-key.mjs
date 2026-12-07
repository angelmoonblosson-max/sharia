/**
 * Genera (una sola vez) el par de claves Ed25519 que firma las actualizaciones
 * pequeñas de SharIA.
 *
 * Uso:
 *   node scripts/make-update-key.mjs            # crea keys/update-signing-private.pem
 *   node scripts/make-update-key.mjs --print    # muestra la clave pública actual
 *
 * La clave privada NO se sube al repositorio (keys/ está en .gitignore).
 * Guárdala: sin ella no se pueden firmar versiones nuevas.
 */
import fs from 'node:fs';
import path from 'node:path';
import { generateKeyPairSync, createPublicKey } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const keysDir = path.join(root, 'keys');
const privatePath = path.join(keysDir, 'update-signing-private.pem');
const publicPath = path.join(keysDir, 'update-signing-public.pem');

if (process.argv.includes('--print')) {
  if (!fs.existsSync(publicPath)) {
    console.error('No existe todavía la clave pública. Ejecuta el script sin --print.');
    process.exit(1);
  }
  process.stdout.write(fs.readFileSync(publicPath, 'utf8'));
  process.exit(0);
}

if (fs.existsSync(privatePath)) {
  const publicKey = createPublicKey(fs.readFileSync(privatePath, 'utf8'));
  const pem = publicKey.export({ type: 'spki', format: 'pem' });
  fs.writeFileSync(publicPath, pem);
  console.log('La clave ya existe. No se ha tocado.');
  console.log(`Privada: ${privatePath}`);
  console.log(`Pública: ${publicPath}`);
  console.log('');
  process.stdout.write(pem);
  process.exit(0);
}

const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const privatePem = privateKey.export({ type: 'pkcs8', format: 'pem' });
const publicPem = publicKey.export({ type: 'spki', format: 'pem' });

fs.mkdirSync(keysDir, { recursive: true });
fs.writeFileSync(privatePath, privatePem, { mode: 0o600 });
fs.writeFileSync(publicPath, publicPem);
console.log(`Clave privada: ${privatePath}`);
console.log(`Clave pública: ${publicPath}`);
console.log('');
console.log('Copia esta clave pública en src/update.mjs (const UPDATE_PUBLIC_KEY):');
console.log('');
process.stdout.write(publicPem);

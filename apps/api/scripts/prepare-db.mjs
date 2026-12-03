import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const apiDir = path.resolve(__dirname, '..');
const prismaDir = path.join(apiDir, 'prisma');
const sourceSchemaPath = path.join(prismaDir, 'schema.prisma');
const runtimeSchemaPath = path.join(prismaDir, 'schema.runtime.prisma');

// Load .env if present
const rootEnv = path.resolve(apiDir, '..', '..', '.env');
const apiEnv = path.join(apiDir, '.env');
for (const envPath of [rootEnv, apiEnv]) {
  if (fs.existsSync(envPath)) {
    const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
    for (const line of lines) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && !process.env[m[1]]) {
        process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
      }
    }
  }
}

const dbUrl = process.env.DATABASE_URL || 'file:./dev.db';
const isSqlite = dbUrl.startsWith('file:');

let schemaContent = fs.readFileSync(sourceSchemaPath, 'utf8');
if (isSqlite) {
  schemaContent = schemaContent.replace(
    'provider = "postgresql"',
    'provider = "sqlite"'
  );
}

fs.writeFileSync(runtimeSchemaPath, schemaContent, 'utf8');
console.log(`[db:prepare] Using ${isSqlite ? 'sqlite' : 'postgresql'} provider (${dbUrl})`);

execSync(`npx prisma generate --schema="${runtimeSchemaPath}"`, {
  cwd: apiDir,
  stdio: 'inherit',
});

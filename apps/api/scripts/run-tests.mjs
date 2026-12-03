import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const apiDir = path.resolve(__dirname, '..');
const testDbPath = path.join(apiDir, 'prisma', 'test.db');

if (fs.existsSync(testDbPath)) {
  fs.unlinkSync(testDbPath);
}

const env = {
  ...process.env,
  NODE_ENV: 'test',
  DATABASE_URL: 'file:./test.db',
};

execSync('npx prisma db push --schema=prisma/schema.runtime.prisma --skip-generate', {
  cwd: apiDir,
  env,
  stdio: 'inherit',
});

try {
  execSync('npx tsx --test src/__tests__/*.test.ts', {
    cwd: apiDir,
    env,
    stdio: 'inherit',
  });
} finally {
  if (fs.existsSync(testDbPath)) {
    fs.unlinkSync(testDbPath);
  }
}

import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

// These values are deliberately public and are compiled into the browser bundle.
// FTP credentials are provided only to the separate deployment step.
const config = JSON.parse(readFileSync(new URL('../.github/production-public.json', import.meta.url)));
if (config.NEXT_PUBLIC_SUPABASE_URL !== 'https://pemnpcomfhlbflxkaiur.supabase.co' ||
    !config.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.startsWith('sb_publishable_') ||
    config.NEXT_PUBLIC_APP_ORIGIN !== 'https://app.hodoory.com' ||
    Object.keys(config).some(key => !['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'NEXT_PUBLIC_APP_ORIGIN'].includes(key))) {
  throw new Error('Invalid public Hodoory production configuration');
}
const result = spawnSync('npm', ['run', 'build'], {
  env: { ...process.env, ...config, NEXT_TELEMETRY_DISABLED: '1' }, stdio: 'inherit',
});
if (result.status === 0) {
  // Hashed build files never change, so browsers may keep them for a year.
  writeFileSync(new URL('../out/_next/static/.htaccess', import.meta.url),
    '<IfModule mod_headers.c>\nHeader set Cache-Control "public, max-age=31536000, immutable"\n</IfModule>\n');
}
process.exit(result.status ?? 1);

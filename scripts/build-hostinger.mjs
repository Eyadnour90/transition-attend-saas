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

// Safari 15 cannot parse class static blocks in the shipped Next runtime.
// Lower at export time, including framework code outside our TS sources.
import ts from 'typescript';
import { createHash } from 'node:crypto';
import { readdirSync, renameSync } from 'node:fs';
import { join, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
function webkitExport(root) {
  const files = readdirSync(root, {recursive:true, withFileTypes:true})
    .filter(f => f.isFile()).map(f => join(f.parentPath, f.name));
  const replacements = new Map();
  function hasBlock(code) {
    if (!/\bstatic\s*\{/.test(code)) return false;
    const tree=ts.createSourceFile('chunk.js',code,ts.ScriptTarget.Latest,false,ts.ScriptKind.JS);
    function visit(node) { return ts.isClassStaticBlockDeclaration(node) || ts.forEachChild(node,visit); }
    return Boolean(visit(tree));
  }
  for (const file of files.filter(f => f.endsWith('.js') && f.includes('/_next/static/'))) {
    const source = readFileSync(file, 'utf8');
    if (!hasBlock(source)) continue;
    const result = ts.transpileModule(source, {
      fileName:'chunk.js', reportDiagnostics:true,
      compilerOptions:{allowJs:true, target:ts.ScriptTarget.ES2020,
        module:ts.ModuleKind.ESNext, useDefineForClassFields:true, removeComments:false}
    });
    if (result.diagnostics?.some(d => d.category === ts.DiagnosticCategory.Error))
      throw Error('Could not lower '+basename(file));
    const output = result.outputText;
    if (hasBlock(output)) throw Error('Unsupported class block in '+basename(file));
    const name = basename(file);
    // Keep RSC byte lengths intact and invalidate immutable browser caches.
    const next = createHash('sha256').update(output).digest('hex').slice(0,name.length-3)+'.js';
    if (next.length!==name.length || next===name || files.some(f=>basename(f)===next))
      throw Error('Invalid compatibility chunk name');
    replacements.set(name,next);
    writeFileSync(file,output);
    console.log('WebKit compatibility:', name, '->', next);
  }
  if (!replacements.size) return;
  for (const file of files.filter(f=>/\.(html|js|txt|json|rsc)$/.test(f))) {
    const source = readFileSync(file,'utf8');
    let out=source;
    for(const [from,to] of replacements) out=out.replaceAll(from,to);
    if(out!==source) writeFileSync(file,out);
  }
  for(const file of files) {
    const next=replacements.get(basename(file));
    if(next) renameSync(file,file.slice(0,-basename(file).length)+next);
  }
}

if (result.status === 0) {
  webkitExport(fileURLToPath(new URL('../out/',import.meta.url)));
  // Hashed build files never change, so browsers may keep them for a year.
  writeFileSync(new URL('../out/_next/static/.htaccess', import.meta.url),
    '<IfModule mod_headers.c>\nHeader set Cache-Control "public, max-age=31536000, immutable"\n</IfModule>\n');
}
process.exit(result.status ?? 1);

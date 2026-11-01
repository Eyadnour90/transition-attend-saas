import{mkdir,readFile}from'node:fs/promises';import{resolve}from'node:path';import{execFileSync}from'node:child_process';
const root=resolve(import.meta.dirname,'..');await mkdir(resolve(root,'artifacts'),{recursive:true});await readFile(resolve(root,'out/index.html'));
execFileSync('python3',['-c',`import pathlib,zipfile
root=pathlib.Path(${JSON.stringify(root)})
out=root/'artifacts'/'Transition-Attend-Hostinger.zip'
with zipfile.ZipFile(out,'w',zipfile.ZIP_DEFLATED) as z:
 for p in sorted((root/'out').rglob('*')):
  if p.is_file():z.write(p,p.relative_to(root/'out'))
print(out)
`],{stdio:'inherit'});

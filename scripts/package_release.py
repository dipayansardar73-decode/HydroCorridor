"""Package source and the actual static build, excluding dependencies and scratch files."""
from pathlib import Path
from zipfile import ZipFile,ZIP_DEFLATED
import hashlib,json
root=Path(__file__).resolve().parents[1]
output=root.parent
excluded={'.git','.venv','node_modules','__pycache__','.pytest_cache','work','test-results','playwright-report','.vite'}
def keep(p):
    parts=p.relative_to(root).parts
    return not any(x in excluded for x in parts) and not(parts[:2]==('web','dist')) and p.name!='.DS_Store' and not p.name.endswith('.pyc')
source=output/'hydrocorridor-source.zip'
with ZipFile(source,'w',ZIP_DEFLATED,compresslevel=6) as z:
    for p in sorted(root.rglob('*')):
        if p.is_file() and keep(p):z.write(p,'hydrocorridor/'+str(p.relative_to(root)))
static=output/'hydrocorridor-static.zip'
with ZipFile(static,'w',ZIP_DEFLATED,compresslevel=6) as z:
    for p in sorted((root/'web/dist').rglob('*')):
        if p.is_file():z.write(p,str(p.relative_to(root/'web/dist')))
    z.writestr('SERVE.txt','Serve this directory over HTTP(S). Example: python3 -m http.server 8080\nThen open http://localhost:8080. Not a file:// application.\n')
manifest={p.name:{'bytes':p.stat().st_size,'sha256':hashlib.sha256(p.read_bytes()).hexdigest()} for p in [source,static]}
(output/'hydrocorridor-release.json').write_text(json.dumps(manifest,indent=2))
print(json.dumps(manifest,indent=2))

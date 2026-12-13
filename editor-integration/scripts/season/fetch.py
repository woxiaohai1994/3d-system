"""Fetch CC0 glTFs via Poly Haven's asset API and verify each original file."""
from pathlib import Path
import sys,subprocess,json,hashlib,concurrent.futures
root=Path(sys.argv[1])
def get(url,path,info=None):
    path.parent.mkdir(parents=True,exist_ok=True)
    if not path.exists():
        subprocess.run(['curl','-fsSL','--max-time','80','--retry','2','-A','OakHomeAssetPrep/1.0',url,'-o',str(path)],check=True)
    data=path.read_bytes()
    if info and hashlib.md5(data).hexdigest()!=info['md5']: raise ValueError(path)
    return data
catalog=json.loads(get('https://api.polyhaven.com/assets?type=models',root/'ph.json'))
def fetch(id):
    try:
        d=root/id
        rec=json.loads(get('https://api.polyhaven.com/files/'+id,d/'files.json'))['gltf']['1k']['gltf']
        if sum(i['size'] for i in rec['include'].values())>25000000: raise ValueError('too large')
        get(rec['url'],d/(id+'.gltf'),rec)
        for name,info in rec['include'].items():
            if not (d/name).resolve().is_relative_to(d.resolve()): raise ValueError(name)
            get(info['url'],d/name,info)
        (d/'authors.json').write_text(json.dumps(list(catalog[id]['authors'])))
        print('OK',id,flush=True)
    except Exception as e: print('Skip',id,str(e)[:135],flush=True)
with concurrent.futures.ThreadPoolExecutor(4) as pool: list(pool.map(fetch,sys.argv[2:]))

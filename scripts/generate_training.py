"""Deterministic artificial ridge/valley terrain, local metres, never a real map."""
import json
from pathlib import Path
import numpy as np
from shapely.geometry import LineString
from rasterio.transform import from_origin
from hydrocorridor.pipeline import process_case
root=Path(__file__).resolve().parents[1]
r,c=np.mgrid[0:61,0:81]
x=(c+.5)*30; y=(r+.5)*30
# Three valleys cross an artificial west-to-east route. No site coordinates.
z=180-0.028*y+9*(1-np.cos(x/240))+2*np.sin(y/210)+.000004*(x-1200)**2
z=z.astype('float32')
route=LineString([(90,640),(600,700),(1200,660),(1800,720),(2340,680)])
t=from_origin(0,1830,30,30)
src=[dict(id='synthetic-terrain-v1',data_class='synthetic',uri='scripts/generate_training.py',license='MIT',version='1.0',units='m',resolution_m=30,crs='LOCAL_METRE',limitations='Artificial analytic surface. No geographic location; not NH-748A.',method='Deterministic trigonometric surface for routing demonstration')]
b=process_case(z,route,t,'LOCAL_METRE',root/'data/processed/training','Synthetic valley corridor — local training grid','synthetic',18000,src,vertical_datum='arbitrary synthetic elevation datum')
(root/'web/public/cases/training.json').write_text(json.dumps(b,separators=(',',':')))
# Import examples retain actual computed values, separate from analytical cases.
(root/'data/samples/alignment.csv').write_text('x,y\n'+'\n'.join(f'{a},{b}' for a,b in route.coords)+'\n')
import rasterio
with rasterio.open(root/'data/samples/training_dem.tif','w',driver='GTiff',height=z.shape[0],width=z.shape[1],count=1,dtype='float32',transform=t) as dst: dst.write(z.astype('float32'),1)
print(f'Generated {len(b["candidates"])} terrain-derived candidates, {len(b["streams"])} segments')

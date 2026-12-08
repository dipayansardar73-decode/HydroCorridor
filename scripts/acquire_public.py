"""Bounded public Badami study area. No credentials. Discover assets before reading.
This is a public OSM road, not an official NH-748A Package alignment.
"""
import json
import math
import xml.etree.ElementTree as ET
from datetime import datetime,timezone
from pathlib import Path
import requests
import rasterio
from rasterio.windows import from_bounds
from rasterio.transform import from_origin
from shapely.geometry import LineString, mapping
from hydrocorridor.pipeline import checksum,read_dem,load_alignment,process_case
ROOT=Path(__file__).resolve().parents[1]
raw=ROOT/'data/public';raw.mkdir(exist_ok=True)
log=[]
headers={'User-Agent':'HydroCorridor-research-prototype/1.0 (local educational study; bounded requests)'}
def get(url,**kw):
    r=requests.get(url,headers=headers,timeout=60,**kw);r.raise_for_status();return r

def discover(bucket,prefix):
    r=get(f'https://{bucket}.s3.amazonaws.com/',params={'list-type':'2','prefix':prefix,'max-keys':30})
    (raw/f'{bucket}-index.xml').write_text(r.text)
    keys=[e.text for e in ET.fromstring(r.text).iter() if e.tag.endswith('}Key')]
    candidates=[k for k in keys if k.endswith('_DEM.tif') or ('/map/' in k and k.endswith('.tif'))]
    if not candidates: raise ValueError(f'No asset in public index: {prefix}')
    return f'https://{bucket}.s3.amazonaws.com/{candidates[0]}'

def crop(url,path,bbox):
    # Remote COG window reads use byte ranges; never pull entire global tiles.
    with rasterio.Env(GDAL_HTTP_TIMEOUT='60',GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR',CPL_VSIL_CURL_ALLOWED_EXTENSIONS='.tif'):
        with rasterio.open(url) as src:
            w=from_bounds(*bbox,src.transform).round_offsets().round_lengths()
            a=src.read(1,window=w);profile=src.profile.copy();profile.update(width=a.shape[1],height=a.shape[0],transform=src.window_transform(w),compress='deflate',tiled=False)
            profile.pop('blockxsize',None);profile.pop('blockysize',None)
            with rasterio.open(path,'w',**profile) as dst:dst.write(a,1)
            return {'crop_bounds_wgs84':list(bbox),'original_crs':str(src.crs),'original_resolution':list(src.res),'native_bounds':list(src.bounds)}

stamp=datetime.now(timezone.utc).isoformat()
try:
    bbox=(75.65,15.89,75.71,15.95)
    demurl=discover('copernicus-dem-30m','Copernicus_DSM_COG_10_N15_00_E075')
    meta=crop(demurl,raw/'badami_dem.tif',bbox)
    osmurl='https://api.openstreetmap.org/api/0.6/map?bbox=75.670,15.910,75.690,15.930'
    osm=get(osmurl);(raw/'road.osm').write_text(osm.text)
    root=ET.fromstring(osm.text)
    nodes={n.attrib['id']:(float(n.attrib['lon']),float(n.attrib['lat'])) for n in root.findall('node')}
    roads=[]
    for way in root.findall('way'):
        tags={t.attrib['k']:t.attrib['v'] for t in way.findall('tag')}
        if tags.get('highway') not in ('primary','secondary','tertiary','unclassified','residential'):continue
        coords=[nodes[n.attrib['ref']] for n in way.findall('nd') if n.attrib['ref'] in nodes]
        if len(coords)<2:continue
        route=LineString(coords)
        if not route.is_simple:continue
        if not all(bbox[0]<x<bbox[2] and bbox[1]<y<bbox[3] for x,y in coords):continue
        roads.append((route.length,way.attrib['id'],route,tags))
    if not roads:raise ValueError('No usable public road returned')
    _,wayid,route,tags=max(roads,key=lambda t:t[0])
    alignment={'type':'Feature','geometry':mapping(route),'properties':{'osm_way_id':wayid,'tags':tags,'disclaimer':'Public study road, NOT verified NH-748A alignment'}}
    (raw/'alignment.geojson').write_text(json.dumps(alignment))
    sources=[dict(id='copernicus-glo30',data_class='public',uri=demurl,license='Copernicus DEM free licence; produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved.',version='2021 public release; asset index modification 2022-05-09',acquired_at=stamp,sha256=checksum(raw/'badami_dem.tif'),vertical_datum='EGM2008 orthometric heights (product documentation)',units='m',**meta),dict(id='osm-road',data_class='public',uri=f'https://www.openstreetmap.org/way/{wayid}',acquisition_uri=osmurl,license='© OpenStreetMap contributors, ODbL 1.0',acquired_at=stamp,sha256=checksum(raw/'alignment.geojson'),crs='EPSG:4326',limitations='OSM geometry, no official project or as-built stationing',tags=tags)]
    land=None
    try:
        lc=discover('esa-worldcover','v200/2021/map/ESA_WorldCover_10m_2021_v200_N15E075')
        lcmeta=crop(lc,raw/'worldcover.tif',bbox);land=str(raw/'worldcover.tif')
        sources.append(dict(id='worldcover2021',data_class='public',uri=lc,license='CC BY 4.0 — © ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium',version='2021 v200',acquired_at=stamp,sha256=checksum(land),**lcmeta))
    except Exception as e:log.append(f'WorldCover acquisition unavailable: {e}')
    # Rainfall is deliberately not invented from a satellite image or assumed IDF.
    log.append('NASA IMERG Final rainfall not acquired: authenticated NASA/PPS access not configured. Rainfall remains an explicit assumed scenario; CSV import supports scaled accumulation/rate.')
    z,t,crs=read_dem(raw/'badami_dem.tif','EPSG:32643',30)
    projected=load_alignment(raw/'alignment.geojson','EPSG:4326',crs)
    b=process_case(z,projected,t,crs,ROOT/'data/processed/badami','Badami public road study — OSM / Copernicus','public',18000,sources,land,vertical_datum='Copernicus EGM2008 orthometric; not surveyed invert elevations')
    b['log']+=log
    b['log'].append('Public input authenticity and metric area/topology checks passed; watershed has NOT been independently validated in GRASS or field surveyed.')
    (ROOT/'data/processed/badami/case.json').write_text(json.dumps(b,separators=(',',':')))
    (ROOT/'web/public/cases/badami.json').write_text(json.dumps(b,separators=(',',':')))
    (raw/'manifest.json').write_text(json.dumps({'acquired_at':stamp,'sources':sources,'notes':log},indent=2))
    print(json.dumps({'status':'processed','candidates':len(b['candidates']),'way':wayid,'grid':[z.shape[0],z.shape[1]],'notes':log},indent=2))
except Exception as e:
    log.append(f'Real case acquisition/processing failed: {type(e).__name__}: {e}')
    (raw/'acquisition-status.json').write_text(json.dumps({'status':'unavailable','time':stamp,'log':log},indent=2))
    print('\n'.join(log));raise

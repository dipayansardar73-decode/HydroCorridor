"""Bounded local GIS import/export. No web server, no arbitrary URL execution."""
import csv
import hashlib
import json
import math
from datetime import datetime, timezone
from pathlib import Path
import xml.etree.ElementTree as ET
import numpy as np
import rasterio
from rasterio.features import shapes
from rasterio.transform import from_origin
from rasterio.warp import calculate_default_transform, reproject, Resampling
from pyproj import CRS, Transformer
from shapely.geometry import LineString, MultiLineString, Point, shape, mapping
from shapely.ops import linemerge, transform as geom_transform, unary_union
from .terrain import route_dem, upstream, basin_flags


def checksum(path):
    h = hashlib.sha256()
    with open(path,'rb') as f:
        for block in iter(lambda:f.read(1048576),b''): h.update(block)
    return h.hexdigest()


def validate_metric_crs(crs):
    c = CRS.from_user_input(crs)
    if not c.is_projected or any(abs(a.unit_conversion_factor-1)>1e-9 for a in c.axis_info[:2]):
        raise ValueError('A projected CRS with metre axes is required')
    return c


def load_alignment(path, declared_crs, target_crs):
    path = Path(path)
    if path.stat().st_size > 20_000_000: raise ValueError('Alignment exceeds 20 MB')
    ext = path.suffix.lower()
    if ext in ('.json','.geojson'):
        obj = json.loads(path.read_text())
        if obj.get('crs'):
            legacy = obj['crs'].get('properties',{}).get('name','')
            if CRS.from_user_input(legacy) != CRS.from_user_input(declared_crs):
                raise ValueError('GeoJSON embedded CRS conflicts with declared CRS')
        geoms = [shape(f['geometry']) for f in obj['features']] if obj['type']=='FeatureCollection' else [shape(obj['geometry'] if obj['type']=='Feature' else obj)]
        parts = []
        for g in geoms:
            if g.geom_type=='LineString': parts.append(g)
            elif g.geom_type=='MultiLineString': parts.extend(g.geoms)
            else: raise ValueError('Alignment must contain only lines')
        route = parts[0] if len(parts)==1 else linemerge(MultiLineString(parts))
    elif ext == '.csv':
        rows = list(csv.DictReader(path.open()))
        route = LineString([(float(r['x']),float(r['y'])) for r in rows])
    elif ext in ('.kml','.gpx'):
        if path.stat().st_size > 2_000_000: raise ValueError('XML exceeds 2 MB')
        content=path.read_text()
        if '<!DOCTYPE' in content.upper() or '<!ENTITY' in content.upper(): raise ValueError('XML entities prohibited')
        root=ET.fromstring(content)
        if ext=='.kml':
            lists=[e.text for e in root.iter() if e.tag.endswith('}coordinates') or e.tag=='coordinates']
            if len(lists)!=1: raise ValueError('Import exactly one KML coordinate sequence')
            coords=[tuple(map(float,t.split(',')[:2])) for t in lists[0].split()]
        else:
            pts=[e for e in root.iter() if e.tag.split('}')[-1] in ('trkpt','rtept')]
            coords=[(float(e.attrib['lon']),float(e.attrib['lat'])) for e in pts]
        if CRS.from_user_input(declared_crs)!=CRS.from_epsg(4326): raise ValueError('KML/GPX must be declared EPSG:4326')
        route=LineString(coords)
    else: raise ValueError('Supported alignment formats: GeoJSON, KML, GPX, CSV')
    if route.geom_type != 'LineString' or not route.is_simple or route.is_empty:
        raise ValueError('Disconnected, self-intersecting or empty alignment; supply one ordered simple route')
    xy=np.array(route.coords)[:,:2]
    if len(xy)<2 or not np.isfinite(xy).all() or (np.linalg.norm(np.diff(xy,axis=0),axis=1)==0).any():
        raise ValueError('Alignment has invalid or repeated coordinates')
    source=None if declared_crs=='LOCAL_METRE' else CRS.from_user_input(declared_crs)
    if target_crs=='LOCAL_METRE' and declared_crs!='LOCAL_METRE': raise ValueError('Local synthetic alignment must be explicitly declared LOCAL_METRE')
    if source and source.is_geographic and ((np.abs(xy[:,0])>180).any() or (np.abs(xy[:,1])>90).any()):
        raise ValueError('Longitude/latitude outside range; check coordinate order')
    if str(target_crs)!='LOCAL_METRE':
        transformer=Transformer.from_crs(source,validate_metric_crs(target_crs),always_xy=True)
        route=geom_transform(transformer.transform,route)
    if route.length<=0 or not math.isfinite(route.length): raise ValueError('Invalid route length')
    return route


def read_dem(path,target_crs=None, resolution=None, local=False):
    path=Path(path)
    if path.stat().st_size>250_000_000: raise ValueError('Clip DEM to <250 MB before import')
    with rasterio.open(path) as src:
        if src.count!=1: raise ValueError('Single elevation band required')
        if src.width*src.height>5_000_000: raise ValueError('Clip raster to fewer than 5 million source pixels first')
        if src.transform.b or src.transform.d: raise ValueError('Rotated rasters must be rectified before import')
        if local:
            if src.crs: raise ValueError('Local mode is only for ungeoreferenced synthetic fixtures')
            data=src.read(1,masked=True).astype(float).filled(np.nan)
            return data,src.transform,'LOCAL_METRE'
        if not src.crs: raise ValueError('DEM CRS is missing. Use local mode only for synthetic fixtures')
        target=validate_metric_crs(target_crs or src.crs)
        kwargs={} if resolution is None else {'resolution':resolution}
        t,w,h=calculate_default_transform(src.crs,target,src.width,src.height,*src.bounds,**kwargs)
        if w*h>250_000: raise ValueError('Projected grid exceeds 250000 cells; clip AOI (do not imply finer data accuracy)')
        out=np.full((h,w),np.nan)
        reproject(source=src.read(1,masked=True).astype(float).filled(np.nan),destination=out,
                  src_transform=src.transform,src_crs=src.crs,src_nodata=np.nan,
                  dst_transform=t,dst_crs=target,dst_nodata=np.nan,resampling=Resampling.bilinear)
        return out,t,target.to_string()


def extract_candidates(route, grid, routed, threshold_m2, manual_outlets=None):
    rows,cols=grid['rows'],grid['cols']; dx,dy=grid['dx'],grid['dy']
    if not math.isfinite(threshold_m2) or threshold_m2<=0: raise ValueError('Stream threshold must be positive m2')
    rec=routed['receiver'].ravel(); acc=routed['accumulation'].ravel()
    def xy(i):
        r,c=divmod(int(i),cols)
        return [grid['x0']+(c+.5)*dx,grid['y0']-(r+.5)*dy]
    streams=[]; raw=[]
    stream_cells=np.flatnonzero(acc*dx*dy>=threshold_m2)
    for i in stream_cells:
        j=rec[i]
        if j<0: continue
        line=LineString([xy(i),xy(j)])
        streams.append({'id':f'S-{i}', 'coordinates':[xy(i),xy(j)],'cell':int(i),'area_m2':int(acc[i])*dx*dy})
        inter=line.intersection(route)
        points=[inter] if inter.geom_type=='Point' else list(inter.geoms) if inter.geom_type=='MultiPoint' else []
        if inter.geom_type in ('LineString','MultiLineString') and not inter.is_empty:
            points=[inter.centroid]
        for p in points:
            raw.append({'original':list(p.coords)[0], 'raw_id':f'X-{i}', 'station_m':route.project(p)})
    groups=[]
    tol=1.5*math.hypot(dx,dy)
    for item in sorted(raw,key=lambda p:(p['station_m'],p['raw_id'])):
        group=next((g for g in groups if Point(g[0]['original']).distance(Point(item['original']))<=tol),None)
        if group is None: groups.append([item])
        else: group.append(item)
    for p in manual_outlets or []:
        if not all(math.isfinite(v) for v in p): raise ValueError('Invalid outlet coordinates')
        groups.append([{'original':list(p),'raw_id':f'MANUAL-{len(groups)+1}','station_m':route.project(Point(p))}])
    candidates=[]
    t=from_origin(grid['x0'],grid['y0'],dx,dy)
    stream_points=np.array([xy(i) for i in stream_cells])
    for group in groups:
        original=group[0]['original']
        if not len(stream_points): continue
        distances=np.linalg.norm(stream_points-np.array(original),axis=1)
        k=int(np.argmin(distances)); outlet=int(stream_cells[k]); snap=float(distances[k])
        if snap>tol: raise ValueError(f'Manual outlet is {snap:.1f} m from stream; exceeds {tol:.1f} m snap tolerance')
        cells=upstream(routed['receiver'],outlet)
        mask=np.zeros((rows,cols),np.uint8); mask.flat[cells]=1
        polygons=[shape(g) for g,v in shapes(mask,mask=mask.astype(bool),transform=t) if v==1]
        geom=unary_union(polygons)
        flags=basin_flags(cells,routed['valid'])
        elev=np.asarray(grid['elevation'],float).ravel()[cells]
        slope=routed['slope'].ravel()[cells]
        # Longest path to selected outlet inside this basin, distance on projected grid.
        dist={outlet:0.0}; pending=set(cells)-{outlet}
        for start in cells:
            path=[]; cur=start
            while cur not in dist and cur in pending:
                path.append(cur); cur=int(rec[cur])
            d=dist.get(cur,0.0)
            for c in reversed(path):
                d+=Point(xy(c)).distance(Point(xy(rec[c])))
                dist[c]=d; pending.discard(c)
        candidates.append(dict(id=f'C-{outlet:06d}',station_m=group[0]['station_m'],original_xy=original,
              outlet_xy=xy(outlet),outlet_cell=outlet,snap_distance_m=snap,snap_source='nearest threshold stream cell',
              source_ids=[g['raw_id'] for g in group],cells=cells,area_km2=len(cells)*dx*dy/1e6,
              basin=mapping(geom),flags=flags,landcover=[],elevation_min_m=float(np.min(elev)),
              elevation_max_m=float(np.max(elev)),slope_mean_deg=float(np.mean(slope)),flow_path_m=max(dist.values()),
              data_class='derived',geometry_source='DEM-derived candidate; not an inventoried structure'))
    for a in candidates:
        a_set=set(a['cells'])
        a['nested_with']=[b['id'] for b in candidates if a['id']!=b['id'] and a_set.intersection(b['cells'])]
        if a['nested_with']: a['flags'].append('overlapping_or_nested_basins_do_not_sum')
    return candidates,streams


def json_array(a):
    return [[float(x) if np.isfinite(x) else None for x in row] for row in a]


def process_case(dem,route,transform,crs,outdir,name='Imported study',data_class='user_supplied',threshold=9000,
                 sources=None,landcover_path=None,manual_outlets=None,preserve=None,vertical_datum='unknown — check before combining elevations'):
    outdir=Path(outdir); outdir.mkdir(parents=True,exist_ok=True)
    if crs!='LOCAL_METRE': validate_metric_crs(crs)
    rows,cols=dem.shape; dx,dy=abs(transform.a),abs(transform.e)
    if transform.b or transform.d or transform.a<=0 or transform.e>=0: raise ValueError('North-up positive-x grid required')
    routed=route_dem(dem,dx,dy,preserve)
    grid=dict(rows=rows,cols=cols,dx=dx,dy=dy,x0=transform.c,y0=transform.f,elevation=json_array(dem))
    candidates,streams=extract_candidates(route,grid,routed,threshold,manual_outlets)
    for key in ('slope','hillshade','conditioned','correction','accumulation','receiver'):
        grid[key]=json_array(routed[key])
    if landcover_path:
        with rasterio.open(landcover_path) as src:
            if not src.crs or crs=='LOCAL_METRE': raise ValueError('Land cover and DEM require actual CRS')
            land=np.zeros(dem.shape,np.uint16)
            reproject(src.read(1),land,src_transform=src.transform,src_crs=src.crs,
                      dst_transform=transform,dst_crs=crs,src_nodata=src.nodata,dst_nodata=0,resampling=Resampling.nearest)
        grid['landcover']=json_array(land)
        labels={10:'Tree cover',20:'Shrubland',30:'Grassland',40:'Cropland',50:'Built-up',60:'Bare / sparse',70:'Snow / ice',80:'Water',90:'Wetland',95:'Mangroves',100:'Moss / lichen',0:'Unavailable'}
        for c in candidates:
            codes,counts=np.unique(land.ravel()[c['cells']],return_counts=True)
            if 0 in codes: c['flags'].append('landcover_partial_coverage')
            c['landcover']=[dict(code=int(code),label=labels.get(int(code),f'Class {code}'),area_km2=int(n)*dx*dy/1e6,coefficient=None,coefficient_basis='unavailable — user assumption required') for code,n in zip(codes,counts)]
    else:
        for c in candidates: c['flags'].append('landcover_unavailable')
    rid=hashlib.sha256(dem.tobytes()+route.wkb+str(threshold).encode()+str(crs).encode()).hexdigest()[:12]
    bundle=dict(schema_version='1.0',engine_version='HC-1.0.0',id=rid,name=name,data_class=data_class,crs=crs,
        vertical_datum=vertical_datum,run_id=rid,created_at=datetime.now(timezone.utc).isoformat(),sources=sources or [],
        grid=grid,alignment=[list(p)[:2] for p in route.coords],route_length_m=route.length,candidates=candidates,streams=streams,
        threshold_m2=threshold,stationing='Computed distance along supplied route from 0+000; not official chainage',
        log=[f'Valid cells: {np.isfinite(dem).sum()}/{dem.size}; cell area {dx*dy:g} m²',
             'Original elevation retained; priority-flood spill filling, flats route to earlier flood parent',
             f'Changed cells: {np.sum(routed["correction"]>0)}; maximum correction {np.nanmax(routed["correction"]):.4f} m; uncertain corrections require review',
             'D8 distance-corrected downhill; inclusive accumulation; acyclic topological traversal passed',
             f'Terminal accumulated cells {routed["accumulation"][routed["receiver"]<0].sum()} = valid cell count',
             f'Stream threshold {threshold} m²; exact segment/route intersections; dedup within {1.5*math.hypot(dx,dy):.2f} m',
             'Nearest stream-cell outlets; original/snap coordinates retained; no hypothetical culvert burning',
             'Catchment areas count actual metric cells; boundary and NoData tests applied; overlapping basins flagged',
             'No independent GRASS cross-validation performed; inspect before engineering use'])
    if not candidates: bundle['log'].append('No candidates at this threshold; lower threshold or supply manual outlet')
    (outdir/'case.json').write_text(json.dumps(bundle,allow_nan=False,separators=(',',':')))
    features=[]
    features.append(dict(type='Feature',geometry=mapping(route),properties={'layer':'alignment','stationing':bundle['stationing']}))
    for c in candidates:
        features.append(dict(type='Feature',geometry=c['basin'],properties={k:v for k,v in c.items() if k not in ('basin','cells','landcover')}|{'layer':'basin'}))
        features.append(dict(type='Feature',geometry=mapping(Point(c['outlet_xy'])),properties={'id':c['id'],'layer':'outlet','snap_distance_m':c['snap_distance_m']}))
    fc=dict(type='FeatureCollection',features=features,crs={'type':'name','properties':{'name':crs}})
    (outdir/'layers.projected.geojson').write_text(json.dumps(fc))
    if crs!='LOCAL_METRE':
        tf=Transformer.from_crs(crs,4326,always_xy=True)
        geographic={**fc,'features':[{**f,'geometry':mapping(geom_transform(tf.transform,shape(f['geometry'])))} for f in features]}
        geographic.pop('crs')
        (outdir/'layers.wgs84.geojson').write_text(json.dumps(geographic))
    arrays={'raw':dem,**{k:routed[k] for k in ('conditioned','correction','slope','hillshade','accumulation','receiver')}}
    arrays['changed_mask']=(routed['correction']>0).astype(float)
    for c in candidates:
        mask=np.zeros(dem.shape); mask.flat[c['cells']]=1
        arrays[f'basin_{c["id"]}']=mask
    for key,a in arrays.items():
        with rasterio.open(outdir/f'{key}.tif','w',driver='GTiff',width=cols,height=rows,count=1,dtype='float32',
             transform=transform,crs=None if crs=='LOCAL_METRE' else crs,nodata=-9999,compress='deflate') as dst:
            dst.write(np.where(np.isfinite(a),a,-9999).astype('float32'),1)
            dst.update_tags(vertical_datum=vertical_datum,units='m' if key in ('raw','conditioned','correction') else 'see docs/METHODS.md',local_crs=crs)
    (outdir/'processing-log.txt').write_text('\n'.join(bundle['log']))
    return bundle

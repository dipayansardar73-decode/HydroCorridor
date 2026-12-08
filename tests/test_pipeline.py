import json
import numpy as np
import pytest
from pathlib import Path
from shapely.geometry import LineString
from rasterio.transform import from_origin
from hydrocorridor.pipeline import *
from hydrocorridor.terrain import route_dem


def test_crs_rejects_degrees():
    for crs in ('EPSG:4326','nonsense','EPSG:2263'):
        with pytest.raises(Exception): validate_metric_crs(crs)
    assert validate_metric_crs('EPSG:32643').is_projected


def test_alignment_import_reversal_and_disconnect(tmp_path):
    p=tmp_path/'r.geojson'
    p.write_text(json.dumps({'type':'LineString','coordinates':[[500000,1800000],[500100,1800000],[500100,1800100]]}))
    a=load_alignment(p,'EPSG:32643','EPSG:32643')
    b=LineString(list(a.coords)[::-1])
    assert a.length==b.length==200
    point=Point(500100,1800050)
    assert a.project(point)+b.project(point)==200
    p.write_text(json.dumps({'type':'MultiLineString','coordinates':[[[0,0],[1,0]],[[3,0],[4,0]]]}))
    with pytest.raises(ValueError): load_alignment(p,'EPSG:32643','EPSG:32643')
    p.write_text(json.dumps({'type':'LineString','coordinates':[[1,1],[1,1]]}))
    with pytest.raises(ValueError): load_alignment(p,'EPSG:32643','EPSG:32643')


def test_repeated_crossing_and_area(tmp_path):
    z=np.array([[9,8,7],[8,7,6],[7,6,5.]])
    t=from_origin(0,90,30,30)
    route=LineString([(0,30),(90,30)])
    b=process_case(z,route,t,'LOCAL_METRE',tmp_path,threshold=900)
    assert len(b['candidates'])==1 # raster-scale adjacent detections deduplicated
    c=b['candidates'][0]
    assert c['area_km2']==len(c['cells'])*900/1e6
    assert shape(c['basin']).area==pytest.approx(len(c['cells'])*900)
    assert len(c['source_ids'])>=1
    roundtrip=json.loads((tmp_path/'case.json').read_text())
    assert roundtrip['grid']['receiver']==b['grid']['receiver']
    assert (tmp_path/'raw.tif').exists()
    with rasterio.open(tmp_path/'accumulation.tif') as ds:
        assert ds.read(1)[2,2]==9


def test_no_crossing_and_manual_outlet(tmp_path):
    z=np.array([[9,8,7],[8,7,6],[7,6,5.]])
    b=process_case(z,LineString([(200,200),(300,300)]),from_origin(0,90,30,30),'LOCAL_METRE',tmp_path,threshold=900)
    assert not b['candidates']
    b=process_case(z,LineString([(200,200),(300,300)]),from_origin(0,90,30,30),'LOCAL_METRE',tmp_path,threshold=900,manual_outlets=[[75,15]])
    assert b['candidates'][0]['area_km2']==.0081
    assert b['candidates'][0]['snap_distance_m']==0


def test_local_alignment_declared_honestly(tmp_path):
    p=tmp_path/'r.csv';p.write_text('x,y\n0,0\n30,30\n')
    a=load_alignment(p,'LOCAL_METRE','LOCAL_METRE')
    assert a.length==pytest.approx(30*2**.5)
    with pytest.raises(ValueError):load_alignment(p,'EPSG:32643','LOCAL_METRE')


def test_kml_gpx_and_invalid_geometry(tmp_path):
    p=tmp_path/'r.kml';p.write_text('<kml xmlns="http://www.opengis.net/kml/2.2"><LineString><coordinates>75.67,15.91,0 75.68,15.92,0</coordinates></LineString></kml>')
    assert load_alignment(p,'EPSG:4326','EPSG:32643').length>1000
    p=tmp_path/'r.gpx';p.write_text('<gpx><trk><trkseg><trkpt lon="75.67" lat="15.91"/><trkpt lon="75.68" lat="15.92"/></trkseg></trk></gpx>')
    assert load_alignment(p,'EPSG:4326','EPSG:32643').length>1000
    p.write_text('<!DOCTYPE x><gpx/>')
    with pytest.raises(ValueError):load_alignment(p,'EPSG:4326','EPSG:32643')

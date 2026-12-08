"""Audit expected/computed values and direct high-precision arithmetic."""
import csv,json,math
from decimal import Decimal as D, localcontext
from pathlib import Path
from datetime import datetime,timezone
from hydrocorridor.calculations import screening,sediment
from hydrocorridor.pipeline import checksum
from shapely.geometry import shape
ROOT=Path(__file__).resolve().parents[1]
def cases(name):
    return {r['case_id']:{k:float(v) if k not in ('case_id','data_class','section_type','description','material_type','threshold_basis') and v else v or None for k,v in r.items()} for r in csv.DictReader((ROOT/'data'/name).open())}
screen=cases('screening_cases.csv');sed=cases('sediment_cases.csv');rows=[]
for f in json.loads((ROOT/'data/validation_cases.json').read_text())['tests']:
    if f['id'].startswith('SYN-'):actual=screening(screen[f['id']])
    elif f['id'].startswith('SED-'):actual=sediment(sed[f['id']])
    else:continue
    for k,v in f.get('expected',{}).items():
        rows.append(dict(case=f['id'],quantity=k,expected=v,computed=actual[k],relative_tolerance=f['relative_tolerance'],passed=math.isclose(v,actual[k],rel_tol=f['relative_tolerance'])))
    if 'expected_status' in f:rows.append(dict(case=f['id'],quantity='status',expected=f['expected_status'],computed=actual['status'],passed=actual['status']==f['expected_status']))
independent=[]
with localcontext() as ctx:
    ctx.prec=45
    for key,c in screen.items():
        cv=lambda k:D(str(c[k]))
        b=cv('width_m');y=cv('depth_m');z=cv('side_slope_h_v') if c['section_type']=='trapezoidal' else D(0)
        A=y*(b+z*y);P=b+2*y*(1+z*z).sqrt();R=A/P
        Q=A*R**(D(2)/D(3))*cv('energy_slope_m_m').sqrt()/cv('manning_n')
        independent.append(dict(case=key,independent_decimal_Q=str(Q),independent_decimal_runoff=str(D('.278')*cv('runoff_coefficient')*cv('rainfall_intensity_mm_h')*cv('catchment_km2')),engine_Q=screening(c)['reference_flow_m3_s'],passed=math.isclose(float(Q),screening(c)['reference_flow_m3_s'],rel_tol=1e-12)))
real=json.loads((ROOT/'data/processed/badami/case.json').read_text());g=real['grid'];realchecks=[]
receiver=[int(v) for row in g['receiver'] for v in row]
# Trace every valid cell forward, independently of reverse-graph watershed traversal.
for c in real['candidates']:
    forward=[]
    for i in range(len(receiver)):
        if g['elevation'][i//g['cols']][i%g['cols']] is None:continue
        j=i;seen=set()
        while j>=0 and j!=c['outlet_cell']:
            if j in seen:raise AssertionError('Cycle')
            seen.add(j);j=receiver[j]
        if j==c['outlet_cell']:forward.append(i)
    area=shape(c['basin']).area
    realchecks.append(dict(candidate=c['id'],reverse_cells=len(c['cells']),independent_forward_cells=len(forward),polygon_area_m2=area,cell_count_area_m2=len(forward)*g['dx']*g['dy'],passed=forward==c['cells'] and math.isclose(area,len(forward)*g['dx']*g['dy'],rel_tol=1e-8),flags=c['flags']))
verification=dict(release='HC-1.0.0',generated_at=datetime.now(timezone.utc).isoformat(),supplied_fixture_checks=rows,independent_decimal_checks=independent,public_case_checks=realchecks,fixture_sha256=checksum(ROOT/'data/validation_cases.json'),advanced_HDS5='NOT VALIDATED / UNAVAILABLE; no headwater procedure released',external_GIS_validation='GRASS/HY-8 not run; topology consistency is not independent hydrologic ground truth',real_case_visual_review='Actual public terrain and computed rendering inspected in running app; no surveyed catchment validation')
assert all(r['passed'] for r in rows+independent+realchecks)
(ROOT/'docs/verification-results.json').write_text(json.dumps(verification,indent=2))
with (ROOT/'docs/verification-results.csv').open('w') as f:
    w=csv.DictWriter(f,['case','quantity','expected','computed','relative_tolerance','passed'],lineterminator='\n');w.writeheader();w.writerows(rows)
print(f'{len(rows)} golden comparisons, {len(independent)} independent Decimal cases, {len(realchecks)} public topology/area checks passed')

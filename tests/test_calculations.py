import csv
import json
import math
from pathlib import Path
import pytest
from hydrocorridor.calculations import *

ROOT = Path(__file__).resolve().parents[1]
FIXTURES = json.loads((ROOT/'data/validation_cases.json').read_text())['tests']
SCREEN = {c['case_id']: {k: float(v) if k not in ('case_id','data_class','section_type','description') else v for k,v in c.items()} for c in csv.DictReader((ROOT/'data/screening_cases.csv').open())}
SED = {c['case_id']: {k: float(v) if v and k not in ('case_id','data_class','material_type','threshold_basis') else v or None for k,v in c.items()} for c in csv.DictReader((ROOT/'data/sediment_cases.csv').open())}

@pytest.mark.parametrize('f',[f for f in FIXTURES if f['id'].startswith(('SYN-','SED-'))],ids=lambda f:f['id'])
def test_golden(f):
    actual = screening(SCREEN[f['id']]) if f['id'].startswith('SYN') else sediment(SED[f['id']])
    if 'expected_status' in f:
        assert actual['status'] == f['expected_status']
        assert actual['shields'] is None
    for key,value in f.get('expected',{}).items():
        assert actual[key] == pytest.approx(value,rel=f['relative_tolerance'])


def test_weighted_and_exact_dimension_check():
    c = weighted_coefficient([.06,.04],[.8,.3])
    assert c == pytest.approx(.6)
    assert rational(c,50,.1) == pytest.approx(.834)
    assert rational(.5,40,.1) == pytest.approx(.556)
    # Independent dimensional conversion differs by deliberate rounded factor.
    assert abs(rational(.5,40,.1) - (.5*.04*100000/3600)) < .0005

@pytest.mark.parametrize('c,i,a',[(1.2,40,.1),(-.1,40,.1),(.5,-1,.1),(.5,40,0),(.5,40,-1),(None,40,.1),(.5,math.inf,.1),(math.nan,40,.1),(True,40,.1)])
def test_invalid_rational(c,i,a):
    with pytest.raises(ValueError): rational(c,i,a)

@pytest.mark.parametrize('args',[([],[]),([0],[.5]),([1],[2]),([1,2],[.5]),([1],[-1])])
def test_invalid_weighted(args):
    with pytest.raises(ValueError): weighted_coefficient(*args)


def test_units_and_no_flow():
    with pytest.raises(ValueError): rational(.5,40,100,area_unit='m2')
    assert rational(0,0,.1) == 0
    assert conveyance('rectangular',2,0,0,.015,.005)['reference_flow_m3_s'] == 0
    assert normal_depth(0,'rectangular',2,0,.015,.005,2) == 0

@pytest.mark.parametrize('shape,b,z',[('rectangular',2,0),('trapezoidal',1.2,1.5)])
def test_depth_inverse(shape,b,z):
    q = conveyance(shape,b,.6,z,.02,.003)['reference_flow_m3_s']
    y = normal_depth(q,shape,b,z,.02,.003,2)
    assert y == pytest.approx(.6,abs=1e-10)
    assert normal_depth(q*1000,shape,b,z,.02,.003,2) is None


def test_critical_depth():
    y = critical_depth_rectangular(4,2)
    A = y*2
    assert (4/A)/math.sqrt(G*y) == pytest.approx(1)
    assert critical_depth_rectangular(0,2) == 0

@pytest.mark.parametrize('changes',[{'manning_n':0},{'width_m':0},{'depth_m':-1},{'energy_slope_m_m':0},{'side_slope_h_v':-1},{'section_type':'circular'}])
def test_invalid_hydraulics(changes):
    with pytest.raises(ValueError): screening({**SCREEN['SYN-01'],**changes})

@pytest.mark.parametrize('changes',[{'d50_mm':0},{'grain_density_kg_m3':900},{'theta_critical':None},{'threshold_basis':''},{'radius_m':0},{'energy_slope_m_m':-1}])
def test_invalid_sediment(changes):
    with pytest.raises(ValueError): sediment({**SED['SED-01'],**changes})


def test_rainfall_scale_and_interval():
    assert rainfall_rate(100,'mm',30,scale=.1) == 20
    assert rainfall_rate(10,'mm/h') == 10
    with pytest.raises(ValueError): rainfall_rate(10,'mm',0)
    with pytest.raises(ValueError): rainfall_rate(10,'in/h')

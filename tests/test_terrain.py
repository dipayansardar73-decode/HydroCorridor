import numpy as np
import pytest
from hydrocorridor.terrain import route_dem, upstream, basin_flags


def test_supplied_dem():
    z = np.loadtxt('data/synthetic_dem.asc',skiprows=6)
    out = route_dem(z,30,30)
    assert out['accumulation'][2,2] == 9
    cells = upstream(out['receiver'],8)
    assert len(cells)*30*30 == 8100
    assert basin_flags(cells,out['valid']) == ['incomplete_upstream_boundary']


def test_diagonal_distance_corrected():
    # E gradient=2/30 vs SE=2.5/(30 sqrt(2)): route east.
    z = np.array([[20,20,20],[20,10,8],[20,20,7.5]])
    assert route_dem(z,30,30)['receiver'][1,1] == 5


def test_sink_filled_and_preserved():
    z = np.array([[5,5,5],[5,1,5],[5,5,4.]])
    out = route_dem(z,30,30)
    assert out['conditioned'][1,1] == 4
    assert out['correction'][1,1] == 3
    mask = np.zeros_like(z,bool); mask[1,1] = True
    out = route_dem(z,30,30,mask)
    assert out['conditioned'][1,1] == 1
    assert out['receiver'][1,1] == -1
    assert out['accumulation'][1,1] == 9


def test_flats_acyclic_repeatable_conservation():
    z = np.ones((10,10))
    a,b = route_dem(z,30,30),route_dem(z,30,30)
    assert np.array_equal(a['receiver'],b['receiver'])
    assert a['accumulation'][a['receiver']<0].sum() == 100


def test_nodata_flags():
    z = np.array([[5,4,3],[4,np.nan,2],[3,2,1]])
    a = route_dem(z,30,30)
    assert a['accumulation'][1,1] == 0
    cells = upstream(a['receiver'],8)
    assert 'incomplete_upstream_nodata' in basin_flags(cells,a['valid'])

@pytest.mark.parametrize('z,dx,dy',[(np.zeros((1,3)),30,30),(np.full((3,3),np.nan),30,30),(np.ones((3,3)),0,30)])
def test_invalid(z,dx,dy):
    with pytest.raises(ValueError): route_dem(z,dx,dy)

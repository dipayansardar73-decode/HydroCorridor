"""Pure SI equations. The same golden fixtures exercise browser TypeScript.
No hydraulic design or field accuracy claim is made by these functions.
"""
import math

G = 9.81
RATIONAL_FACTOR = 0.278


def number(value, name, minimum=0, strict=False):
    if isinstance(value, bool) or not isinstance(value, (float, int)) or not math.isfinite(value):
        raise ValueError(f'{name} must be a finite number')
    if value < minimum or (strict and value == minimum):
        raise ValueError(f'{name} must be {">" if strict else ">="} {minimum}')
    return float(value)


def rational(C, intensity, area, area_unit='km2', intensity_unit='mm/h'):
    if area_unit != 'km2' or intensity_unit != 'mm/h':
        raise ValueError('Rational Method requires km2 and mm/h')
    number(C, 'C')
    if C > 1:
        raise ValueError('C must be <= 1')
    return RATIONAL_FACTOR * C * number(intensity, 'intensity') * number(area, 'area', strict=True)


def weighted_coefficient(areas, coefficients):
    if not areas or len(areas) != len(coefficients):
        raise ValueError('Matching nonempty area/coefficient arrays required')
    for a, c in zip(areas, coefficients):
        number(a, 'class area')
        number(c, 'class C')
        if c > 1:
            raise ValueError('Class C must be <= 1')
    total = number(sum(areas), 'total area', strict=True)
    return sum(a*c for a, c in zip(areas, coefficients)) / total


def geometry(shape, b, y, z=0):
    number(b, 'bottom width', strict=True)
    number(y, 'depth')
    number(z, 'side slope')
    if shape not in ('rectangular', 'trapezoidal'):
        raise ValueError('Supported shapes: rectangular, trapezoidal')
    z = z if shape == 'trapezoidal' else 0
    A = y * (b + z*y)
    P = b + 2*y*math.sqrt(1+z*z)
    T = b + 2*z*y
    return dict(flow_area_m2=A, wetted_perimeter_m=P, top_width_m=T, hydraulic_radius_m=A/P)


def conveyance(shape, b, y, z, n, slope):
    number(n, 'Manning n', strict=True)
    number(slope, 'energy slope', strict=True)
    v = geometry(shape, b, y, z)
    A, R, T = v['flow_area_m2'], v['hydraulic_radius_m'], v['top_width_m']
    Q = A * R**(2/3) * math.sqrt(slope) / n
    V = Q/A if A else 0
    return dict(**v, reference_flow_m3_s=Q, reference_velocity_m_s=V,
                froude_reference=V/math.sqrt(G*A/T) if A else 0)


def normal_depth(demand, shape, b, z, n, slope, max_depth):
    number(demand, 'demand')
    number(max_depth, 'allowable depth', strict=True)
    upper = conveyance(shape, b, max_depth, z, n, slope)['reference_flow_m3_s']
    if demand == 0:
        return 0.0
    if demand > upper:
        return None
    lo, hi = 0.0, max_depth
    for _ in range(90):
        mid = (lo+hi)/2
        if conveyance(shape, b, mid, z, n, slope)['reference_flow_m3_s'] < demand:
            lo = mid
        else:
            hi = mid
    return (lo+hi)/2


def critical_depth_rectangular(demand, b):
    return (number(demand, 'demand')**2 / (G * number(b, 'width', strict=True)**2))**(1/3)


def screening(c):
    q = rational(c['runoff_coefficient'], c['rainfall_intensity_mm_h'], c['catchment_km2'])
    out = conveyance(c['section_type'], c['width_m'], c['depth_m'], c['side_slope_h_v'], c['manning_n'], c['energy_slope_m_m'])
    ref = out['reference_flow_m3_s']
    return dict(runoff_m3_s=q, **out, demand_reference_ratio=q/ref if ref else None)


def sediment(c):
    if c.get('material_type') != 'noncohesive':
        return dict(status='not_applicable', shields=None, reason='Not assessed — field data required for unknown/cohesive sediment')
    d = number(c.get('d50_mm'), 'd50 in mm', strict=True)/1000
    rw = number(c.get('water_density_kg_m3'), 'water density', strict=True)
    rs = number(c.get('grain_density_kg_m3'), 'grain density', strict=True)
    if rs <= rw:
        raise ValueError('Grain density must exceed water density')
    R = number(c.get('radius_m'), 'hydraulic radius', strict=True)
    s = number(c.get('energy_slope_m_m'), 'energy slope')
    tc = number(c.get('theta_critical'), 'critical Shields', strict=True)
    if not str(c.get('threshold_basis', '')).strip():
        raise ValueError('Threshold method or explicit scenario basis required')
    tau = rw * G * R * s
    den = (rs-rw)*G*d
    return dict(status='assessed_scenario', average_shear_pa=tau, critical_shear_pa=tc*den,
                shields=tau/den, threshold_ratio=tau/den/tc)


def rainfall_rate(value, unit, duration_minutes=None, scale=1):
    number(scale, 'scale', strict=True)
    value = number(value, 'rainfall') * scale
    if unit == 'mm/h':
        return value
    if unit == 'mm':
        return value * 60 / number(duration_minutes, 'interval minutes', strict=True)
    raise ValueError('Rainfall units must be mm or mm/h')

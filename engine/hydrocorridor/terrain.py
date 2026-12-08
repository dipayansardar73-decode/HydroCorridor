"""Transparent priority-flood / D8 research pipeline. Not GRASS-equivalent."""
import heapq
import math
from collections import deque
import numpy as np
from scipy.ndimage import binary_dilation, distance_transform_edt

NEIGHBOURS = [(dr, dc) for dr in (-1,0,1) for dc in (-1,0,1) if dr or dc]


def neighbours(i, rows, cols):
    r, c = divmod(int(i), cols)
    for dr, dc in NEIGHBOURS:
        rr, cc = r+dr, c+dc
        if 0 <= rr < rows and 0 <= cc < cols:
            yield rr*cols+cc, dr, dc


def route_dem(raw, dx, dy, preserve=None):
    raw = np.asarray(raw, dtype=float)
    if raw.ndim != 2 or min(raw.shape) < 2 or raw.size > 250_000:
        raise ValueError('DEM must be 2D, at least 2x2, at most 250000 cells; clip before processing')
    if not math.isfinite(dx*dy) or dx <= 0 or dy <= 0:
        raise ValueError('Positive finite metre pixel sizes required')
    rows, cols = raw.shape
    valid = np.isfinite(raw)
    if not valid.any():
        raise ValueError('DEM has no valid cells')
    boundary = np.zeros(raw.shape, dtype=bool)
    boundary[[0,-1],:] = True
    boundary[:,[0,-1]] = True
    adjacent = binary_dilation(~valid, structure=np.ones((3,3))) & valid
    preserve = np.zeros_like(valid) if preserve is None else np.asarray(preserve, bool)
    if preserve.shape != valid.shape or (preserve & ~valid).any():
        raise ValueError('Preserved depressions mask must match valid DEM cells')
    seed = (boundary | adjacent | preserve) & valid
    z = raw.copy().ravel()
    seen = seed.ravel().copy()
    parent = np.full(raw.size, -1, dtype=int)
    rank = np.full(raw.size, -1, dtype=int)
    heap = [(float(z[i]),int(i)) for i in np.flatnonzero(seed)]
    heapq.heapify(heap)
    order = 0
    while heap:
        height, i = heapq.heappop(heap)
        rank[i] = order
        order += 1
        for j, _, _ in neighbours(i, rows, cols):
            if valid.flat[j] and not seen[j]:
                seen[j] = True
                z[j] = max(float(z[j]), height)
                parent[j] = i
                heapq.heappush(heap, (float(z[j]),j))
    receiver = np.full(raw.size,-1,dtype=int)
    for i in np.flatnonzero(valid):
        if preserve.flat[i]:
            continue
        best, target = 0.0, -1
        for j, dr, dc in neighbours(i,rows,cols):
            if not valid.flat[j]:
                continue
            gradient = (z[i]-z[j])/math.hypot(dc*dx,dr*dy)
            if gradient > best:
                best, target = gradient, j
        if target < 0 and parent[i] >= 0 and z[parent[i]] == z[i]:
            target = parent[i]
        receiver[i] = target
    indegree = np.zeros(raw.size, dtype=int)
    for j in receiver[receiver >= 0]:
        indegree[j] += 1
    queue = deque(int(i) for i in np.flatnonzero(valid.ravel() & (indegree == 0)))
    accumulation = valid.ravel().astype(int)
    topo = []
    while queue:
        i = queue.popleft()
        topo.append(i)
        j = receiver[i]
        if j >= 0:
            accumulation[j] += accumulation[i]
            indegree[j] -= 1
            if indegree[j] == 0:
                queue.append(int(j))
    if len(topo) != int(valid.sum()):
        raise ValueError('Routing cycle detected')
    if accumulation[(receiver < 0) & valid.ravel()].sum() != valid.sum():
        raise ValueError('Drainage area is not conserved')
    nearest = distance_transform_edt(~valid, return_distances=False, return_indices=True)
    support = raw[tuple(nearest)]
    gy, gx = np.gradient(support, dy, dx)
    slope_rad = np.arctan(np.hypot(gx, gy))
    # Surface normal dotted with sun vector: north is negative row direction.
    az, alt = math.radians(315), math.radians(45)
    shade = (math.sin(alt) - gx*math.sin(az)*math.cos(alt) + gy*math.cos(az)*math.cos(alt))/np.sqrt(1+gx*gx+gy*gy)
    slope = np.where(valid,np.degrees(slope_rad),np.nan)
    shade = np.where(valid,np.clip(shade,0,1),np.nan)
    return dict(conditioned=z.reshape(raw.shape), correction=z.reshape(raw.shape)-raw,
                receiver=receiver.reshape(raw.shape), accumulation=accumulation.reshape(raw.shape),
                slope=slope, hillshade=shade, valid=valid, adjacent_nodata=adjacent, rank=rank.reshape(raw.shape))


def upstream(receiver, outlet):
    rec = np.asarray(receiver).ravel()
    if not 0 <= outlet < rec.size:
        raise ValueError('Outlet index outside grid')
    parents = [[] for _ in range(rec.size)]
    for i, j in enumerate(rec):
        if j >= 0:
            parents[j].append(i)
    found = {int(outlet)}
    todo = [int(outlet)]
    while todo:
        for i in parents[todo.pop()]:
            if i not in found:
                found.add(i)
                todo.append(i)
    return sorted(found)


def basin_flags(cells, valid):
    rows, cols = valid.shape
    flags = []
    if any(divmod(i,cols)[0] in (0,rows-1) or divmod(i,cols)[1] in (0,cols-1) for i in cells):
        flags.append('incomplete_upstream_boundary')
    if any(not valid.flat[j] for i in cells for j,_,_ in neighbours(i,rows,cols)):
        flags.append('incomplete_upstream_nodata')
    return flags

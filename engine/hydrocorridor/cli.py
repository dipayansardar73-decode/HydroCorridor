import argparse
import json
from pathlib import Path
from .pipeline import read_dem,load_alignment,process_case,checksum


def main():
    p=argparse.ArgumentParser(description='HydroCorridor local raster processing. Outputs portable case.json plus GIS artefacts.')
    p.add_argument('--dem',required=True)
    p.add_argument('--alignment',required=True)
    p.add_argument('--alignment-crs',required=True)
    p.add_argument('--target-crs',default='EPSG:32643')
    p.add_argument('--resolution',type=float)
    p.add_argument('--local-synthetic',action='store_true')
    p.add_argument('--threshold-m2',type=float,default=9000)
    p.add_argument('--landcover')
    p.add_argument('--preserve-depressions',help='Aligned raster: nonzero valid cells are preserved sinks')
    p.add_argument('--outlet',nargs=2,type=float,action='append',help='Manual projected x y; snapped with recorded distance')
    p.add_argument('--vertical-datum',default='unknown — field verification required')
    p.add_argument('--name',default='User-supplied corridor')
    p.add_argument('--out',required=True)
    args=p.parse_args()
    try:
        dem,t,crs=read_dem(args.dem,args.target_crs,args.resolution,args.local_synthetic)
        route=load_alignment(args.alignment,args.alignment_crs,crs)
        preserve=None
        if args.preserve_depressions:
            import rasterio
            with rasterio.open(args.preserve_depressions) as src:
                if src.shape!=dem.shape or src.transform!=t or (crs!='LOCAL_METRE' and str(src.crs)!=crs):
                    raise ValueError('Preserved depression mask must match projected DEM grid/CRS exactly')
                preserve=src.read(1,masked=True).filled(0)!=0
        sources=[dict(id=kind,data_class='synthetic' if args.local_synthetic else 'user_supplied',uri=Path(path).name,sha256=checksum(path),license='user must confirm redistribution rights',units='m' if kind=='dem' else 'declared coordinate units') for kind,path in [('dem',args.dem),('alignment',args.alignment)]]
        if args.landcover: sources.append(dict(id='landcover',data_class='user_supplied',uri=Path(args.landcover).name,sha256=checksum(args.landcover),license='user supplied'))
        b=process_case(dem,route,t,crs,args.out,args.name,'synthetic' if args.local_synthetic else 'user_supplied',args.threshold_m2,sources,args.landcover,args.outlet,preserve,args.vertical_datum)
        print(json.dumps({'case':str(Path(args.out)/'case.json'),'candidates':len(b['candidates']),'run_id':b['id'],'log':b['log']},indent=2))
    except (ValueError,KeyError,OSError) as e:
        p.exit(2,f'Import rejected: {e}\n')

if __name__=='__main__': main()

#!/usr/bin/env python3
"""Check independently whether heatmap positions retain usable UTC timestamps."""
import urllib.request, pyarrow.parquet as pq, io, json
from datetime import datetime
root="https://huggingface.co/datasets/alexisplacet/adsblol_globe_history/resolve/main/v2023.03.27-planes-readsb-prod-0/heatmaps"
url=root+"/22_positions.parquet"
with urllib.request.urlopen(urllib.request.Request(url,headers={"User-Agent":"Altitude archive timestamp verification (github.com/bffdnl/altitude)"}),timeout=45) as r:
    b=r.read(15_000_001)
if len(b)>15_000_000:raise ValueError("File too large")
p=pq.ParquetFile(io.BytesIO(b))
print("Heatmap schema",p.schema_arrow)
t=p.read()
print("Heatmap rows",t.num_rows,"bytes",len(b),"columns",t.column_names)
for k in ["icao","hex","icao24","aircraft_id","aircraft"]:
    if k not in t.column_names:continue
    values=t[k].to_pylist()
    def match(v):
        if isinstance(v,bytes):return v==bytes.fromhex("44ce66")
        if isinstance(v,str):return v.lower()=="44ce66"
        if isinstance(v,int):return v==int("44ce66",16)
        if isinstance(v,list):return v==[0x44,0xce,0x66]
        return False
    sel=[i for i,v in enumerate(values) if match(v)]
    print("Matching rows",k,len(sel))
    if sel:
        for i in [sel[0],sel[len(sel)//2],sel[-1]]:
            print("Selected observation",json.dumps({x:t[x][i].as_py() for x in t.column_names},default=lambda v:v.hex() if isinstance(v,bytes) else str(v)))

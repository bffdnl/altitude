#!/usr/bin/env python3
"""Independent check of Parquet timestamp interpretation."""
import urllib.request, pyarrow.parquet as pq, io, json
from datetime import datetime
url="https://huggingface.co/datasets/alexisplacet/adsblol_globe_history/resolve/main/v2023.03.27-planes-readsb-prod-0/traces_66.parquet"
with urllib.request.urlopen(urllib.request.Request(url,headers={"User-Agent":"Altitude archive timestamp verification (github.com/bffdnl/altitude)"}),timeout=45) as r:
    b=r.read(10_000_001)
if len(b)>10_000_000:raise ValueError("File too large")
p=pq.ParquetFile(io.BytesIO(b))
print("Parquet timestamp schema",p.schema_arrow.field("timestamp"))
t=p.read(columns=["icao","timestamp","lat","lon"])
ids=t["icao"].to_pylist();dates=t["timestamp"].to_pylist()
sel=[i for i,v in enumerate(ids) if v==bytes.fromhex("44ce66")]
print("Matching rows",len(sel))
if not sel:raise ValueError("No matching rows")
print("Timestamp range",min(dates[i] for i in sel),max(dates[i] for i in sel))
print("First and last",[(str(dates[i]),t["lat"][i].as_py(),t["lon"][i].as_py()) for i in (sel[0],sel[-1])])
print("Original same coordinates: 05:31:45.470 UTC and 20:26:51.560 UTC")

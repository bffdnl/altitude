#!/usr/bin/env python3
"""One-shot diagnostic: locate an ADSB.lol trace in a public TAR and verify HTTP Range.
No whole-archive storage, no case data written, no automated retries.
Source: ADSB.lol (ODbL 1.0).
"""
import gzip, hashlib, json, re, tarfile, urllib.request, pathlib
ROOT = "https://github.com/adsblol/globe_history_2023/releases/download/v2023.03.27-planes-readsb-prod-0/v2023.03.27-planes-readsb-prod-0.tar"
HEX = "44ce66"
ORIGIN = "https://bffdnl.github.io"
TOTAL = 988856320
def get(r=None):
    headers = {"User-Agent":"Altitude archive integration test (github.com/bffdnl/altitude)","Accept-Encoding":"identity","Origin":ORIGIN}
    if r: headers["Range"] = r
    return urllib.request.urlopen(urllib.request.Request(ROOT, headers=headers),timeout=50)
def show_headers(res):
    print(json.dumps({"http":res.status,"content_range":res.headers.get("Content-Range"),"accept_ranges":res.headers.get("Accept-Ranges"),"cors":res.headers.get("Access-Control-Allow-Origin"),"content_length":res.headers.get("Content-Length")}), flush=True)
with get("bytes=0-511") as res:
    show_headers(res)
    if res.status != 206 or res.headers.get("Content-Range") != f"bytes 0-511/{TOTAL}":
        raise RuntimeError("Range not supported or unexpected response")
    assert len(res.read(512)) == 512
print("Locating exact TAR member with one sequential stream (not stored)...",flush=True)
class Meter:
    def __init__(self,src):self.src=src;self.n=0
    def read(self,size=-1):
        data=self.src.read(size);self.n+=len(data);return data
with get() as res:
    if res.status!=200 or int(res.headers.get("Content-Length","0"))!=TOTAL:
        raise RuntimeError("Wrong archive size/status")
    met=Meter(res)
    with tarfile.open(fileobj=met,mode="r|",bufsize=65536) as tar:
        for member in tar:
            if member.isfile() and pathlib.PurePosixPath(member.name).name in (f"trace_full_{HEX}.json",f"trace_full_{HEX}.json.gz"):
                if not 0<member.size<=10_000_000:raise RuntimeError("Unsafe member size")
                original=tar.extractfile(member).read()
                offset=member.offset_data
                size=member.size
                print(json.dumps({"member":member.name,"offset":offset,"size":size,"scan_bytes":met.n}),flush=True)
                break
        else: raise RuntimeError("Member not found")
assert len(original)==size
with get(f"bytes={offset}-{offset+size-1}") as res:
    show_headers(res)
    if res.status!=206 or res.headers.get("Content-Range")!=f"bytes {offset}-{offset+size-1}/{TOTAL}":raise RuntimeError("Exact range failed")
    selected=res.read(size+1)
assert selected==original
raw=gzip.decompress(selected) if selected.startswith(b"\x1f\x8b") else selected
data=json.loads(raw)
assert str(data.get("icao") or data.get("hex") or "").lower()==HEX or re.fullmatch(r".*trace_full_"+HEX+r"\.json(?:\.gz)?",member.name)
trace=data["trace"]
print(json.dumps({"range_bytes":len(selected),"original_bytes":TOTAL,"sha256":hashlib.sha256(selected).hexdigest(),"trace_points_day":len(trace),"timestamp":data.get("timestamp"),"hex":data.get("icao") or data.get("hex"),"range_verified":True}),flush=True)
pathlib.Path("range-probe.json").write_text(json.dumps({"url":ROOT,"day":"2023-03-27","hex":HEX,"offset":offset,"size":size,"total":TOTAL,"sha256":hashlib.sha256(selected).hexdigest()},indent=2))

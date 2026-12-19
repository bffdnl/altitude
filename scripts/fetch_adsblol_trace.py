#!/usr/bin/env python3
"""Retrieve one aircraft/day from public ADSB.lol TAR releases (ODbL 1.0).
One sequential scan on first use; thereafter verified HTTP Range using cached byte offsets.
Never stores the daily TAR, never polls or retries on HTTP errors.
"""
import argparse, base64, datetime as dt, gzip, hashlib, io, json, pathlib, re, tarfile, urllib.error, urllib.request
MAX_ARCHIVE=8_000_000_000
MAX_MEMBER=10_000_000
MAX_JSON=32_000_000
UA="Altitude historical archive extractor (https://github.com/bffdnl/altitude)"
LICENSE="https://opendatacommons.org/licenses/odbl/1-0/"
def request(url, byte_range=None):
    if not url.startswith(("https://api.github.com/repos/adsblol/","https://github.com/adsblol/")):
        raise ValueError("Unexpected source URL")
    h={"User-Agent":UA,"Accept-Encoding":"identity"}
    if byte_range: h["Range"]=byte_range
    return urllib.request.urlopen(urllib.request.Request(url,headers=h),timeout=60)
def release_for(day, replica):
    repo=f"globe_history_{day[:4]}"
    prefix=f"v{day.replace('-','.')}-planes-readsb-"
    choices=[replica] if replica!="auto" else (["test-0","test-1","staging-0"] if day<"2023-03-11" else ["prod-0","prod-1","staging-0"])
    for pod in choices:
        tag=prefix+pod
        try:
            with request(f"https://api.github.com/repos/adsblol/{repo}/releases/tags/{tag}") as r:
                rel=json.load(r)
        except urllib.error.HTTPError as e:
            if e.code==404: continue
            raise
        if rel.get("tag_name")!=tag or not isinstance(rel.get("assets"),list): raise ValueError("Invalid release metadata")
        assets=rel["assets"]
        plain=[a for a in assets if a.get("name")==tag+".tar"]
        parts=sorted((a for a in assets if re.fullmatch(re.escape(tag)+r"\.tar\.[a-z]{2}",a.get("name",""))),key=lambda a:a["name"])
        if plain and parts:raise ValueError("Ambiguous TAR assets")
        if not plain and not parts:continue
        assets=plain or parts
        if parts and [a["name"][-2:] for a in parts]!=[chr(97+i//26)+chr(97+i%26) for i in range(len(parts))]:
            raise ValueError("Missing or out-of-order TAR parts")
        out=[]
        for a in assets:
            name=a["name"]
            url=f"https://github.com/adsblol/{repo}/releases/download/{tag}/{name}"
            if a.get("browser_download_url")!=url or not isinstance(a.get("size"),int) or a["size"]<=0:
                raise ValueError("Invalid release asset")
            out.append({"name":name,"id":a["id"],"size":a["size"],"url":url,"digest":a.get("digest")})
        if sum(a["size"] for a in out)>MAX_ARCHIVE:raise ValueError("Archive exceeds 8 GB safety limit")
        return {"tag":tag,"repo":repo,"release":f"https://github.com/adsblol/{repo}/releases/tag/{tag}","assets":out}
    raise ValueError("No matching archive release found for date/replica")
class Multipart:
    """Sequential readable stream across uncompressed TAR parts; close as soon as located."""
    def __init__(self,assets,fetch=request):
        self.assets=assets;self.fetch=fetch;self.i=0;self.res=None;self.left=0;self.transferred=0
    def read(self,n):
        chunks=[]
        while n:
            if self.res is None:
                if self.i>=len(self.assets):break
                a=self.assets[self.i];self.res=self.fetch(a["url"]);self.left=a["size"];self.i+=1
                if self.res.status!=200 or int(self.res.headers.get("Content-Length","0"))!=self.left:
                    raise ValueError("Archive asset size/status mismatch")
            b=self.res.read(min(n,self.left))
            if not b:raise ValueError("Truncated asset")
            chunks.append(b);self.left-=len(b);n-=len(b);self.transferred+=len(b)
            if self.left==0:self.res.close();self.res=None
        return b"".join(chunks)
    def close(self):
        if self.res:self.res.close();self.res=None
def scan(assets,hexid,fetch=request):
    stream=Multipart(assets,fetch)
    try:
        with tarfile.open(fileobj=stream,mode="r|",bufsize=65536) as tar:
            for m in tar:
                if m.isfile() and pathlib.PurePosixPath(m.name).name in (f"trace_full_{hexid}.json",f"trace_full_{hexid}.json.gz") and "traces" in pathlib.PurePosixPath(m.name).parts:
                    if not 0<m.size<=MAX_MEMBER:raise ValueError("Trace member exceeds safety limit")
                    raw=tar.extractfile(m).read()
                    if len(raw)!=m.size:raise ValueError("Truncated trace")
                    return raw,m.offset_data,m.name,stream.transferred
            raise ValueError("Aircraft trace not present in selected archive replica")
    finally:stream.close()
def ranged(assets,offset,size,fetch=request):
    total=sum(a["size"] for a in assets)
    if not isinstance(offset,int) or not isinstance(size,int) or offset<0 or not 0<size<=MAX_MEMBER or offset+size>total:raise ValueError("Invalid cached byte interval")
    parts=[];pos=0;end=offset+size
    for a in assets:
        lo=max(offset,pos);hi=min(end,pos+a["size"])
        if lo<hi:
            start=lo-pos;last=hi-pos-1
            with fetch(a["url"],f"bytes={start}-{last}") as r:
                if r.status!=206 or r.headers.get("Content-Range")!=f"bytes {start}-{last}/{a['size']}":raise ValueError("Range refused; no full-download retry")
                data=r.read(hi-lo+1)
                if len(data)!=hi-lo:raise ValueError("Incomplete byte range")
                parts.append(data)
        pos+=a["size"]
    b=b"".join(parts)
    if len(b)!=size:raise ValueError("Incomplete member")
    return b
def check(raw,hexid,day):
    if raw.startswith(b"\x1f\x8b"):
        with gzip.GzipFile(fileobj=io.BytesIO(raw)) as z:data=z.read(MAX_JSON+1)
    else:data=raw
    if len(data)>MAX_JSON:raise ValueError("Trace JSON exceeds safety limit")
    val=json.loads(data)
    if str(val.get("icao") or val.get("hex") or "").lower()!=hexid or not isinstance(val.get("trace"),list) or not val["trace"]:raise ValueError("Trace HEX/format mismatch")
    stamp=val.get("timestamp")
    if not isinstance(stamp,(int,float)) or not 0<stamp<4_102_444_800 or dt.datetime.fromtimestamp(stamp,dt.timezone.utc).date().isoformat()!=day:raise ValueError("Trace UTC date mismatch")
    return len(val["trace"])
def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--day",required=True);p.add_argument("--hex",required=True);p.add_argument("--replica",default="auto",choices=["auto","prod-0","prod-1","staging-0","test-0","test-1"])
    p.add_argument("--cache",type=pathlib.Path,default=pathlib.Path(".adsblol-offset.json"));p.add_argument("--out",type=pathlib.Path,default=pathlib.Path("archive-result"))
    a=p.parse_args();d=dt.date.fromisoformat(a.day);h=a.hex.strip().lower()
    if d.isoformat()!=a.day or d<dt.date(2023,2,16) or d>=dt.datetime.now(dt.timezone.utc).date() or not re.fullmatch("[a-f0-9]{6}",h):p.error("Use a completed UTC day from 2023-02-16 and a six-digit HEX")
    rel=release_for(a.day,a.replica);assets=rel["assets"];ident={"day":a.day,"hex":h,"release":rel["release"],"assets":assets}
    try: cached=json.loads(a.cache.read_text())
    except (OSError,ValueError):cached={}
    if cached.get("identity")==ident:
        offset,size,member=cached["offset"],cached["size"],cached["member"]
        if pathlib.PurePosixPath(member).name not in (f"trace_full_{h}.json",f"trace_full_{h}.json.gz"):raise ValueError("Cached member identity mismatch")
        raw=ranged(assets,offset,size)
        if hashlib.sha256(raw).hexdigest()!=cached["sha256"]:raise ValueError("Cached byte-range SHA-256 mismatch; no automatic retry")
        method="HTTP Range";transferred=size
    else:
        raw,offset,member,transferred=scan(assets,h);size=len(raw);method="sequential TAR scan"
    count=check(raw,h,a.day)
    digest=hashlib.sha256(raw).hexdigest()
    a.cache.write_text(json.dumps({"identity":ident,"offset":offset,"size":size,"member":member,"sha256":digest}))
    packet={"schema":"altitude/adsblol-archive/v1","day":a.day,"hex":h,"source":{"release":rel["release"],"assets":assets,"license":LICENSE,"member":member,"offset":offset,"size":size,"sha256":digest,"method":method,"transferredBytes":transferred,"retrievedAt":dt.datetime.now(dt.timezone.utc).isoformat(),"pointCountDay":count},"data":base64.b64encode(raw).decode("ascii")}
    a.out.mkdir(parents=True,exist_ok=True);target=a.out/f"adsblol-{a.day}-{h}.json";target.write_text(json.dumps(packet,separators=(",",":")))
    print(json.dumps({"day":a.day,"hex":h,"method":method,"trace_bytes":size,"archive_bytes":sum(x["size"] for x in assets),"transferred_bytes":transferred,"points_day":count,"sha256":digest,"release":rel["release"]}),flush=True)
if __name__=="__main__":main()

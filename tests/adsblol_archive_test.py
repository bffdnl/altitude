#!/usr/bin/env python3
import gzip, io, json, pathlib, sys, tarfile, unittest
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]/"scripts"))
import fetch_adsblol_trace as A
class Fake(io.BytesIO):
 def __init__(self,b,status,headers):super().__init__(b);self.status=status;self.headers=headers
class Tests(unittest.TestCase):
 def test_scan_range_split(self):
  raw=gzip.compress(json.dumps({"icao":"abcdef","timestamp":1679875200,"trace":[[5,43,11,0,0]]}).encode())
  t=io.BytesIO()
  with tarfile.open(fileobj=t,mode="w") as tar:
   for name,b in [("./traces/ab/trace_full_aaaaaa.json",b"irrelevant"),("./traces/ef/trace_full_abcdef.json",raw)]:
    m=tarfile.TarInfo(name);m.size=len(b);tar.addfile(m,io.BytesIO(b))
  data=t.getvalue();cut=1536+len(raw)//2;parts=[data[:cut],data[cut:]]
  assets=[{"url":str(i),"size":len(b)} for i,b in enumerate(parts)]
  def fetch(url,r=None):
   b=parts[int(url)]
   if r:
    lo,hi=map(int,r.removeprefix("bytes=").split("-"));return Fake(b[lo:hi+1],206,{"Content-Range":f"bytes {lo}-{hi}/{len(b)}"})
   return Fake(b,200,{"Content-Length":str(len(b))})
  got,off,name,transferred=A.scan(assets,"abcdef",fetch)
  self.assertEqual(got,raw);self.assertEqual(A.ranged(assets,off,len(raw),fetch),raw);self.assertEqual(A.check(raw,"abcdef","2023-03-27"),1)
  with self.assertRaises(ValueError):A.check(raw,"abcdef","2023-03-28")
  with self.assertRaises(ValueError):A.ranged(assets,off,len(raw),lambda url,r: Fake(parts[int(url)],200,{}))
if __name__=="__main__":unittest.main()

#!/usr/bin/env python3
"""Extract one readsb trace from an already downloaded daily adsb.lol tar archive."""
import argparse, gzip, pathlib, re, tarfile
p=argparse.ArgumentParser(description=__doc__)
p.add_argument('archive', type=pathlib.Path);p.add_argument('hex');p.add_argument('--out',type=pathlib.Path)
a=p.parse_args();h=a.hex.lower()
if not re.fullmatch('[a-f0-9]{6}',h):p.error('ICAO hex must have six hexadecimal characters')
out=a.out or pathlib.Path(f'trace_full_{h}.json')
with tarfile.open(a.archive,'r|*') as tar:
    for member in tar:
        if member.isfile() and pathlib.PurePosixPath(member.name).name in (f'trace_full_{h}.json',f'trace_full_{h}.json.gz'):
            with tar.extractfile(member) as f: data=f.read()
            if data[:2]==b'\x1f\x8b':data=gzip.decompress(data)
            with out.open('xb') as f:f.write(data)
            print(out);break
    else: p.error('Trace not found in archive')

#!/usr/bin/env python3
"""Build a bounded static index from an authorized export. No network calls.
BTS marketing-carrier CSV/ZIP is an optional US-only adapter. No case files.
"""
import argparse, csv, datetime as dt, hashlib, io, json, pathlib, re, zipfile
from collections import defaultdict
from zoneinfo import ZoneInfo
UTC = dt.timezone.utc
BTS = "US DOT / Bureau of Transportation Statistics — Marketing Carrier On-Time Performance"
def day(s):
    if dt.date.fromisoformat(s).isoformat() != s:
        raise ValueError("invalid ISO date")
    return s
def hhmm(value):
    s = str(value).strip().zfill(4)
    if s == "2400":
        return dt.timedelta(days=1)
    if not re.fullmatch(r"[0-2][0-9][0-5][0-9]", s) or int(s[:2]) > 23:
        raise ValueError("invalid clock")
    return dt.timedelta(hours=int(s[:2]), minutes=int(s[2:]))
def takeoff(row, zones):
    """Derive UTC only with unambiguous scheduled local time and verified wheels-off clock."""
    try:
        zone = ZoneInfo(zones[row["Origin"]])
        local = dt.datetime.fromisoformat(row["FlightDate"]) + hhmm(row["CRSDepTime"])
        possible = {local.replace(tzinfo=zone, fold=f).astimezone(UTC) for f in (0,1)}
        possible = {t for t in possible if t.astimezone(zone).replace(tzinfo=None) == local}
        if len(possible) != 1:
            return ""
        off = next(iter(possible)) + dt.timedelta(minutes=float(row["DepDelay"]) + float(row["TaxiOut"]))
        clock = off.astimezone(zone).strftime("%H%M")
        expected = str(row["WheelsOff"]).zfill(4).replace("2400","0000")
        if clock != expected:
            return ""
        return off.strftime("%Y-%m-%dT%H:%M:%SZ")
    except (ValueError, KeyError, OverflowError):
        return ""
FIELDS = ("FlightDate","IATA_Code_Marketing_Airline","Flight_Number_Marketing_Airline","Tail_Number","Origin","Dest","Cancelled","Diverted","CRSDepTime","DepDelay","TaxiOut","WheelsOff","Div1Airport","Div1TailNum")
def bts_rows(reader, date, carrier, zones, source_url, sha, retrieved):
    required=set(FIELDS[:8])
    if not required <= set(reader.fieldnames or []):
        raise ValueError("Missing official BTS fields: "+str(required-set(reader.fieldnames or [])))
    for i, row in enumerate(reader, 2):
        if row.get("FlightDate")!=date or row.get("IATA_Code_Marketing_Airline")!=carrier:
            continue
        num=row["Flight_Number_Marketing_Airline"].strip()
        if not re.fullmatch(r"\d{1,5}",num): continue
        cancelled=row["Cancelled"] in ("1","1.00","1.0")
        diverted=row["Diverted"] in ("1","1.00","1.0")
        raw={k:row.get(k,"") for k in FIELDS}
        off="" if cancelled else takeoff(row,zones)
        notes="BTS: volo nazionale USA, dati riportati dal vettore. "
        if diverted: notes+="Dirottamento riportato; prima tappa "+(raw["Div1Airport"] or "non indicata")+", non necessariamente destinazione finale. "
        if not off: notes+="Decollo UTC non determinato; orario locale WheelsOff="+raw["WheelsOff"]+"."
        yield dict(number=carrier+str(int(num)),day=date,origin=row["Origin"],destination=row["Dest"],registration="" if cancelled else row["Tail_Number"].strip(),hex="",departureUTC=off,cancelled=cancelled,notes=notes,
            source=dict(publisher=BTS,url=source_url,retrievedAt=retrieved,recordId=f"CSV riga {i}",archiveSha256=sha,originalRow=raw,originTimeZone=zones.get(row["Origin"]),departureUTCMethod="CRSDepTime + DepDelay + TaxiOut; checked against WheelsOff, IANA timezone; no UTC if mismatch"))
def index(records, out, requested=None):
    """Partition by local date and marketing airline, retaining distinct legs."""
    grouped=defaultdict(list)
    for r in records:
        date=day(r["day"]); m=re.fullmatch(r"([A-Z0-9]{2})(\d{1,5}[A-Z]?)",r["number"])
        if not m or not all(r.get("source",{}).get(k) for k in ("publisher","url","recordId","retrievedAt")) or not r["source"]["url"].startswith("https://"):
            raise ValueError("Invalid record number/provenance")
        grouped[(date,m[1])].append(r)
    if requested: grouped.setdefault(requested,[])
    schema="altitude/flight-index/v1"
    out.mkdir(parents=True,exist_ok=True)
    manifest_path=out/"manifest.json"
    manifest=json.loads(manifest_path.read_text()) if manifest_path.exists() else dict(schema=schema,days={})
    if manifest.get("schema")!=schema: raise ValueError("Invalid existing manifest")
    payloads=[]
    for (date,carrier), rows in grouped.items():
        # A supplied partition replaces its previous version; never silently merge partial data.
        payload=json.dumps(dict(schema=schema,day=date,carrier=carrier,records=rows),ensure_ascii=False,separators=(",",":"))
        if len(payload.encode("utf-8"))>1_900_000: raise ValueError(f"{date}/{carrier}: shard too large")
        payloads.append((date,carrier,payload))
    for date,carrier,payload in payloads:
        folder=out/date;folder.mkdir(exist_ok=True)
        (folder/(carrier+".json")).write_text(payload+"\n",encoding="utf-8")
        manifest["days"][date]=sorted(set(manifest["days"].get(date,[])+[carrier]))
    manifest_path.write_text(json.dumps(manifest,sort_keys=True,separators=(",",":"))+"\n")
    return sum(len(rows) for rows in grouped.values())
def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--out",type=pathlib.Path,default=pathlib.Path("data/flight-index"))
    g=p.add_mutually_exclusive_group(required=True);g.add_argument("--jsonl",type=pathlib.Path);g.add_argument("--bts-zip",type=pathlib.Path)
    p.add_argument("--day");p.add_argument("--carrier");p.add_argument("--zones",type=pathlib.Path)
    a=p.parse_args()
    if a.jsonl:
        with a.jsonl.open(encoding="utf-8") as f: n=index((json.loads(x) for x in f if x.strip()),a.out)
    else:
        date=day(a.day);carrier=a.carrier
        if not re.fullmatch(r"[A-Z0-9]{2}",carrier or ""):p.error("carrier IATA required")
        url=f"https://transtats.bts.gov/PREZIP/On_Time_Marketing_Carrier_On_Time_Performance_Beginning_January_2018_{date[:4]}_{int(date[5:7])}.zip"
        zones=json.loads(a.zones.read_text()) if a.zones else {}
        with a.bts_zip.open("rb") as file: sha=hashlib.file_digest(file,"sha256").hexdigest()
        with zipfile.ZipFile(a.bts_zip) as z:
            csvs=[i for i in z.infolist() if i.filename.lower().endswith(".csv")]
            if len(csvs)!=1 or csvs[0].file_size>1_000_000_000:raise ValueError("unexpected archive")
            with z.open(csvs[0]) as f:
                reader=csv.DictReader(io.TextIOWrapper(f,encoding="utf-8-sig"))
                n=index(bts_rows(reader,date,carrier,zones,url,sha,dt.datetime.now(UTC).isoformat()),a.out,(date,carrier))
    print(f"{n} records indexed")
if __name__=="__main__":main()

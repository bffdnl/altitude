import sys,pathlib,tempfile,csv,io,json
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]/"scripts"))
from build_flight_index import bts_rows,index,takeoff
fields="FlightDate,IATA_Code_Marketing_Airline,Flight_Number_Marketing_Airline,Tail_Number,Origin,Dest,Cancelled,Diverted,CRSDepTime,DepDelay,TaxiOut,WheelsOff,Div1Airport,Div1TailNum"
row="2023-01-15,AA,123,N123AB,JFK,LAX,0.00,1.00,2330,20,20,0010,ORD,"
reader=csv.DictReader(io.StringIO(fields+"\n"+row))
rows=list(bts_rows(reader,"2023-01-15","AA",{"JFK":"America/New_York"},"https://example.test/synthetic.zip","abc","2023-02-01T00:00:00Z"))
assert rows[0]["departureUTC"]=="2023-01-16T05:10:00Z"
assert rows[0]["destination"]=="LAX" and "ORD" in rows[0]["notes"]
assert takeoff(dict(rows[0]["source"]["originalRow"],WheelsOff="0011"),{"JFK":"America/New_York"})==""
with tempfile.TemporaryDirectory() as d:
    out=pathlib.Path(d)
    assert index(rows,out)==1
    assert json.loads((out/"manifest.json").read_text())["days"]=={"2023-01-15":["AA"]}
    assert json.loads((out/"2023-01-15/AA.json").read_text())["records"][0]["registration"]=="N123AB"
print("index builder tests passed")

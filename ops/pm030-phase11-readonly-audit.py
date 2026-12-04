# Phase 11 staging audit: GET metadata / SELECT aggregates only. Never writes config or secrets.
import os,sys,json,re,datetime,urllib.request
from pathlib import Path
CF=os.getenv("CLOUDFLARE_API_TOKEN");ACC=os.getenv("CLOUDFLARE_ACCOUNT_ID")
VT=os.getenv("VERCEL_STAGING_TOKEN");TT=os.getenv("TURSO_STAGING_AUTH_TOKEN")
PROJECT="prj_zmCIx1f1ETAUPvtOL85tamzOsvTp";TEAM="team_g40r9bEhsqcHxL9YzC0pyesl"
HOST="jogjawisata-interop-staging-prophetic-leo-tp5sp7.aws-ap-southeast-1.turso.io"
TABLES=("canonical_booking_event_outbox","booking_event_outbox","booking_event_inbox")
PLAIN=("BOOKING_EVENT_SCOPE","BOOKING_EVENT_CANONICAL_ENABLED","BOOKING_EVENT_ITINERARY_READER_START_AT","BOOKING_EVENT_ITINERARY_READER_EXPIRES_AT","WISATA_STAGING_ONLY","BOOKING_EVENT_SYNC_ENABLED","CATALOG_EVENT_SYNC_ENABLED")
NOW=datetime.datetime.now(datetime.timezone.utc).timestamp()
OUT={"kind":"PM030_PHASE11_READ_ONLY_AUDIT","utc":datetime.datetime.now(datetime.timezone.utc).isoformat(),"providers":[],"result":"BLOCKED"}
def read(url,key,body=None):
    if not key:raise ValueError("Missing protected audit secret")
    method="POST" if body is not None else "GET"
    if body is not None:
        sql=body.get("sql") if url.endswith("/query") else body["requests"][0]["stmt"]["sql"]
        assert sql in ["SELECT COUNT(*) AS n, COALESCE(MAX(sequence),0) AS upper FROM "+t for t in TABLES]
        assert (url.startswith("https://api.cloudflare.com/") and url.endswith("/query") and body.get("params")==[]) or (url=="https://"+HOST+"/v2/pipeline" and body["requests"][1]["type"]=="close")
    request=urllib.request.Request(url,method=method,data=json.dumps(body).encode() if body is not None else None,headers={"Authorization":"Bearer "+key,"Accept":"application/json",**({"Content-Type":"application/json"} if body is not None else {})})
    with urllib.request.urlopen(request,timeout=25) as res:return json.load(res)
def cf(path,body=None):
    j=read("https://api.cloudflare.com/client/v4/accounts/"+ACC+path,CF,body)
    if j.get("success") is not True:raise ValueError("Cloudflare unavailable")
    return j["result"]
def reader(v,secrets):
    s=v.get("BOOKING_EVENT_ITINERARY_READER_START_AT");e=v.get("BOOKING_EVENT_ITINERARY_READER_EXPIRES_AT")
    shape=all(isinstance(x,str) and re.fullmatch(r"\d{10}",x) for x in (s,e))
    return {"canonical":v.get("BOOKING_EVENT_CANONICAL_ENABLED"),"scope":v.get("BOOKING_EVENT_SCOPE"),
      "windowPresent":s is not None and e is not None,"windowFormatValid":bool(shape),
      "windowValidNow":bool(shape and int(s)<=NOW<int(e) and 0<int(e)-int(s)<=86400),
      "startEpoch":int(s) if shape else None,"endEpoch":int(e) if shape else None,
      "dedicatedSecretBindingPresent":"BOOKING_EVENT_ITINERARY_READER_TOKEN" in secrets,
      "peerMapBindingPresent":"BOOKING_EVENT_FEED_KEYS" in secrets,
      "tokenEquality":"NOT_CHECKED_PRIVATE_VAULT_REQUIRED",
      "syncOff":v.get("BOOKING_EVENT_SYNC_ENABLED")!="true" and v.get("CATALOG_EVENT_SYNC_ENABLED")!="true"}
def sql(table):assert table in TABLES;return "SELECT COUNT(*) AS n, COALESCE(MAX(sequence),0) AS upper FROM "+table
def worker(script,provider):
    o={"provider":provider,"script":script,"status":"BLOCKED"}
    d=cf("/workers/scripts/"+script+"/deployments")
    deployments=d if isinstance(d,list) else d.get("deployments",[])
    latest=sorted(deployments,key=lambda v:v.get("created_on",""),reverse=True)[0]
    o["versionsTraffic"]=[{"version":v.get("version_id"),"percent":v.get("percentage")} for v in latest.get("versions",[])]
    active=[v for v in o["versionsTraffic"] if v["percent"] and v["percent"]>0]
    o["single100Percent"]=len(active)==1 and active[0]["percent"]==100
    if not o["single100Percent"]:return o
    o["servingVersion"]=active[0]["version"]
    m=cf("/workers/scripts/"+script+"/versions/"+o["servingVersion"])
    b=m.get("resources",{}).get("bindings",[])
    assert isinstance(b,list)
    v={x["name"]:str(x.get("text","")) for x in b if x.get("type")=="plain_text" and x.get("name") in PLAIN}
    secrets=[x["name"] for x in b if x.get("type")=="secret_text"]
    o["reader"]=reader(v,secrets)
    db=[x["id"] for x in b if x.get("type")=="d1" and x.get("name")=="DB"]
    o["D1BindingCount"]=len(db)
    o["journals"]={}
    if len(db)==1 and re.fullmatch(r"[a-f0-9-]{36}",db[0]):
        for t in TABLES:
            try:
                q=cf("/d1/database/"+db[0]+"/query",{"sql":sql(t),"params":[]})
                row=q[0]["results"][0];assert isinstance(row["n"],int) and isinstance(row["upper"],int)
                o["journals"][t]={"count":row["n"],"maxSequence":row["upper"]}
            except Exception:o["journals"][t]={"status":"BLOCKED_QUERY"}
    else:o["journals"]={"status":"BLOCKED_D1_BINDING"}
    try:
        sch=cf("/workers/scripts/"+script+"/schedules")
        o["scheduleCount"]=len(sch if isinstance(sch,list) else sch.get("schedules",[]))
    except Exception:o["scheduleCount"]="UNVERIFIED"
    o["status"]="METADATA_OBSERVED_AUTH_AND_BASELINE_NOT_VERIFIED"
    return o
def wisata():
    o={"provider":"WIS","status":"BLOCKED"}
    endpoint="https://api.vercel.com"
    q="?teamId="+TEAM
    p=read(endpoint+"/v9/projects/"+PROJECT+q,VT)
    assert p["id"]==PROJECT
    deploy=p.get("latestDeployment",{})
    o["deploymentId"]=deploy.get("id")
    if deploy.get("id"):
        d=read(endpoint+"/v13/deployments/"+deploy["id"]+q,VT)
        o["ready"]=d.get("readyState")=="READY"
        o["stagingAlias"]="jogjawisata-interop-staging.vercel.app" in d.get("alias",[])
        o["sourceCommit"]=d.get("meta",{}).get("githubCommitSha")
    e=read(endpoint+"/v10/projects/"+PROJECT+"/env?decrypt=false&teamId="+TEAM,VT).get("envs",[])
    rows=[x for x in e if "production" in x.get("target",[])]
    v={x["key"]:str(x.get("value","")) for x in rows if x.get("type")=="plain" and x.get("key") in PLAIN}
    o["reader"]=reader(v,[x["key"] for x in rows if x.get("type")!="plain"])
    o["stagingOnly"]=v.get("WISATA_STAGING_ONLY")=="true"
    o["environmentEvidence"]="PROJECT_LEVEL_ONLY_DEPLOYMENT_SNAPSHOT_UNVERIFIED"
    o["journals"]={}
    if TT:
        for t in TABLES:
            body={"requests":[{"type":"execute","stmt":{"sql":sql(t),"args":[],"want_rows":True}},{"type":"close"}]}
            try:
                q=read("https://"+HOST+"/v2/pipeline",TT,body)["results"][0]["response"]["result"]
                assert q["affected_row_count"]==0
                n,upper=map(lambda z:int(z["value"]),q["rows"][0])
                o["journals"][t]={"count":n,"maxSequence":upper}
            except Exception:o["journals"][t]={"status":"BLOCKED_QUERY"}
    else:o["journals"]={"status":"BLOCKED_TURSO_CREDENTIAL_MISSING"}
    return o
if "--self-test" in sys.argv:
    assert reader({"BOOKING_EVENT_CANONICAL_ENABLED":"false","BOOKING_EVENT_ITINERARY_READER_START_AT":"1796230800","BOOKING_EVENT_ITINERARY_READER_EXPIRES_AT":"1796238000"},[])["windowValidNow"] is False
    assert "PRIVATE" in reader({},[])["tokenEquality"]
    print("PASS: read-only source audit self-test")
else:
    assert CF and ACC and VT,"Protected read-only audit credentials required"
    for label,fn in (("STY",lambda:worker("jogjastay-interop-02","STY")),("TRN",lambda:worker("jogjatrans-interop-02","TRN")),("WIS",wisata)):
        try:OUT["providers"].append(fn())
        except Exception as e:OUT["providers"].append({"provider":label,"status":"BLOCKED_AUDIT_ERROR","errorType":type(e).__name__})
    OUT["result"]="BLOCKED_DO_NOT_RUN_WINDOW_A"
    OUT["note"]="SELECT aggregate snapshots do NOT establish unchanged journal, nor is token matching tested."
    Path("pm030-phase11-readonly-audit.json").write_text(json.dumps(OUT,indent=2)+"\n")
    print("Phase 11 readiness:",[(x["provider"],x["status"]) for x in OUT["providers"]])
    if any(x["status"]=="BLOCKED_AUDIT_ERROR" for x in OUT["providers"]):sys.exit(1)

# PM030 Phase 11 row-level canonical integrity inspection
# Only GET for metadata; only two hardcoded SELECT read queries via D1/Turso HTTP POST.
# PII-bearing event rows and all secrets remain in process memory, never printed or uploaded.
import os,sys,json,re,hashlib,urllib.request,urllib.error,datetime
from pathlib import Path
PROJECT="prj_zmCIx1f1ETAUPvtOL85tamzOsvTp"
TEAM="team_g40r9bEhsqcHxL9YzC0pyesl"
HOST="jogjawisata-interop-staging-prophetic-leo-tp5sp7.aws-ap-southeast-1.turso.io"
ALIAS="jogjawisata-interop-staging.vercel.app"
BASE=1000000000000
COLUMNS=("sequence","event_type","resource_id","visit_date","end_date","quantity","status","previous_status","previous_date","payment_state","occurred_at")
CANONICAL="SELECT "+",".join(COLUMNS)+" FROM canonical_booking_event_outbox ORDER BY sequence LIMIT 501"
AGG="SELECT COUNT(*) AS n, COALESCE(MAX(sequence),0) AS upper FROM canonical_booking_event_outbox"
# Exact safe postdeploy SELECTs limited to known staging fixture and two inbound peer cursors.
WIS_CURSORS="SELECT provider, COALESCE(MAX(sequence),0) AS upper FROM booking_event_inbox WHERE scope='staging' AND provider IN ('hotel','transport') AND sequence>1000000000000 GROUP BY provider ORDER BY provider"
WIS_FIXTURE=("SELECT d.id AS fixtureId, d.daily_quota AS capacity, "
 "(d.name LIKE '000 PM030 batch % mixed' AND d.description='Isolated PM030 batch fixture') AS markedIsolated, "
 "(SELECT COUNT(*) FROM bookings b WHERE b.destination_id=d.id AND b.visit_date BETWEEN '2027-02-21' AND '2027-03-02' "
 "AND UPPER(COALESCE(b.status,'')) NOT IN ('CANCELLED','REFUNDED','EXPIRED')) AS overlapping "
 "FROM destinations d WHERE d.id=66")
ALLOWED={CANONICAL,AGG,WIS_CURSORS,WIS_FIXTURE}
PREDEPLOY_WIS_SHA256="a682d7944f5285869d02185044966e5cd50ad4284b78660685a77f24530c61ab"
EXPECTED_WIS_CURSORS={"hotel":1000000000025,"transport":1000000000015}
EXPECTED={"STY":128,"TRN":56,"WIS":78}
VALID_STATES={"awaiting_payment","reserved","released","expired","cancelled"}
VALID_PAY={"unpaid","paid","failed","refunded","partially_refunded","not_applicable"}
WIS_STAGE="not_started"
REPORT={"scope":"PHASE11_CANONICAL_ROW_INTEGRITY_READ_ONLY","utc":datetime.datetime.now(datetime.timezone.utc).isoformat(),"providers":[],"authorization":"NO_LIVE_GET_OR_MUTATIONS","result":"PENDING"}
def request_json(url,token,body=None):
    if not token: raise ValueError("missing protected read-only credential")
    if body is not None:
        query=body.get("sql") if url.endswith("/query") else body["requests"][0]["stmt"]["sql"]
        assert query in ALLOWED
        assert (url.startswith("https://api.cloudflare.com/client/v4/accounts/") and url.endswith("/query") and body.get("params")==[]) or (url=="https://"+HOST+"/v2/pipeline" and len(body.get("requests",[]))==2 and body["requests"][1]["type"]=="close")
    req=urllib.request.Request(url,method="POST" if body is not None else "GET",data=json.dumps(body).encode() if body is not None else None,
        headers={"Authorization":"Bearer "+token,"Accept":"application/json",**({"Content-Type":"application/json"} if body is not None else {})})
    with urllib.request.urlopen(req,timeout=30) as res:return json.load(res)
def cf(path,body=None):
    account=os.getenv("CLOUDFLARE_ACCOUNT_ID")
    assert account and re.fullmatch(r"[a-f0-9]{32}",account)
    out=request_json("https://api.cloudflare.com/client/v4/accounts/"+account+path,os.getenv("CLOUDFLARE_API_TOKEN"),body)
    if out.get("success")!=True:raise ValueError("cloudflare API rejected request")
    return out["result"]
def select_cf(db,query):
    assert re.fullmatch(r"[a-f0-9-]{36}",db)
    result=cf("/d1/database/"+db+"/query",{"sql":query,"params":[]})
    assert len(result)==1 and result[0].get("success")!=False
    return result[0]["results"]
def select_turso(query):
    body={"requests":[{"type":"execute","stmt":{"sql":query,"args":[],"want_rows":True}},{"type":"close"}]}
    obj=request_json("https://"+HOST+"/v2/pipeline",os.getenv("TURSO_STAGING_AUTH_TOKEN"),body)
    assert len(obj["results"])==2 and all(x["type"]=="ok" for x in obj["results"])
    result=obj["results"][0]["response"]["result"]
    assert result["affected_row_count"]==0
    names=[x["name"] for x in result["cols"]]
    data=[]
    for row in result["rows"]:
        assert len(row)==len(names)
        data.append(dict(zip(names,[None if x["type"]=="null" else int(x["value"]) if x["type"]=="integer" else x["value"] for x in row])))
    return data
def inspect_rows(label,rows,agg):
    n=agg[0]["n"];upper=agg[0]["upper"]
    assert isinstance(n,int) and isinstance(upper,int) and len(rows)==n and n<=500 and n>=EXPECTED[label] and upper>=n
    issues=[];canonical=[]
    for i,row in enumerate(rows,1):
        try:
            assert set(row)==set(COLUMNS)
            assert type(row["sequence"]) is int and row["sequence"]==i
            assert row["event_type"] in ("booking.created","booking.changed")
            assert isinstance(row["resource_id"],str) and re.fullmatch(r"[A-Za-z0-9_.:-]{1,128}",row["resource_id"])
            assert type(row["quantity"]) is int and 1<=row["quantity"]<=1000000
            assert row["status"] in VALID_STATES
            assert row["previous_status"] is None or row["previous_status"] in VALID_STATES
            assert row["payment_state"] is None or row["payment_state"] in VALID_PAY
            for datekey in ("visit_date","end_date","previous_date"):
                if row[datekey] is not None:
                    assert datetime.date.fromisoformat(row[datekey]).isoformat()==row[datekey]
            ts=row["occurred_at"]
            assert isinstance(ts,str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z",ts)
            assert datetime.datetime.fromisoformat(ts.replace("Z","+00:00"))
        except Exception:issues.append("ROW_VALIDATION_ERROR") # never include PII or row content
        canonical.append([row.get(k) for k in COLUMNS])
    # Cohesive digest for later row-preservation checks. No row contents, resource IDs or token hashes.
    digest=hashlib.sha256(json.dumps(canonical,ensure_ascii=False,separators=(",",":"),default=str).encode()).hexdigest()
    return {"rowCount":n,"maximumSequence":upper,"noSequenceGaps":n==upper==len(rows) and not issues,
      "allFieldsWellFormed":not issues,"validationFailures":len(issues),
      "wholeJournalSha256":digest,"baselineCountPreserved":n>=EXPECTED[label]}
def worker(label,name):
    out={"provider":label,"worker":name}
    d=cf("/workers/scripts/"+name+"/deployments")
    deployments=d if isinstance(d,list) else d.get("deployments",[])
    assert deployments
    deploy=max(deployments,key=lambda x:x.get("created_on",""))
    live=[v for v in deploy["versions"] if v.get("percentage",0)>0]
    assert len(live)==1 and live[0]["percentage"]==100
    out["liveVersion"]=live[0]["version_id"];out["trafficPercent"]=100
    bindings=cf("/workers/scripts/"+name+"/versions/"+out["liveVersion"])["resources"]["bindings"]
    out["canonicalEnabled"]=next((x.get("text") for x in bindings if x["name"]=="BOOKING_EVENT_CANONICAL_ENABLED" and x["type"]=="plain_text"),None)
    out["readerWindowBindings"]=all(any(x.get("type")=="plain_text" and x["name"]==k for x in bindings) for k in ("BOOKING_EVENT_ITINERARY_READER_START_AT","BOOKING_EVENT_ITINERARY_READER_EXPIRES_AT"))
    names={x["name"] for x in bindings if x["type"]=="secret_text"}
    out["readerSecretPresent"]="BOOKING_EVENT_ITINERARY_READER_TOKEN" in names
    out["peerMapSecretPresent"]="BOOKING_EVENT_FEED_KEYS" in names
    dbs=[x["id"] for x in bindings if x["type"]=="d1" and x.get("name")=="DB"]
    assert len(dbs)==1
    out["journal"]=inspect_rows(label,select_cf(dbs[0],CANONICAL),select_cf(dbs[0],AGG))
    out["result"]="ROW_INTEGRITY_PASS_AUTH_STILL_BLOCKED" if out["journal"]["noSequenceGaps"] else "ROW_INTEGRITY_BLOCKED"
    return out
def safe_public_status(path,header=None):
    assert path in ("/api/v1/health","/api/v1/interop/booking-events?after=0&limit=2")
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self,*args,**kwargs):return None
    headers={"Accept":"application/json"}
    if header=="bogus":headers["Authorization"]="Bearer "+("0"*64)
    req=urllib.request.Request("https://"+ALIAS+path,headers=headers,method="GET")
    try:
        with urllib.request.build_opener(NoRedirect()).open(req,timeout=20) as res:
            assert res.geturl()=="https://"+ALIAS+path
            return res.status
    except urllib.error.HTTPError as err:
        return err.code

def wisata():
    global WIS_STAGE
    out={"provider":"WIS"}
    turso_only=os.getenv("PM030_AUDIT_PROVIDER","ALL").strip().upper()=="WIS"
    if turso_only:
        # CI Vercel admin token has HTTP 403. Serving alias and frozen env are
        # independently checked via the official Vercel connector, not asserted here.
        out["vercelMetadata"]="SEPARATE_OFFICIAL_CONNECTOR_EVIDENCE_REQUIRED"
        out["frozenLiveEnvVerified"]=False
    else:
        token=os.getenv("VERCEL_STAGING_TOKEN")
        root="https://api.vercel.com"
        WIS_STAGE="vercel_alias"
        alias=request_json(root+"/v4/aliases/"+ALIAS+"?teamId="+TEAM,token)
        actual=alias.get("deploymentId") or alias.get("deployment",{}).get("id")
        assert isinstance(actual,str) and actual.startswith("dpl_")
        out["liveAliasDeployment"]=actual
        WIS_STAGE="vercel_deployment"
        d=request_json(root+"/v13/deployments/"+actual+"?teamId="+TEAM,token)
        out["aliasTargetReady"]=d.get("readyState")=="READY"
        out["sourceCommit"]=d.get("meta",{}).get("githubCommitSha")
        WIS_STAGE="vercel_env_metadata"
        metadata=request_json(root+"/v10/projects/"+PROJECT+"/env?decrypt=false&teamId="+TEAM,token)["envs"]
        livevars=[x for x in metadata if "production" in x.get("target",[])]
        nonsecret={x["key"]:x.get("value") for x in livevars if x["type"]=="plain" and x["key"] in ("BOOKING_EVENT_CANONICAL_ENABLED","WISATA_STAGING_ONLY")}
        out["projectLevelCanonicalFlag"]=nonsecret.get("BOOKING_EVENT_CANONICAL_ENABLED")
        out["stagingOnly"]=nonsecret.get("WISATA_STAGING_ONLY")=="true"
        out["frozenLiveEnvVerified"]=False
    WIS_STAGE="turso_canonical_rows"
    rows=select_turso(CANONICAL)
    WIS_STAGE="turso_canonical_aggregate"
    agg=select_turso(AGG)
    out["journal"]=inspect_rows("WIS",rows,agg)
    if turso_only:
        out["journal"]["predeployDigestEqual"]=out["journal"]["wholeJournalSha256"]==PREDEPLOY_WIS_SHA256
        out["journal"]["exactCountPreserved"]=out["journal"]["rowCount"]==78 and out["journal"]["maximumSequence"]==78
        WIS_STAGE="turso_inbox_cursors"
        cursors=select_turso(WIS_CURSORS)
        out["inboxCursors"]={row["provider"]:row["upper"] for row in cursors}
        out["cursorsPreserved"]=out["inboxCursors"]==EXPECTED_WIS_CURSORS
        WIS_STAGE="turso_fixture_stock"
        fixture=select_turso(WIS_FIXTURE)
        out["fixture"]={"fixtureCount":len(fixture),"capacity":fixture[0]["capacity"] if fixture else None,
             "overlapping":fixture[0]["overlapping"] if fixture else None,
             "isolated":fixture[0]["markedIsolated"]==1 if fixture else False}
        out["fixturePreserved"]=len(fixture)==1 and fixture[0]["fixtureId"]==66 and fixture[0]["capacity"]==1 and fixture[0]["markedIsolated"]==1 and fixture[0]["overlapping"]==0
        WIS_STAGE="public_boundary_get_only"
        out["publicBoundary"]={"health":safe_public_status("/api/v1/health"),
            "anonymous":safe_public_status("/api/v1/interop/booking-events?after=0&limit=2"),
            "bogusToken":safe_public_status("/api/v1/interop/booking-events?after=0&limit=2","bogus")}
        out["publicBoundaryPassed"]=out["publicBoundary"]=={"health":200,"anonymous":401,"bogusToken":401}
    passed=out["journal"]["noSequenceGaps"]
    if turso_only:passed=passed and out["journal"]["predeployDigestEqual"] and out["journal"]["exactCountPreserved"] and out["cursorsPreserved"] and out["fixturePreserved"] and out["publicBoundaryPassed"]
    out["result"]="ROW_INTEGRITY_PASS_FROZEN_ENV_UNVERIFIED" if passed else "ROW_INTEGRITY_BLOCKED_POSTDEPLOY_GATES"
    return out
def self_test():
    r=[dict(zip(COLUMNS,[1,"booking.created","QA-1","2026-12-05",None,1,"reserved",None,None,"paid","2026-12-04T19:00:00.000Z"]))]
    saved=EXPECTED["STY"];EXPECTED["STY"]=1
    x=inspect_rows("STY",r,[{"n":1,"upper":1}])
    assert x["noSequenceGaps"] and x["allFieldsWellFormed"]
    r[0]["quantity"]=0
    assert not inspect_rows("STY",r,[{"n":1,"upper":1}])["allFieldsWellFormed"]
    EXPECTED["STY"]=saved
    assert re.fullmatch(r"[0-9a-f]{64}",PREDEPLOY_WIS_SHA256)
    assert set(EXPECTED_WIS_CURSORS)=={"hotel","transport"}
    assert all(v>BASE for v in EXPECTED_WIS_CURSORS.values())
    assert all(query.startswith("SELECT ") and ";" not in query for query in ALLOWED)
    print("PASS local fixture-only row, cursor, digest, SQL whitelist selftest")
if __name__=="__main__":
    if "--self-test" in sys.argv:self_test();sys.exit(0)
    target=os.getenv("PM030_AUDIT_PROVIDER","ALL").upper().strip()
    assert target in ("ALL","WIS"),"Only ALL or WIS read-only audit modes are supported"
    checks=(("STY",lambda:worker("STY","jogjastay-interop-02")),("TRN",lambda:worker("TRN","jogjatrans-interop-02")),("WIS",wisata))
    if target=="WIS":checks=(("WIS",wisata),)
    REPORT["selectedProviders"]=[name for name,_ in checks]
    for name,fn in checks:
        try:REPORT["providers"].append(fn())
        except Exception as exc:
            blocked={"provider":name,"result":"BLOCKED_READ_ONLY_AUDIT","errorType":type(exc).__name__}
            if name=="WIS":
                blocked["failureStage"]=WIS_STAGE
                if isinstance(exc,urllib.error.HTTPError):blocked["httpStatus"]=exc.code
            REPORT["providers"].append(blocked)
    REPORT["result"]="ROW_INTEGRITY_SNAPSHOT_COMPLETE_WINDOW_A_STILL_NO_GO" if all("ROW_INTEGRITY_PASS" in p.get("result","") for p in REPORT["providers"]) else "BLOCKED_ROW_INTEGRITY"
    REPORT["limitations"]=["Vercel metadata/frozen serving-env independently verified via official Vercel connector, not in this protected SQL runner",
      "WIS predeploy SHA-256 comes from GitHub Action #47493735021 attempt 2; compared directly on postdeploy WIS-only path",
      "no secret value or MATCH attestation","NO live authenticated GET","only hardcoded SELECTs and public anonymous/invalid GETs; no business mutations"]
    Path("pm030-phase11-row-audit.json").write_text(json.dumps(REPORT,indent=2)+"\n")
    print("Row-level audit:",[(p["provider"],p["result"]) for p in REPORT["providers"]])
    if REPORT["result"]!="ROW_INTEGRITY_SNAPSHOT_COMPLETE_WINDOW_A_STILL_NO_GO":sys.exit(1)

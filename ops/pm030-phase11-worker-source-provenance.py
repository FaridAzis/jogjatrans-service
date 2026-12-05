# PM030 Phase 11 — Worker exact-serving code provenance, read-only
# No Worker mutation, token reveal, API auth probes, or database writes.
import os, json, urllib.request, re, hashlib, base64, datetime
from pathlib import Path
WORKER="jogjatrans-interop-02"
EXPECTED="4edfc2f3-959c-41ae-9c0d-074bd0878653"
NEEDED=("BOOKING_EVENT_CANONICAL_ENABLED","BOOKING_EVENT_ITINERARY_READER_START_AT","BOOKING_EVENT_ITINERARY_READER_EXPIRES_AT")
out={"audit":"PM030_TRANS_WORKER_SOURCE_PROVENANCE","timestampUTC":datetime.datetime.now(datetime.timezone.utc).isoformat(),"expectedWorker":WORKER,"expectedServingVersion":EXPECTED,"status":"BLOCKED_UNVERIFIED"}
def get(path):
    account=os.environ["CLOUDFLARE_ACCOUNT_ID"]
    tok=os.environ["CLOUDFLARE_API_TOKEN"]
    assert re.fullmatch(r"[a-f0-9]{32}",account)
    assert path.startswith("/workers/")
    url=f"https://api.cloudflare.com/client/v4/accounts/{account}"+path
    req=urllib.request.Request(url,headers={"Authorization":"Bearer "+tok,"Accept":"application/json"},method="GET")
    with urllib.request.urlopen(req,timeout=30) as res:return json.load(res)
def checked(result):
    if not result.get("success",False):raise RuntimeError("Cloudflare response not success")
    return result["result"]
def parse_modules(v):
    result=v.get("modules") or v.get("resources",{}).get("modules") or []
    if isinstance(result,dict):result=list(result.values())
    if not isinstance(result,list):return []
    modules=[]
    for m in result:
        if not isinstance(m,dict):continue
        name=str(m.get("name",""))
        typ=str(m.get("content_type") or m.get("contentType") or m.get("type") or "")
        body=m.get("content")
        if body is None:body=m.get("data")
        if not isinstance(body,str):continue
        try:
            raw=base64.b64decode(body,validate=True)
            # Plain text can happen to be syntactically base64; prefer a wasm magic marker where available
            if "javascript" in typ or "text" in typ:
                if not (raw.startswith(b"\\0asm") or b"BOOKING_EVENT" in raw): raw=body.encode()
        except Exception:raw=body.encode()
        modules.append({"name":name,"type":typ,"contentSha256":hashlib.sha256(raw).hexdigest(),"bytes":len(raw),"marks":{key:key.encode() in raw for key in NEEDED}})
    return modules
try:
    d=checked(get("/workers/scripts/"+WORKER+"/deployments"))
    versions=d if isinstance(d,list) else d.get("deployments",[])
    active=max(versions,key=lambda x:x.get("created_on",""))
    v=[x for x in active.get("versions",[]) if x.get("percentage",0)>0]
    assert len(v)==1 and v[0].get("percentage")==100
    out["servingVersion"]=v[0]["version_id"]
    assert out["servingVersion"]==EXPECTED, "Serving version changed — rebaseline required"
    details=checked(get("/workers/scripts/"+WORKER+"/versions/"+EXPECTED))
    script=details.get("resources",{}).get("script",{})
    out["scriptEtag"]=script.get("etag")
    out["lastDeployedFrom"]=script.get("last_deployed_from")
    out["versionCreatedAt"]=details.get("metadata",{}).get("created_on")
    module_response=checked(get("/workers/workers/"+WORKER+"/versions/"+EXPECTED+"?include=modules"))
    modules=parse_modules(module_response)
    out["moduleInventory"]=[{"name":m["name"],"type":m["type"],"contentSha256":m["contentSha256"],"bytes":m["bytes"],"markers":m["marks"]} for m in modules]
    out["moduleCount"]=len(modules)
    found={k:any(m["marks"][k] for m in modules) for k in NEEDED}
    out["readerVariableMarkers"]=found
    if modules and all(found.values()):
        out["status"]="SERVING_BINARY_READER_VAR_MARKERS_PRESENT"
        out["limitation"]="Marker presence confirms compiled references to reader config keys; complete routing/auth semantics still require scoped tests"
    elif modules:
        out["status"]="BLOCKED_BINARY_MARKERS_MISSING"
    else:
        out["status"]="BLOCKED_WORKER_MODULES_NOT_AVAILABLE"
except Exception as e:
    out["status"]="BLOCKED_WORKER_PROVENANCE"
    out["errorType"]=type(e).__name__
    # Do not serialize exception text; could contain protected URL details
out["noConfigMutation"]=True
Path("pm030-phase11-worker-source-provenance.json").write_text(json.dumps(out,indent=2)+"\n")
print(out["status"],"serving",out.get("servingVersion"),"module_count",out.get("moduleCount"))
if out["status"]!="SERVING_BINARY_READER_VAR_MARKERS_PRESENT":raise SystemExit(1)

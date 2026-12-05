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
def content_v2():
    # Cloudflare's documented download endpoint returns script bytes/multipart,
    # not the JSON module list exposed by script VERSION metadata.
    account=os.environ["CLOUDFLARE_ACCOUNT_ID"]
    tok=os.environ["CLOUDFLARE_API_TOKEN"]
    url=f"https://api.cloudflare.com/client/v4/accounts/{account}/workers/scripts/{WORKER}/content/v2"
    req=urllib.request.Request(url,headers={"Authorization":"Bearer "+tok,"Accept":"application/octet-stream"},method="GET")
    with urllib.request.urlopen(req,timeout=30) as res:
        content_type=res.headers.get("Content-Type","")
        blob=res.read(32*1024*1024+1)
    assert 0<len(blob)<=32*1024*1024, "Missing or oversized source response"
    return content_type,blob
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
    # Read the actual deployed code bytes; inspect only *presence* of expected
    # compiled configuration references. Do not emit or upload code bytes.
    content_type,blob=content_v2()
    out["contentTypeClass"]="multipart" if "multipart" in content_type else "binary"
    out["compiledCodeByteCount"]=len(blob)
    out["compiledContentSha256"]=hashlib.sha256(blob).hexdigest()
    found={key:key.encode("ascii") in blob for key in NEEDED}
    out["readerVariableMarkers"]=found
    # Protect against a version switch during the read-only inspection.
    after=checked(get("/workers/scripts/"+WORKER+"/deployments"))
    deployments=after if isinstance(after,list) else after.get("deployments",[])
    current=max(deployments,key=lambda x:x.get("created_on",""))
    serving=[v for v in current["versions"] if v.get("percentage",0)>0]
    assert len(serving)==1 and serving[0].get("percentage")==100 and serving[0]["version_id"]==EXPECTED, "Serving version changed during audit"
    if all(found.values()):
        out["status"]="SERVING_BINARY_READER_VAR_MARKERS_PRESENT"
        out["limitation"]="Only deployed byte-level config markers proven; complete auth routing and secret equivalence still unverified."
    else:
        out["status"]="BLOCKED_COMPILED_MARKERS_ABSENT_OR_ENCODED"
        out["limitation"]="Missing byte markers are inconclusive if packed/compressed WASM or string transformation is used."

except Exception as e:
    out["status"]="BLOCKED_WORKER_PROVENANCE"
    out["errorType"]=type(e).__name__
    # Do not serialize exception text; could contain protected URL details
out["noConfigMutation"]=True
Path("pm030-phase11-worker-source-provenance.json").write_text(json.dumps(out,indent=2)+"\n")
print(out["status"],"serving",out.get("servingVersion"),"code_bytes",out.get("compiledCodeByteCount"))
if out["status"]!="SERVING_BINARY_READER_VAR_MARKERS_PRESENT":raise SystemExit(1)

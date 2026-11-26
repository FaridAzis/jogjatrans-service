#!/usr/bin/env python3
"""Project the team's exact Contract 0.2 YAML into the existing transport API.
Install PyYAML==6.0.2 and run this script from any working directory.
The master is not rewritten. Non-interop routes and their schemas are retained.
"""
import argparse
import json
from pathlib import Path
import yaml

root = Path(__file__).resolve().parents[1]
target = root / "web/openapi.json"
master = yaml.safe_load((root / "interop-contract.yaml").read_text(encoding="utf-8"))
parser = argparse.ArgumentParser()
parser.add_argument("--check", action="store_true")
args = parser.parse_args()
previous = json.loads(target.read_text(encoding="utf-8"))
result = json.loads(json.dumps(previous))
for path in list(result["paths"]):
    if path.startswith("/api/v1/interop/"):
        del result["paths"][path]
for path, ops in master["paths"].items():
    for operation in ops.values():
        operation["security"] = master["security"]
    result["paths"]["/api/v1" + path] = ops
schemas = result["components"]["schemas"]
for name in list(schemas):
    if name.startswith("Interop"):
        del schemas[name]
schemas.update(master["components"]["schemas"])
security = result["components"]["securitySchemes"]
security.pop("interopPartner", None)
security.update(master["components"]["securitySchemes"])
result["tags"] = [tag for tag in result.get("tags", []) if tag["name"] != "interop"] + master["tags"]
if args.check:
    if result != previous:
        raise SystemExit("OpenAPI does not match authoritative Contract 0.2")
    print("OpenAPI: all six operations and official schemas match the master YAML")
else:
    target.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

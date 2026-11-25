"""Print one line per sign-in log entry; IPs cut to two octets."""
import json
import sys

entries = json.load(open(sys.argv[1]))
print(f"{len(entries)} entries")
for e in entries:
    ts = e.get("timestamp", "")[:19]
    req = e.get("httpRequest")
    if req:
        url = req.get("requestUrl", "")
        path = "/" + url.split("/", 3)[-1] if "://" in url else url
        ip = ".".join(req.get("remoteIp", "?").split(".")[:2]) + ".x.x"
        print(ts, req.get("requestMethod"), path.split("?")[0], req.get("status"),
              ip, (req.get("userAgent") or "")[:90], e.get("resource", {}).get("labels", {}).get("revision_name", ""))
    else:
        p = e.get("jsonPayload") or {}
        print(ts, "APP", p.get("event") or (e.get("textPayload") or "")[:120], p.get("phone", "")[-4:])

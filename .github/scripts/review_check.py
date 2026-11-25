"""Sign in to production as the App Review demo accounts and read a few screens.

Prints statuses and display text only, never tokens, passwords or codes.
"""
import json
import re
import urllib.error
import urllib.parse
import urllib.request

API = "https://olink-dispatch-api-77787515848.us-east1.run.app"
cron = open("api/src/routes/cron_api.py").read()
drv = open("api/src/routes/driver_api.py").read()
EMAIL = re.search(r'REVIEW_OPERATOR_EMAIL = "([^"]+)"', cron).group(1)
PASSWORD = re.search(r'REVIEW_OPERATOR_PASSWORD = "([^"]+)"', cron).group(1)
PHONE = re.search(r'REVIEW_PHONE = "([^"]+)"', drv).group(1)
CODE = re.search(r'REVIEW_CODE = "([^"]+)"', drv).group(1)


def call(method, path, token=None, data=None, form=False):
    headers = {"Accept": "application/json"}
    body = None
    if data is not None:
        if form:
            body = urllib.parse.urlencode(data).encode()
            headers["Content-Type"] = "application/x-www-form-urlencoded"
        else:
            body = json.dumps(data).encode()
            headers["Content-Type"] = "application/json"
    if token:
        headers["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(API + path, data=body, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=90) as r:
            return r.status, json.loads(r.read() or b"null")
    except urllib.error.HTTPError as e:
        return e.code, e.read()[:300].decode(errors="replace")


def q(s):
    return urllib.parse.quote(s)


print("health:", call("GET", "/health"))

# ---- Olink Dispatch reviewer
s, tok = call("POST", "/auth/token", data={"username": EMAIL, "password": PASSWORD}, form=True)
print("DISPATCH sign-in:", "PASS" if s == 200 else f"FAIL {s} {tok}")
t = tok.get("access_token") if isinstance(tok, dict) else None
if t:
    s, me = call("GET", "/auth/me", t)
    print("dispatch me:", s, me.get("full_name") if isinstance(me, dict) else me)
    s, drivers = call("GET", "/operator/drivers", t)
    items = drivers if isinstance(drivers, list) else (drivers or {}).get("items", drivers)
    names = [d.get("full_name") for d in items] if isinstance(items, list) else items
    print("dispatch drivers:", s, names)
    for o, d in [("Atlanta, GA", "Charlotte, NC"), ("Honolulu, HI", "Atlanta, GA")]:
        s, r = call("GET", f"/operator/route?origin={q(o)}&destination={q(d)}", t)
        if isinstance(r, dict):
            print(f"route {o} -> {d}:", s, {"provider": r.get("provider"), "has_route": r.get("route") is not None, "reason": r.get("reason")})
        else:
            print(f"route {o} -> {d}:", s, r)

# ---- Olink Driver reviewer
s, b = call("POST", "/driver/auth/send-code", data={"phone": PHONE})
print("DRIVER send-code:", s, b)
s, tok = call("POST", "/driver/auth/verify", data={"phone": PHONE, "code": CODE})
print("DRIVER sign-in:", "PASS" if s == 200 else f"FAIL {s} {tok}")
t = tok.get("access_token") if isinstance(tok, dict) else None
if t:
    s, me = call("GET", "/driver/me", t)
    print("driver me:", s, me.get("full_name") if isinstance(me, dict) else me)
    s, b = call("GET", "/driver/loads/active", t)
    items = b if isinstance(b, list) else (b or {}).get("loads", b) if isinstance(b, dict) else b
    print("driver active loads:", s, [(x.get("load_number"), x.get("status")) for x in items] if isinstance(items, list) else str(items)[:300])
    s, b = call("GET", "/driver/brief?refresh=true", t)
    print("driver brief:", s, json.dumps(b)[:700])

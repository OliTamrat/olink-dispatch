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
    s, loads = call("GET", "/operator/loads", t)
    loads = loads.get("items", loads.get("loads", loads)) if isinstance(loads, dict) else loads
    if isinstance(loads, list):
        print("dispatch loads:", s, [(x.get("load_number"), x.get("status"), (x.get("delivery_time") or "")[:10]) for x in loads])
    else:
        print("dispatch loads:", s, str(loads)[:300])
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
    s, b = call("GET", "/driver/brief?refresh=true", t)
    print("driver brief:", s, b.get("text") if isinstance(b, dict) else b,
          [p.get("text") for p in (b.get("points") or [])] if isinstance(b, dict) else "")

    def brief_load(x):
        if not isinstance(x, dict):
            return x
        return {k: x.get(k) for k in ("load_number", "status", "pickup_location",
                "delivery_location", "pickup_time", "delivery_time") if k in x}

    s, cur = call("GET", "/driver/load", t)
    print("driver current load:", s, brief_load(cur.get("load", cur) if isinstance(cur, dict) else cur))
    for path in ("/driver/loads/active", "/driver/loads/history"):
        s, rows = call("GET", path, t)
        rows = rows.get("items", rows.get("loads", rows)) if isinstance(rows, dict) else rows
        print(path + ":", s, [brief_load(r) for r in rows] if isinstance(rows, list) else rows)
    s, pay = call("GET", "/driver/settlements", t)
    pay = pay.get("items", pay.get("settlements", pay)) if isinstance(pay, dict) else pay
    if isinstance(pay, list):
        print("driver pay statements:", s, [{k: r.get(k) for k in ("period_start", "period_end",
              "net_pay", "status", "driver_name")} for r in pay])
    else:
        print("driver pay statements:", s, str(pay)[:300])
    s, fuel = call("GET", "/driver/fuel-entries", t)
    fuel = fuel.get("items", fuel.get("entries", fuel)) if isinstance(fuel, dict) else fuel
    if isinstance(fuel, list):
        print("driver fuel:", s, [(r.get("transacted_at") or r.get("date"), r.get("location_city") or r.get("city")) for r in fuel])
    else:
        print("driver fuel:", s, str(fuel)[:300])

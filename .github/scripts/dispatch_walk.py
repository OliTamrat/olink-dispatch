"""Read-only walk of Olink Dispatch as App Review would see it.

Signs in with the review operator, then only GETs. Prints statuses, counts and
display fields, never tokens or passwords. Flags other carriers' names.
"""
import json
import re
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone

API = "https://olink-dispatch-api-77787515848.us-east1.run.app"
cron = open("api/src/routes/cron_api.py").read()
EMAIL = re.search(r'REVIEW_OPERATOR_EMAIL = "([^"]+)"', cron).group(1)
PASSWORD = re.search(r'REVIEW_OPERATOR_PASSWORD = "([^"]+)"', cron).group(1)
OTHER = ["nehm", "get it trucking"]
NOW = datetime.now(timezone.utc)
problems = []


def req(method, url, token=None, data=None, form=False, raw=False):
    headers = {"Accept": "application/json", "User-Agent": "OlinkDispatch/9 review-walk"}
    body = None
    if data is not None:
        body = urllib.parse.urlencode(data).encode() if form else json.dumps(data).encode()
        headers["Content-Type"] = "application/x-www-form-urlencoded" if form else "application/json"
    if token:
        headers["Authorization"] = f"Bearer {token}"
    r = urllib.request.Request(url, data=body, headers=headers, method=method)
    try:
        with urllib.request.urlopen(r, timeout=120) as resp:
            b = resp.read()
            return resp.status, (b if raw else json.loads(b or b"null")), resp.geturl()
    except urllib.error.HTTPError as e:
        return e.code, e.read()[:300].decode(errors="replace"), url
    except Exception as e:  # network
        return 0, str(e)[:200], url


def get(path, token, **params):
    q = ("?" + urllib.parse.urlencode(params)) if params else ""
    st, body, _ = req("GET", API + path + q, token)
    text = json.dumps(body) if not isinstance(body, str) else body
    for name in OTHER:
        if name in text.lower():
            problems.append(f"{path}: mentions another carrier ({name})")
    if st != 200:
        problems.append(f"{path}{q}: HTTP {st} {str(body)[:160]}")
    n = len(body) if isinstance(body, (list, dict)) else ""
    print(f"GET {path}{q} -> {st} ({type(body).__name__} {n})")
    return body if st == 200 else None


def show(label, obj, keys):
    if isinstance(obj, dict):
        print(f"   {label}:", {k: obj.get(k) for k in keys})


def keys_of(label, obj):
    if isinstance(obj, list) and obj and isinstance(obj[0], dict):
        print(f"   {label} keys:", sorted(obj[0].keys()))
    elif isinstance(obj, dict):
        print(f"   {label} keys:", sorted(obj.keys()))


st, tok, _ = req("POST", API + "/auth/token", data={"username": EMAIL, "password": PASSWORD}, form=True)
print("sign-in", st)
token = tok["access_token"]

me = get("/auth/me", token); keys_of("me", me); show("me", me, ["full_name", "email", "role", "carrier_name"])
carrier = get("/operator/carrier", token); keys_of("carrier", carrier)
show("carrier", carrier, ["name", "mc_number", "dot_number", "contact_email", "phone", "timezone"])
sub = get("/operator/subscription", token)
show("subscription", sub, ["tier", "status", "needs_renewal", "days_remaining", "current_period_end", "billing_enabled", "interval"])
if isinstance(sub, dict) and sub.get("needs_renewal"):
    problems.append(f"subscription would show a renewal wall: {sub.get('status')}")
plans = get("/billing/plans", token)
print("   billing_enabled:", (plans or {}).get("billing_enabled"), "plans:", [p.get("name") for p in (plans or {}).get("plans", [])])
stats = get("/operator/stats", token); print("   stats:", stats)

# Map tab
drivers = get("/operator/drivers", token) or []
keys_of("driver", drivers)
for d in drivers:
    print("   driver:", {k: d.get(k) for k in ("full_name", "status", "current_load_number", "last_seen_at", "lat", "lng")})
get("/operator/hos", token)
for p in ("today", "week", "month"):
    li = get("/operator/insights/loads", token, period=p)
    if p == "week":
        print("   insights week:", json.dumps(li)[:300])
brief = get("/operator/insights/brief", token, period="today", lang="en")
print("   brief:", json.dumps(brief)[:400])

# Inbox tab
inbox = get("/operator/inbox", token) or []
keys_of("thread", inbox)
for t in inbox:
    print("   thread:", {k: t.get(k) for k in ("subject", "status", "intent", "last_message_at")})
for t in inbox[:6]:
    th = get(f"/operator/inbox/{t['id']}", token)
    if th:
        print("     messages:", len(th.get("messages", [])), "draft:", bool(th.get("draft_reply")),
              "summary:", (th.get("action_summary") or "")[:80])
        for m in th.get("messages", []):
            if not (m.get("body_text") or "").strip():
                problems.append(f"thread {th.get('subject')}: empty message body")
approvals = get("/operator/approvals", token) or []
keys_of("approval", approvals)
for a in approvals:
    print("   approval:", {k: a.get(k) for k in ("intent", "status", "decision", "created_at", "subject")},
          "draft:", bool(a.get("draft_reply")))
act = get("/operator/activity", token, limit=20) or []
for a in act[:6]:
    print("   activity:", {k: a.get(k) for k in ("type", "title", "summary", "created_at")})

# Loads tab
loads = get("/operator/loads", token) or []
keys_of("load", loads)
for status in ("in_transit", "offered", "delivered", "assigned"):
    get("/operator/loads", token, status=status)
for row in loads:
    print("   load:", {k: row.get(k) for k in ("load_number", "status", "pickup_location", "delivery_location",
                                              "pickup_time", "delivery_time", "rate", "assigned_driver_name")})
    v = row.get("delivery_time")
    if v and row.get("status") in ("in_transit", "assigned", "offered", "booked", "dispatched"):
        try:
            t = datetime.fromisoformat(v.replace("Z", "+00:00"))
            if t.tzinfo is None:
                t = t.replace(tzinfo=timezone.utc)
            if (NOW - t).days > 1:
                problems.append(f"load {row.get('load_number')} is {row.get('status')} but delivery was {v}")
        except ValueError:
            pass
for row in loads:
    ld = get(f"/operator/loads/{row['id']}", token)
    get(f"/operator/loads/{row['id']}/documents", token)
    if ld and row.get("status") == "in_transit":
        rt = get("/operator/route", token, origin=ld.get("pickup_location") or "",
                 destination=ld.get("delivery_location") or "")
        print("   route:", json.dumps(rt)[:200])
get("/operator/loads/search/results", token)
rt = get("/operator/route", token, origin="Baltimore, MD", destination="Columbus, OH")
print("   route Baltimore->Columbus:", json.dumps(rt)[:300])
if not (isinstance(rt, dict) and (rt.get("totalMiles") or rt.get("route"))):
    problems.append("route preview Baltimore->Columbus returned no route")

# Fleet tab
trucks = get("/operator/trucks", token) or []
print("   trucks:", [t_.get("unit_number") or t_.get("name") for t_ in trucks])
for d in drivers[:3]:
    get("/operator/recurring-deductions", token, driver_id=d["id"])

# Business tab
sets = get("/operator/settlements", token) or []
for s_ in sets:
    print("   settlement:", {k: s_.get(k) for k in ("driver_name", "period_start", "period_end", "status", "net_pay")})
    get(f"/operator/settlements/{s_['id']}", token)
if drivers:
    get("/operator/settlements/suggest", token, driver_id=drivers[0]["id"],
        period_start=NOW.date().replace(day=1).isoformat(), period_end=NOW.date().isoformat())
get("/operator/staff-pay/me", token)
get("/operator/staff-pay/profiles", token)
get("/operator/staff-pay/stubs", token)

# Public pages a reviewer opens from the app or the listing
for url in ("https://olinkgo.us", "https://olinkgo.us/help", "https://olinkgo.us/privacy",
            "https://olinkgo.us/terms", "https://www.wearewarp.com"):
    st, body, final = req("GET", url, raw=True)
    text = body.decode(errors="replace") if isinstance(body, bytes) else str(body)
    title = re.search(r"<title[^>]*>(.*?)</title>", text, re.S | re.I)
    lower = text.lower()
    flags = [w for w in ("sign in", "log in", "404", "not found", "lorem", "coming soon") if w in lower]
    print(f"PAGE {url} -> {st} final={final} title={title.group(1).strip()[:80] if title else None} "
          f"flags={flags} bytes={len(text)}")
    if st != 200:
        problems.append(f"{url}: HTTP {st}")
    if url.endswith("/privacy"):
        for w in ("delete", "location", "contact", "retain", "90 days"):
            print(f"   privacy mentions {w!r}:", w in lower)

print("\nPROBLEMS:" if problems else "\nNO PROBLEMS FOUND")
for p in problems:
    print(" -", p)

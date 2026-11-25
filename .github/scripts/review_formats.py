"""Try the driver review sign-in the way a reviewer might type the phone number.

Prints statuses only, never tokens, passwords or codes.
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
CODE = re.search(r'REVIEW_CODE = "([^"]+)"', drv).group(1)


def call(path, data, form=False):
    if form:
        body = urllib.parse.urlencode(data).encode()
        ctype = "application/x-www-form-urlencoded"
    else:
        body = json.dumps(data).encode()
        ctype = "application/json"
    req = urllib.request.Request(API + path, data=body, method="POST",
                                 headers={"Content-Type": ctype, "Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=90) as r:
            out = json.loads(r.read() or b"null")
            return r.status, sorted(out) if isinstance(out, dict) else out
    except urllib.error.HTTPError as e:
        return e.code, e.read()[:200].decode(errors="replace")


FORMATS = ["+15005550006", "5005550006", "(500) 555-0006", "+1 (500) 555-0006",
           "500-555-0006", "1 500 555 0006", " +1 500 555 0006 "]
for f in FORMATS[:4]:
    print("send-code", repr(f), call("/driver/auth/send-code", {"phone": f}))
for f in FORMATS:
    print("verify   ", repr(f), call("/driver/auth/verify", {"phone": f, "code": CODE}))
print("verify with code typed with a space", call("/driver/auth/verify",
      {"phone": "+15005550006", "code": CODE[:3] + " " + CODE[3:]}))
for f in FORMATS[4:]:
    print("send-code (6th+ in 5 min)", repr(f), call("/driver/auth/send-code", {"phone": f}))
print("dispatch sign-in", call("/auth/token", {"username": EMAIL, "password": PASSWORD}, form=True))
print("dispatch sign-in, email capitalised", call(
    "/auth/token", {"username": EMAIL.capitalize(), "password": PASSWORD}, form=True))

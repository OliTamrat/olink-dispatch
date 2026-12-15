"""QuickBooks Online: put Dispatch invoices and payments in the carrier's books.

The owner or accountant signs in with Intuit once (src/routes/accounting_api.py).
Dispatch keeps the company id (realm) and the refresh token, encrypted, in
`carrier.accounting`. Intuit hands back a new refresh token from time to time;
the caller must save `new_refresh_token_enc` whenever it is set, or the
connection stops working.

What Dispatch writes, and only when someone asks:
* a Customer for the broker (found by name first, created if missing),
* a "Freight" service item to bill with (found or created once),
* the Invoice, with one line per charge,
* a Payment against it when the invoice is paid in Dispatch.
It reads invoice balances to mark Dispatch invoices paid when they were paid
in QuickBooks. It never deletes anything there.
"""

from __future__ import annotations

import time
from datetime import date
from typing import Any

import httpx
import structlog

from src.config import settings
from src.services.encryption import decrypt, encrypt

log = structlog.get_logger()

AUTHORIZE_URL = "https://appcenter.intuit.com/connect/oauth2"
TOKEN_URL = "https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer"
REVOKE_URL = "https://developer.api.intuit.com/v2/oauth2/tokens/revoke"
SCOPE = "com.intuit.quickbooks.accounting"
MINOR_VERSION = "75"
ITEM_NAME = "Freight"
DOC_NUMBER_MAX = 21
NAME_MAX = 100
DUPLICATE_NAME = "6240"
NOT_FOUND = "610"

_ACCESS: dict[str, tuple[str, float]] = {}


class AccountingLoginError(Exception):
    """Intuit refused the sign-in: the owner must connect QuickBooks again."""


class AccountingError(Exception):
    """QuickBooks couldn't be reached, or refused the request."""

    def __init__(self, message: str, code: str | None = None) -> None:
        super().__init__(message)
        self.code = code


def quickbooks_configured() -> bool:
    return bool(
        settings.quickbooks_client_id
        and settings.quickbooks_client_secret
        and settings.quickbooks_redirect_uri
    )


def api_base() -> str:
    if (settings.quickbooks_environment or "").lower() == "sandbox":
        return "https://sandbox-quickbooks.api.intuit.com"
    return "https://quickbooks.api.intuit.com"


def _basic() -> tuple[str, str]:
    return (settings.quickbooks_client_id, settings.quickbooks_client_secret)


def _post_form(url: str, data: dict[str, str], client: httpx.Client | None) -> httpx.Response:
    headers = {"Accept": "application/json"}
    try:
        if client is not None:
            return client.post(url, data=data, auth=_basic(), headers=headers)
        with httpx.Client(timeout=20) as c:
            return c.post(url, data=data, auth=_basic(), headers=headers)
    except httpx.HTTPError as e:
        raise AccountingError(f"intuit token: {type(e).__name__}") from None


def _token(data: dict[str, str], client: httpx.Client | None = None) -> dict[str, Any]:
    resp = _post_form(TOKEN_URL, data, client)
    if resp.status_code == 200:
        return resp.json()  # type: ignore[no-any-return]
    try:
        error = str(resp.json().get("error", ""))
    except ValueError:
        error = ""
    log.warning("quickbooks_token_refused", status=resp.status_code, error=error)
    if error in ("invalid_grant", "invalid_client", "unauthorized_client"):
        raise AccountingLoginError(error)
    raise AccountingError(f"intuit token {resp.status_code}")


def exchange_code(code: str, client: httpx.Client | None = None) -> dict[str, Any]:
    """Trade the sign-in code for tokens."""
    return _token(
        {
            "grant_type": "authorization_code",
            "code": code,
            "redirect_uri": settings.quickbooks_redirect_uri,
        },
        client,
    )


def revoke(refresh_token: str, client: httpx.Client | None = None) -> bool:
    """Tell Intuit to forget the sign-in. Best effort: False if it didn't answer yes."""
    try:
        if client is not None:
            resp = client.post(REVOKE_URL, json={"token": refresh_token}, auth=_basic(),
                               headers={"Accept": "application/json"})
        else:
            with httpx.Client(timeout=20) as c:
                resp = c.post(REVOKE_URL, json={"token": refresh_token}, auth=_basic(),
                              headers={"Accept": "application/json"})
    except httpx.HTTPError:
        return False
    return resp.status_code == 200


def _q(value: str) -> str:
    """A value inside a QuickBooks query string."""
    return value.replace("\\", "\\\\").replace("'", "\\'")


def _money(value: Any) -> float:
    return round(float(value or 0), 2)


class QuickBooks:
    """One carrier's QuickBooks company."""

    def __init__(self, config: dict[str, Any], client: httpx.Client | None = None) -> None:
        enc = config.get("refresh_token_enc")
        realm = config.get("realm_id")
        if not enc or not realm:
            raise ValueError("QuickBooks is not connected.")
        self.realm_id = str(realm)
        self._refresh_token = decrypt(enc)
        self._http = client or httpx.Client(timeout=30)
        self.item_id: str | None = config.get("item_id")
        # Set when Intuit hands back a new refresh token; the caller saves it.
        self.new_refresh_token_enc: str | None = None

    @classmethod
    def from_tokens(
        cls, realm_id: str, tokens: dict[str, Any], client: httpx.Client | None = None
    ) -> QuickBooks:
        qb = cls({"realm_id": realm_id, "refresh_token_enc": encrypt(str(tokens["refresh_token"]))},
                 client)
        if tokens.get("access_token"):
            _ACCESS[qb.realm_id] = (
                str(tokens["access_token"]),
                time.time() + int(tokens.get("expires_in") or 3600),
            )
        return qb

    # ------------------------------------------------------------------ auth

    def _access_token(self) -> str:
        cached = _ACCESS.get(self.realm_id)
        if cached and cached[1] > time.time() + 60:
            return cached[0]
        data = _token({"grant_type": "refresh_token", "refresh_token": self._refresh_token},
                      self._http)
        token = str(data["access_token"])
        _ACCESS[self.realm_id] = (token, time.time() + int(data.get("expires_in") or 3600))
        rotated = data.get("refresh_token")
        if rotated and rotated != self._refresh_token:
            self._refresh_token = str(rotated)
            self.new_refresh_token_enc = encrypt(self._refresh_token)
        return token

    def _call(
        self, method: str, path: str, *, params: dict[str, str] | None = None, json: Any = None
    ) -> dict[str, Any]:
        url = f"{api_base()}/v3/company/{self.realm_id}{path}"
        query = {"minorversion": MINOR_VERSION, **(params or {})}
        for attempt in (1, 2):
            headers = {
                "Authorization": f"Bearer {self._access_token()}",
                "Accept": "application/json",
            }
            try:
                resp = self._http.request(method, url, params=query, json=json, headers=headers)
            except httpx.HTTPError as e:
                raise AccountingError(f"quickbooks: {type(e).__name__}") from None
            if resp.status_code == 401 and attempt == 1:
                _ACCESS.pop(self.realm_id, None)
                continue
            if resp.status_code == 200:
                return resp.json()  # type: ignore[no-any-return]
            if resp.status_code in (401, 403):
                raise AccountingLoginError(f"quickbooks {resp.status_code}")
            code, message = None, f"quickbooks {method} {resp.status_code}"
            try:
                fault = (resp.json().get("Fault") or {}).get("Error") or [{}]
                code = str(fault[0].get("code") or "") or None
                message = str(fault[0].get("Detail") or fault[0].get("Message") or message)
            except (ValueError, AttributeError, IndexError):
                pass
            log.warning("quickbooks_refused", status=resp.status_code, code=code,
                        tid=resp.headers.get("intuit_tid"))
            raise AccountingError(message[:300], code)
        raise AccountingError("quickbooks: unreachable")  # pragma: no cover

    def query(self, sql: str) -> dict[str, Any]:
        return self._call("GET", "/query", params={"query": sql}).get("QueryResponse") or {}

    # ------------------------------------------------------------------ company

    def company_name(self) -> str:
        info = self._call("GET", f"/companyinfo/{self.realm_id}").get("CompanyInfo") or {}
        return str(info.get("CompanyName") or "")

    def customer_id(self, name: str, email: str | None) -> str:
        """The broker as a QuickBooks customer, found by name or created."""
        display = (name or "").strip()[:NAME_MAX] or "Broker"
        found = self.query(
            f"select Id from Customer where DisplayName = '{_q(display)}'"
        ).get("Customer") or []
        if found:
            return str(found[0]["Id"])
        body: dict[str, Any] = {"DisplayName": display, "CompanyName": display}
        if email:
            body["PrimaryEmailAddr"] = {"Address": email}
        try:
            created = self._call("POST", "/customer", json=body)
        except AccountingError as e:
            if e.code != DUPLICATE_NAME:
                raise
            # A vendor or employee already has the name; customers need their own.
            body["DisplayName"] = f"{display[:NAME_MAX - 11]} (customer)"
            created = self._call("POST", "/customer", json=body)
        return str(created["Customer"]["Id"])

    def freight_item_id(self) -> str:
        """The service item Dispatch bills with, found or created once."""
        if self.item_id:
            return self.item_id
        found = self.query(f"select Id from Item where Name = '{ITEM_NAME}'").get("Item") or []
        if found:
            self.item_id = str(found[0]["Id"])
            return self.item_id
        accounts = self.query(
            "select Id, Name from Account where AccountType = 'Income' and Active = true"
        ).get("Account") or []
        if not accounts:
            raise AccountingError("No income account in QuickBooks to book freight to.")
        preferred = ("freight", "sales", "service", "revenue")
        accounts.sort(key=lambda a: next(
            (i for i, w in enumerate(preferred) if w in str(a.get("Name", "")).lower()),
            len(preferred),
        ))
        created = self._call("POST", "/item", json={
            "Name": ITEM_NAME,
            "Type": "Service",
            "IncomeAccountRef": {"value": str(accounts[0]["Id"])},
        })
        self.item_id = str(created["Item"]["Id"])
        return self.item_id

    # ------------------------------------------------------------------ invoices

    def invoice(self, invoice_id: str) -> dict[str, Any]:
        """The invoice in QuickBooks, or {} if it was deleted there."""
        try:
            return self._call("GET", f"/invoice/{invoice_id}").get("Invoice") or {}
        except AccountingError as e:
            if e.code == NOT_FOUND:
                return {}
            raise

    def save_invoice(self, data: dict[str, Any], existing_id: str | None = None) -> dict[str, Any]:
        """Create the invoice, or update the one already there.

        `data`: customer_name, customer_email, number, txn_date, due_date,
        lines [(label, amount, detail)], memo. Returns {id, status, balance,
        total}. An invoice with a payment in QuickBooks is left as it is
        (status "has_payments").
        """
        item = self.freight_item_id()
        customer = self.customer_id(data["customer_name"], data.get("customer_email"))
        lines = []
        for label, amount, detail in data["lines"]:
            text = f"{label}: {detail}" if detail else label
            lines.append({
                "DetailType": "SalesItemLineDetail",
                "Amount": _money(amount),
                "Description": text[:4000],
                "SalesItemLineDetail": {
                    "ItemRef": {"value": item},
                    "Qty": 1,
                    "UnitPrice": _money(amount),
                },
            })
        body: dict[str, Any] = {
            "CustomerRef": {"value": customer},
            "Line": lines,
            "TxnDate": data["txn_date"],
        }
        if data.get("number"):
            body["DocNumber"] = str(data["number"])[:DOC_NUMBER_MAX]
        if data.get("due_date"):
            body["DueDate"] = data["due_date"]
        if data.get("customer_email"):
            body["BillEmail"] = {"Address": data["customer_email"]}
        if data.get("memo"):
            body["PrivateNote"] = str(data["memo"])[:4000]

        if existing_id:
            current = self.invoice(existing_id)
            if current:
                balance, total = _money(current.get("Balance")), _money(current.get("TotalAmt"))
                if balance != total:
                    return {"id": existing_id, "status": "has_payments",
                            "balance": balance, "total": total}
                body.update({"Id": existing_id, "SyncToken": current.get("SyncToken", "0"),
                             "sparse": True})
                saved = self._call("POST", "/invoice", json=body)["Invoice"]
                return {"id": str(saved["Id"]), "status": "updated",
                        "balance": _money(saved.get("Balance")),
                        "total": _money(saved.get("TotalAmt"))}
        saved = self._call("POST", "/invoice", json=body)["Invoice"]
        return {"id": str(saved["Id"]), "status": "created",
                "balance": _money(saved.get("Balance")), "total": _money(saved.get("TotalAmt"))}

    def record_payment(self, invoice_id: str, amount: float, paid_on: date) -> dict[str, Any]:
        """A payment against the invoice, no more than what is still owed there."""
        current = self.invoice(invoice_id)
        if not current:
            raise AccountingError("The invoice isn't in QuickBooks any more.")
        balance = _money(current.get("Balance"))
        pay = min(_money(amount), balance)
        if pay <= 0:
            return {"id": None, "amount": 0.0, "balance": balance}
        saved = self._call("POST", "/payment", json={
            "CustomerRef": current["CustomerRef"],
            "TotalAmt": pay,
            "TxnDate": paid_on.isoformat(),
            "Line": [{"Amount": pay, "LinkedTxn": [{"TxnId": invoice_id, "TxnType": "Invoice"}]}],
        })["Payment"]
        return {"id": str(saved["Id"]), "amount": pay, "balance": round(balance - pay, 2)}

    def balances(self, invoice_ids: list[str]) -> dict[str, tuple[float, float]]:
        """{id: (balance, total)} for the invoices that are still in QuickBooks."""
        out: dict[str, tuple[float, float]] = {}
        for start in range(0, len(invoice_ids), 100):
            chunk = invoice_ids[start:start + 100]
            ids = ", ".join(f"'{_q(i)}'" for i in chunk)
            rows = self.query(
                f"select Id, Balance, TotalAmt from Invoice where Id in ({ids}) maxresults 100"
            ).get("Invoice") or []
            for r in rows:
                out[str(r["Id"])] = (_money(r.get("Balance")), _money(r.get("TotalAmt")))
        return out

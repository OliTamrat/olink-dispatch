"""Office staff roles and the write-permission policy.

A carrier's office staff are `users` linked to the carrier through `user_roles`.
Drivers authenticate separately (driver OTP → `role='driver'` token) and never
reach these checks.

Enforcement lives in one place — `get_current_user` (src/auth/deps.py) — so every
operator route is covered without per-route edits:

  * Reads (GET/HEAD/OPTIONS) are open to every office role, except the few
    listed in READ_POLICY (other people's pay).
  * Writes are looked up in WRITE_POLICY by (method, route path template).
  * A write route missing from the policy falls back to owner + dispatcher, and
    tests/test_team.py fails until it is listed, so a new route forces a decision.

The role is read from the database on every request, not trusted from the JWT, so
a role change or removal takes effect immediately rather than when the token
expires.
"""

from collections.abc import Iterable

__all__ = [
    "OFFICE_ROLES",
    "READ_POLICY",
    "ROLE_PRIORITY",
    "WRITE_POLICY",
    "allowed_roles",
    "effective_role",
    "is_read_method",
]

# Highest privilege first. `effective_role` picks the first one a user holds.
ROLE_PRIORITY: tuple[str, ...] = (
    "owner",
    "dispatcher",
    "driver_manager",
    "accountant",
    "read_only",
)
OFFICE_ROLES: frozenset[str] = frozenset(ROLE_PRIORITY)

_READ_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})

OWNER = frozenset({"owner"})
OPS = frozenset({"owner", "dispatcher"})
OPS_AND_DRIVERS = frozenset({"owner", "dispatcher", "driver_manager"})
MONEY = frozenset({"owner", "dispatcher", "accountant"})
TAX = frozenset({"owner", "accountant"})
DOCS = frozenset({"owner", "dispatcher", "driver_manager", "accountant"})
ANY_EDITOR = frozenset({"owner", "dispatcher", "driver_manager", "accountant"})
# Office staff pay: what colleagues earn is private, so not even dispatchers.
STAFF_PAY = frozenset({"owner", "accountant"})
EVERYONE = OFFICE_ROLES

# Fallback for a write route nobody has classified yet.
DEFAULT_WRITE_ROLES = OPS

WRITE_POLICY: dict[tuple[str, str], frozenset[str]] = {
    # Personal device registration — harmless, needed for push on any role.
    ("POST", "/operator/push-token"): EVERYONE,
    # Broker email pipeline
    ("POST", "/operator/approvals/{approval_id}/approve"): OPS,
    ("POST", "/operator/approvals/{approval_id}/edit"): OPS,
    ("POST", "/operator/approvals/{approval_id}/reject"): OPS,
    ("POST", "/operator/approvals/{approval_id}/counter"): OPS,
    ("POST", "/operator/approvals/{approval_id}/fraud"): OPS,
    ("POST", "/operator/simulate-email"): OPS,
    ("POST", "/operator/failed-emails/{failed_id}/resolve"): OPS,
    # Loads and drivers
    ("POST", "/operator/loads"): OPS,
    ("PATCH", "/operator/loads/{load_id}/assign"): OPS_AND_DRIVERS,
    # Changing a load after booking (src/routes/load_changes_api.py). Recording
    # times at a stop and moving the step are day-to-day driver-desk work;
    # the charges are money, billed to the broker.
    ("PATCH", "/operator/loads/{load_id}"): OPS,
    ("POST", "/operator/loads/{load_id}/cancel"): OPS,
    ("POST", "/operator/loads/{load_id}/reopen"): OPS,
    ("POST", "/operator/loads/{load_id}/status"): OPS_AND_DRIVERS,
    ("PUT", "/operator/loads/{load_id}/stops"): OPS,
    ("PATCH", "/operator/loads/{load_id}/stops/{stop_id}"): OPS_AND_DRIVERS,
    ("PUT", "/operator/loads/{load_id}/charges"): MONEY,
    # Invoices (src/routes/invoices_api.py): billing is money work. Where
    # payment goes and the factoring company are the owner's or bookkeeper's.
    ("POST", "/operator/loads/{load_id}/invoice"): MONEY,
    ("PATCH", "/operator/invoices/{invoice_id}"): MONEY,
    ("POST", "/operator/invoices/{invoice_id}/send"): MONEY,
    ("POST", "/operator/invoices/{invoice_id}/mark"): MONEY,
    # Faster pay (src/services/faster_pay.py): the factoring packet in one
    # tap, and payment follow-ups drafted for overdue invoices.
    ("POST", "/operator/invoices/{invoice_id}/factor"): MONEY,
    ("POST", "/operator/invoice-followups/{followup_id}/send"): MONEY,
    ("POST", "/operator/invoice-followups/{followup_id}/skip"): MONEY,
    ("PUT", "/operator/billing-settings"): TAX,
    # QuickBooks Online (src/routes/accounting_api.py): connecting the books is
    # for whoever keeps them; sending an invoice or checking payments is billing.
    ("POST", "/operator/accounting/quickbooks/start"): TAX,
    ("POST", "/operator/accounting/quickbooks/finish"): TAX,
    ("DELETE", "/operator/accounting/quickbooks"): TAX,
    ("POST", "/operator/invoices/{invoice_id}/quickbooks"): MONEY,
    ("POST", "/operator/accounting/quickbooks/check-payments"): MONEY,
    # Brokers (src/routes/brokers_api.py). The email pipeline trusts a
    # verified broker's domains and holds a blocked broker's mail, so saving,
    # verifying and blocking brokers is dispatch-desk work, not everyone's.
    ("POST", "/operator/brokers"): OPS,
    ("PATCH", "/operator/brokers/{broker_id}"): OPS,
    ("DELETE", "/operator/brokers/{broker_id}"): OPS,
    ("POST", "/operator/brokers/{broker_id}/check"): OPS,
    # Rate confirmations read from the inbox (src/routes/rate_cons_api.py).
    # Accepting one books the load at its rate: the dispatch desk's call.
    ("POST", "/operator/rate-cons/{rc_id}/accept"): OPS,
    ("POST", "/operator/rate-cons/{rc_id}/dispute"): OPS,
    ("POST", "/operator/rate-cons/{rc_id}/void"): OPS,
    ("POST", "/operator/drivers/{driver_id}/invite"): OPS_AND_DRIVERS,
    ("PATCH", "/operator/drivers/{driver_id}/tax-id"): MONEY,
    # Fleet: drivers, trucks, trailers (src/routes/fleet_api.py). Changing a
    # driver's commission is further limited to MONEY inside the route.
    ("POST", "/operator/drivers"): OPS_AND_DRIVERS,
    ("PATCH", "/operator/drivers/{driver_id}"): OPS_AND_DRIVERS,
    ("DELETE", "/operator/drivers/{driver_id}"): OPS_AND_DRIVERS,
    ("POST", "/operator/drivers/{driver_id}/restore"): OPS_AND_DRIVERS,
    ("POST", "/operator/trucks"): OPS_AND_DRIVERS,
    ("PATCH", "/operator/trucks/{truck_id}"): OPS_AND_DRIVERS,
    ("DELETE", "/operator/trucks/{truck_id}"): OPS_AND_DRIVERS,
    ("POST", "/operator/trucks/{truck_id}/restore"): OPS_AND_DRIVERS,
    # Owner tools (src/routes/owner_api.py). Truck costs are the owner's books;
    # the service log and renewal dates are everyday fleet upkeep.
    ("POST", "/operator/truck-costs"): TAX,
    ("PATCH", "/operator/truck-costs/{cost_id}"): TAX,
    ("DELETE", "/operator/truck-costs/{cost_id}"): TAX,
    ("POST", "/operator/maintenance"): ANY_EDITOR,
    ("PATCH", "/operator/maintenance/{record_id}"): ANY_EDITOR,
    ("DELETE", "/operator/maintenance/{record_id}"): ANY_EDITOR,
    ("PATCH", "/operator/carrier/insurance"): ANY_EDITOR,
    ("POST", "/operator/trailers"): OPS_AND_DRIVERS,
    ("PATCH", "/operator/trailers/{trailer_id}"): OPS_AND_DRIVERS,
    ("DELETE", "/operator/trailers/{trailer_id}"): OPS_AND_DRIVERS,
    ("POST", "/operator/trailers/{trailer_id}/restore"): OPS_AND_DRIVERS,
    ("POST", "/operator/loads/search"): OPS,
    ("POST", "/operator/loads/search/bid"): OPS,
    ("POST", "/operator/loads/search/{cache_id}/offer"): OPS,
    ("POST", "/operator/loads/search/profiles"): OPS,
    # The carrier's own Truckstop login (src/routes/loadboards_api.py): a
    # password to an outside account, so the owner's, like the mailbox and ELD.
    ("PUT", "/operator/loadboards/truckstop"): OWNER,
    ("DELETE", "/operator/loadboards/truckstop"): OWNER,
    # Documents
    ("POST", "/operator/loads/{load_id}/documents"): DOCS,
    ("POST", "/operator/loads/{load_id}/documents/send"): DOCS,
    ("DELETE", "/operator/loads/{load_id}/documents/{doc_id}"): DOCS,
    ("POST", "/operator/carrier/documents/{doc_type}"): OPS,
    ("DELETE", "/operator/carrier/documents/{doc_type}"): OPS,
    # Payroll
    ("POST", "/operator/settlements"): MONEY,
    ("PUT", "/operator/settlements/{settlement_id}"): MONEY,
    ("DELETE", "/operator/settlements/{settlement_id}"): MONEY,
    ("POST", "/operator/recurring-deductions"): MONEY,
    ("PATCH", "/operator/recurring-deductions/{deduction_id}"): MONEY,
    ("DELETE", "/operator/recurring-deductions/{deduction_id}"): MONEY,
    # IFTA fuel tax
    ("POST", "/operator/ifta/returns"): TAX,
    ("PUT", "/operator/ifta/tax-rates"): TAX,
    ("PUT", "/operator/ifta/mileage"): TAX,
    # ELD
    ("POST", "/operator/eld/connect"): OWNER,
    ("POST", "/operator/mailbox/imap"): OWNER,
    ("DELETE", "/operator/mailbox/imap"): OWNER,
    ("POST", "/operator/mailbox/outlook/start"): OWNER,
    ("POST", "/operator/mailbox/outlook/finish"): OWNER,
    ("DELETE", "/operator/mailbox/outlook"): OWNER,
    ("POST", "/operator/mailbox/gmail"): OWNER,
    ("POST", "/operator/mailbox/gmail/start"): OWNER,
    ("POST", "/operator/eld/sync"): OPS_AND_DRIVERS,
    # Metrics
    ("POST", "/operator/metrics/refresh"): ANY_EDITOR,
    # Company, billing and team — owner only
    ("PUT", "/operator/carrier"): OWNER,
    # The carrier's logo and colour print on its invoices and pay statements.
    ("PUT", "/operator/branding"): OWNER,
    ("POST", "/operator/branding/logo"): OWNER,
    ("DELETE", "/operator/branding/logo"): OWNER,
    ("POST", "/operator/subscription/checkout"): OWNER,
    ("POST", "/operator/team/invites"): OWNER,
    ("POST", "/operator/team/invites/{invite_id}/resend"): OWNER,
    ("DELETE", "/operator/team/invites/{invite_id}"): OWNER,
    ("PATCH", "/operator/team/members/{user_id}"): OWNER,
    ("DELETE", "/operator/team/members/{user_id}"): OWNER,
    # Office staff pay
    ("PUT", "/operator/staff-pay/profiles/{user_id}"): STAFF_PAY,
    ("POST", "/operator/staff-pay/stubs"): STAFF_PAY,
    ("PUT", "/operator/staff-pay/stubs/{stub_id}"): STAFF_PAY,
    ("DELETE", "/operator/staff-pay/stubs/{stub_id}"): STAFF_PAY,
}

# Reads that are NOT open to every office role. Everything else a GET can reach
# is shared team data. (Each person's own stubs are at /operator/staff-pay/me.)
READ_POLICY: dict[str, frozenset[str]] = {
    # The owner's books: what the business makes and spends (routes/owner_api.py).
    "/operator/profit": TAX,
    "/operator/truck-costs": TAX,
    "/operator/staff-pay/profiles": STAFF_PAY,
    "/operator/staff-pay/preview": STAFF_PAY,
    "/operator/staff-pay/stubs": STAFF_PAY,
}


def is_read_method(method: str) -> bool:
    return method.upper() in _READ_METHODS


def allowed_roles(method: str, path: str) -> frozenset[str]:
    """Roles permitted to call `method path` (path is the route template)."""
    if is_read_method(method):
        return READ_POLICY.get(path, EVERYONE)
    return WRITE_POLICY.get((method.upper(), path), DEFAULT_WRITE_ROLES)


def effective_role(roles: Iterable[str]) -> str | None:
    """Highest-privilege office role in `roles`, or None if there is none."""
    held = set(roles)
    for role in ROLE_PRIORITY:
        if role in held:
            return role
    return None

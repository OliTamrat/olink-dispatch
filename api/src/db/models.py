"""SQLAlchemy 2.x ORM models — mirrors migrations 0001 + 0002.

Table inventory (28 total):
  Identity & Access  : users, user_roles, staff_invites
  Tenants            : carriers
  Fleet              : drivers, trucks
  Loads              : loads
  Brokers            : brokers, broker_contacts
  Lanes & Rates      : lanes, lane_rates, rate_confirmations
  Financial          : invoices, fuel_transactions
  Location           : driver_locations, driver_current_location
  ELD                : eld_events
  Load Boards        : load_board_postings
  Email & Approvals  : email_threads, email_messages, approval_queue
  Documents          : documents
  Notifications      : notification_settings, notification_log
  Webhooks           : webhook_subscriptions, webhook_deliveries
  API Access         : api_keys
  Audit              : audit_log, agent_actions
  Metrics            : tenant_metrics_daily
  SMS                : sms_send_log
"""

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    Date,
    Double,
    Float,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB, UUID
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship
from sqlalchemy.sql import func


class Base(DeclarativeBase):
    pass


# =========================================================================== #
# Identity & Access                                                            #
# =========================================================================== #


class User(Base):
    __tablename__ = "users"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    email: Mapped[str] = mapped_column(Text, unique=True, nullable=False)
    full_name: Mapped[str] = mapped_column(Text, nullable=False)
    phone: Mapped[str | None] = mapped_column(Text)
    avatar_url: Mapped[str | None] = mapped_column(Text)
    hashed_password: Mapped[str | None] = mapped_column(Text)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="true")
    last_login_at: Mapped[datetime | None] = mapped_column()
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())

    roles: Mapped[list["UserRole"]] = relationship(
        back_populates="user", foreign_keys="UserRole.user_id"
    )


class UserRole(Base):
    __tablename__ = "user_roles"
    __table_args__ = (
        CheckConstraint(
            "role IN ('owner','dispatcher','driver_manager','accountant','read_only','driver')",
            name="ck_user_role",
        ),
        UniqueConstraint("user_id", "carrier_id", "role", name="uq_user_carrier_role"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    carrier_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("carriers.id", ondelete="CASCADE"), nullable=False
    )
    role: Mapped[str] = mapped_column(Text, nullable=False)
    granted_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"))
    granted_at: Mapped[datetime] = mapped_column(server_default=func.now())

    user: Mapped["User"] = relationship(back_populates="roles", foreign_keys=[user_id])
    carrier: Mapped["Carrier"] = relationship(back_populates="user_roles")


class StaffInvite(Base):
    """A pending invitation for an office employee to join a carrier.

    Only a SHA-256 of the invite token is stored; the plaintext exists only in
    the emailed link. An invite is pending while accepted_at and revoked_at are
    both NULL and expires_at is in the future.
    """

    __tablename__ = "staff_invites"
    __table_args__ = (
        CheckConstraint(
            "role IN ('owner','dispatcher','driver_manager','accountant','read_only')",
            name="ck_staff_invite_role",
        ),
        Index("idx_staff_invite_carrier", "carrier_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    carrier_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("carriers.id", ondelete="CASCADE"), nullable=False
    )
    email: Mapped[str] = mapped_column(Text, nullable=False)
    full_name: Mapped[str] = mapped_column(Text, nullable=False)
    role: Mapped[str] = mapped_column(Text, nullable=False)
    token_hash: Mapped[str] = mapped_column(Text, unique=True, nullable=False)
    invited_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL")
    )
    expires_at: Mapped[datetime] = mapped_column(nullable=False)
    accepted_at: Mapped[datetime | None] = mapped_column()
    accepted_user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL")
    )
    revoked_at: Mapped[datetime | None] = mapped_column()
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


# =========================================================================== #
# Tenants                                                                      #
# =========================================================================== #


class Carrier(Base):
    __tablename__ = "carriers"
    __table_args__ = (
        CheckConstraint(
            "email_provider IN ('gmail','outlook','imap')", name="ck_carrier_email_provider"
        ),
        CheckConstraint(
            "isolation_tier IN ('starter','growth','enterprise')", name="ck_carrier_isolation"
        ),
        CheckConstraint(
            "subscription_tier IN ('starter','growth','enterprise','trial')",
            name="ck_carrier_subscription",
        ),
        CheckConstraint(
            "verification_strictness IN ('strict','standard','permissive')",
            name="ck_carrier_verification_strictness",
        ),
        CheckConstraint(
            "brand_color IS NULL OR brand_color ~ '^#[0-9a-f]{6}$'",
            name="ck_carrier_brand_color",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name: Mapped[str] = mapped_column(Text, nullable=False)
    mc_number: Mapped[str | None] = mapped_column(Text)
    dot_number: Mapped[str | None] = mapped_column(Text)
    ein: Mapped[str | None] = mapped_column(Text)
    address: Mapped[str | None] = mapped_column(Text)
    contact_email: Mapped[str | None] = mapped_column(Text)
    contact_phone: Mapped[str | None] = mapped_column(Text)
    insurance_cert_url: Mapped[str | None] = mapped_column(Text)
    # When the carrier's insurance policy runs out (migration 0039), for renewal reminders.
    insurance_expiry: Mapped[date | None] = mapped_column(Date)
    w9_url: Mapped[str | None] = mapped_column(Text)

    # Email provider abstraction (renamed from gmail_address / gmail_oauth)
    email_address: Mapped[str | None] = mapped_column(Text)
    email_oauth: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    email_provider: Mapped[str] = mapped_column(Text, server_default="gmail")
    email_config: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    # QuickBooks Online connection (migration 0044): realm, encrypted refresh token, sync state.
    accounting: Mapped[dict[str, Any] | None] = mapped_column(JSONB)

    # Tenant tiers
    isolation_tier: Mapped[str] = mapped_column(Text, server_default="starter")
    subscription_tier: Mapped[str] = mapped_column(Text, server_default="starter")
    # Subscription lifecycle (billing). `enforced` gates access only when True —
    # existing/pilot carriers default False so they're never locked out until
    # real billing is live. Cron flips active→past_due once period_end passes.
    subscription_status: Mapped[str] = mapped_column(Text, server_default="active")  # active | past_due | canceled
    subscription_current_period_end: Mapped[datetime | None] = mapped_column()  # NULL = no expiry (not billed)
    subscription_enforced: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="false")
    subscription_interval: Mapped[str] = mapped_column(Text, server_default="monthly")  # monthly | yearly
    # When the "ends in 2 days" email went out for the current period; renewal clears it.
    subscription_reminder_sent_at: Mapped[datetime | None] = mapped_column()
    timezone: Mapped[str] = mapped_column(Text, server_default="America/New_York")
    fleet_size_estimate: Mapped[int | None] = mapped_column(Integer)
    country: Mapped[str] = mapped_column(Text, server_default="US")
    stripe_customer_id: Mapped[str | None] = mapped_column(Text)

    # ELD provider integration
    eld_provider_name: Mapped[str | None] = mapped_column(Text)  # 'samsara' | 'motive' | 'ezlogz'
    eld_credentials: Mapped[dict[str, Any] | None] = mapped_column(JSONB)  # {api_key, connected_at}

    # Sender verification strictness (Phase 1 trust hardening)
    verification_strictness: Mapped[str] = mapped_column(Text, server_default="standard")

    # Confidence gating (Phase 2 trust hardening)
    agent_confidence_threshold: Mapped[float] = mapped_column(Float, server_default="0.85")

    # ROI baselines (Phase 5 — operator-entered estimates)
    manual_reply_latency_min: Mapped[float | None] = mapped_column(Float)
    weekly_dispatch_hours: Mapped[float | None] = mapped_column(Float)

    # Phase 7: Encrypted credential columns (AES-256-GCM, base64-encoded)
    email_oauth_encrypted: Mapped[str | None] = mapped_column(Text)
    eld_credentials_encrypted: Mapped[str | None] = mapped_column(Text)
    # The carrier's own Truckstop login for load search (0046), encrypted JSON.
    truckstop_login_encrypted: Mapped[str | None] = mapped_column(Text)
    # Sender domains the office marked as fraud (0041).
    fraud_domains: Mapped[list[str] | None] = mapped_column(ARRAY(Text))

    # Phase 7: Per-tenant agent config
    auto_reply_intents: Mapped[list[str] | None] = mapped_column(ARRAY(Text))
    sms_max_per_driver_day: Mapped[int] = mapped_column(Integer, server_default="6")
    # Push each driver their day brief in the morning (migration 0034).
    driver_brief_push: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="true")
    # Invoicing (migration 0037)
    invoice_prefix: Mapped[str | None] = mapped_column(Text)
    invoice_next_number: Mapped[int | None] = mapped_column(Integer)
    invoice_terms_days: Mapped[int | None] = mapped_column(Integer)
    remit_to: Mapped[str | None] = mapped_column(Text)
    factoring_company: Mapped[str | None] = mapped_column(Text)
    factoring_email: Mapped[str | None] = mapped_column(Text)
    factoring_fee_pct: Mapped[Decimal | None] = mapped_column(Numeric(5, 3))
    factoring_remit_to: Mapped[str | None] = mapped_column(Text)
    # The carrier's own look (migration 0047, src/services/branding.py): where its
    # cleaned logo sits in the private storage bucket, and its hex brand colour.
    # NULL means Olink Dispatch's defaults: the name alone, in violet.
    logo_path: Mapped[str | None] = mapped_column(Text)
    brand_color: Mapped[str | None] = mapped_column(Text)

    created_at: Mapped[datetime] = mapped_column(server_default=func.now())

    # Relationships
    user_roles: Mapped[list["UserRole"]] = relationship(back_populates="carrier")
    drivers: Mapped[list["Driver"]] = relationship(back_populates="carrier")
    trucks: Mapped[list["Truck"]] = relationship(back_populates="carrier")
    loads: Mapped[list["Load"]] = relationship(back_populates="carrier")
    brokers: Mapped[list["Broker"]] = relationship(back_populates="carrier")
    email_threads: Mapped[list["EmailThread"]] = relationship(back_populates="carrier")
    documents: Mapped[list["Document"]] = relationship(back_populates="carrier")
    invoices: Mapped[list["Invoice"]] = relationship(back_populates="carrier")
    webhook_subscriptions: Mapped[list["WebhookSubscription"]] = relationship(
        back_populates="carrier"
    )


# =========================================================================== #
# Fleet                                                                        #
# =========================================================================== #


class Driver(Base):
    __tablename__ = "drivers"
    __table_args__ = (
        CheckConstraint(
            "status IN ('available','on_load','off_duty')", name="ck_driver_status"
        ),
        CheckConstraint(
            "preferred_language IN ('en','es')", name="ck_driver_language"
        ),
        CheckConstraint(
            "eld_provider IN ('motive','samsara','omnitracs','platform_science','ezlogz','other')",
            name="ck_driver_eld_provider",
        ),
        CheckConstraint(
            "pay_type IN ('dispatch_fee','percent','per_mile','salary')",
            name="ck_driver_pay_type",
        ),
        CheckConstraint("pay_rate IS NULL OR pay_rate >= 0", name="ck_driver_pay_rate"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    carrier_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("carriers.id", ondelete="CASCADE"), nullable=False
    )
    user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id")
    )
    full_name: Mapped[str] = mapped_column(Text, nullable=False)
    email: Mapped[str | None] = mapped_column(Text)
    phone: Mapped[str] = mapped_column(Text, nullable=False)
    cdl_number: Mapped[str | None] = mapped_column(Text)
    cdl_state: Mapped[str | None] = mapped_column(Text)
    cdl_expiry: Mapped[date | None] = mapped_column(Date)
    preferred_language: Mapped[str] = mapped_column(Text, server_default="en")
    eld_provider: Mapped[str | None] = mapped_column(Text)
    eld_driver_id: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text, server_default="available")
    commission_rate: Mapped[Decimal | None] = mapped_column(Numeric(5, 2))  # e.g. 7.00 = 7%
    # How the driver is paid (migration 0043). dispatch_fee: load pay minus
    # commission_rate. percent: pay_rate percent of load pay. per_mile: pay_rate
    # dollars a loaded mile. salary: pay_rate dollars a week. fuel_from_pay: does
    # fleet-card fuel come out of their pay (None = yes only for dispatch_fee).
    pay_type: Mapped[str] = mapped_column(
        Text, server_default="dispatch_fee", default="dispatch_fee"
    )
    pay_rate: Mapped[Decimal | None] = mapped_column(Numeric(10, 4))
    fuel_from_pay: Mapped[bool | None] = mapped_column(Boolean)
    # Masked taxpayer ID for pay statements — type + last four digits only (migration 0030).
    tax_id_type: Mapped[str | None] = mapped_column(Text)
    tax_id_last4: Mapped[str | None] = mapped_column(Text)

    # SMS consent (Phase 6 trust hardening)
    sms_consent_at: Mapped[datetime | None] = mapped_column()
    sms_consent_language: Mapped[str | None] = mapped_column(Text)
    sms_opted_out: Mapped[bool] = mapped_column(Boolean, server_default="false")
    sms_opted_out_at: Mapped[datetime | None] = mapped_column()

    # Fleet management (migration 0035). Removing a driver archives the row so
    # their loads, pay and fuel history stay intact; archived drivers can't sign in.
    archived_at: Mapped[datetime | None] = mapped_column()
    archived_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL")
    )
    medical_card_expiry: Mapped[date | None] = mapped_column(Date)
    notes: Mapped[str | None] = mapped_column(Text)

    created_at: Mapped[datetime] = mapped_column(server_default=func.now())

    carrier: Mapped["Carrier"] = relationship(back_populates="drivers")
    user: Mapped["User | None"] = relationship(foreign_keys=[user_id])
    locations: Mapped[list["DriverLocation"]] = relationship(back_populates="driver")
    current_location: Mapped["DriverCurrentLocation | None"] = relationship(
        back_populates="driver"
    )
    eld_events: Mapped[list["EldEvent"]] = relationship(back_populates="driver")


class Truck(Base):
    __tablename__ = "trucks"
    __table_args__ = (
        CheckConstraint(
            "trailer_type IN ('dry_van','reefer','flatbed','step_deck','other')",
            name="ck_truck_trailer_type",
        ),
        CheckConstraint(
            "eld_provider IN ('motive','samsara','omnitracs','platform_science','ezlogz','other')",
            name="ck_truck_eld_provider",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    carrier_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("carriers.id", ondelete="CASCADE"), nullable=False
    )
    unit_number: Mapped[str] = mapped_column(Text, nullable=False)
    vin: Mapped[str | None] = mapped_column(Text)
    plate: Mapped[str | None] = mapped_column(Text)
    plate_state: Mapped[str | None] = mapped_column(Text)
    trailer_tag: Mapped[str | None] = mapped_column(Text)
    trailer_type: Mapped[str | None] = mapped_column(Text)
    year: Mapped[int | None] = mapped_column(Integer)
    make: Mapped[str | None] = mapped_column(Text)
    model: Mapped[str | None] = mapped_column(Text)
    gross_weight_lbs: Mapped[int | None] = mapped_column(Integer)
    eld_provider: Mapped[str | None] = mapped_column(Text)
    eld_device_id: Mapped[str | None] = mapped_column(Text)
    eld_serial: Mapped[str | None] = mapped_column(Text)
    current_driver_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("drivers.id")
    )
    # Fleet management (migration 0035)
    archived_at: Mapped[datetime | None] = mapped_column()
    registration_expiry: Mapped[date | None] = mapped_column(Date)
    inspection_due: Mapped[date | None] = mapped_column(Date)
    notes: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())

    carrier: Mapped["Carrier"] = relationship(back_populates="trucks")
    current_driver: Mapped["Driver | None"] = relationship(foreign_keys=[current_driver_id])
    eld_events: Mapped[list["EldEvent"]] = relationship(back_populates="truck")


class Trailer(Base):
    """A trailer, hooked to a truck or parked (migration 0035)."""

    __tablename__ = "trailers"
    __table_args__ = (
        CheckConstraint(
            "trailer_type IN ('dry_van','reefer','flatbed','step_deck','other')",
            name="ck_trailer_type",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    carrier_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("carriers.id", ondelete="CASCADE"), nullable=False
    )
    unit_number: Mapped[str] = mapped_column(Text, nullable=False)
    trailer_type: Mapped[str | None] = mapped_column(Text)
    length_ft: Mapped[int | None] = mapped_column(Integer)
    vin: Mapped[str | None] = mapped_column(Text)
    plate: Mapped[str | None] = mapped_column(Text)
    plate_state: Mapped[str | None] = mapped_column(Text)
    year: Mapped[int | None] = mapped_column(Integer)
    make: Mapped[str | None] = mapped_column(Text)
    registration_expiry: Mapped[date | None] = mapped_column(Date)
    inspection_due: Mapped[date | None] = mapped_column(Date)
    current_truck_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("trucks.id", ondelete="SET NULL")
    )
    notes: Mapped[str | None] = mapped_column(Text)
    archived_at: Mapped[datetime | None] = mapped_column()
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())

    current_truck: Mapped["Truck | None"] = relationship(foreign_keys=[current_truck_id])


# =========================================================================== #
# Brokers                                                                      #
# =========================================================================== #


class Broker(Base):
    __tablename__ = "brokers"
    __table_args__ = (
        UniqueConstraint("carrier_id", "mc_number", name="uq_broker_carrier_mc"),
        CheckConstraint(
            "verification_status IN ('verified','pending','blocked')",
            name="ck_broker_verification_status",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    carrier_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("carriers.id", ondelete="CASCADE"), nullable=False
    )
    company_name: Mapped[str] = mapped_column(Text, nullable=False)
    mc_number: Mapped[str | None] = mapped_column(Text)
    dot_number: Mapped[str | None] = mapped_column(Text)
    scac_code: Mapped[str | None] = mapped_column(Text)
    credit_score: Mapped[int | None] = mapped_column(Integer)
    payment_terms: Mapped[int | None] = mapped_column(Integer)
    factoring_required: Mapped[bool] = mapped_column(Boolean, server_default="false")
    is_preferred: Mapped[bool] = mapped_column(Boolean, server_default="false")
    is_blocked: Mapped[bool] = mapped_column(Boolean, server_default="false")
    block_reason: Mapped[str | None] = mapped_column(Text)
    notes: Mapped[str | None] = mapped_column(Text)

    # Sender verification (Phase 1 trust hardening)
    domains: Mapped[list[str] | None] = mapped_column(ARRAY(Text))
    verification_status: Mapped[str] = mapped_column(Text, server_default="pending")
    verified_at: Mapped[datetime | None] = mapped_column()
    verified_by: Mapped[str | None] = mapped_column(Text)

    # Contact and billing (0038)
    contact_name: Mapped[str | None] = mapped_column(Text)
    email: Mapped[str | None] = mapped_column(Text)
    phone: Mapped[str | None] = mapped_column(Text)
    billing_email: Mapped[str | None] = mapped_column(Text)
    billing_address: Mapped[str | None] = mapped_column(Text)
    # Last FMCSA check (0038): verdict, when, and what FMCSA returned.
    fmcsa_status: Mapped[str | None] = mapped_column(Text)
    fmcsa_checked_at: Mapped[datetime | None] = mapped_column()
    fmcsa_data: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    updated_at: Mapped[datetime | None] = mapped_column()

    created_at: Mapped[datetime] = mapped_column(server_default=func.now())

    carrier: Mapped["Carrier"] = relationship(back_populates="brokers")
    contacts: Mapped[list["BrokerContact"]] = relationship(back_populates="broker")
    loads: Mapped[list["Load"]] = relationship(back_populates="broker")


class BrokerContact(Base):
    __tablename__ = "broker_contacts"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    broker_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("brokers.id", ondelete="CASCADE"), nullable=False
    )
    carrier_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("carriers.id", ondelete="CASCADE"), nullable=False
    )
    full_name: Mapped[str | None] = mapped_column(Text)
    email: Mapped[str | None] = mapped_column(Text)
    phone: Mapped[str | None] = mapped_column(Text)
    is_primary: Mapped[bool] = mapped_column(Boolean, server_default="false")
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())

    broker: Mapped["Broker"] = relationship(back_populates="contacts")


# =========================================================================== #
# Loads                                                                        #
# =========================================================================== #


class Load(Base):
    __tablename__ = "loads"
    __table_args__ = (
        CheckConstraint(
            "status IN ('offered','booked','dispatched','at_pickup','picked_up',"
            "'in_transit','at_delivery','delivered','cancelled')",
            name="ck_load_status",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    carrier_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("carriers.id", ondelete="CASCADE"), nullable=False
    )
    broker_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("brokers.id")
    )
    lane_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("lanes.id")
    )
    broker_name: Mapped[str | None] = mapped_column(Text)   # kept for quick display
    broker_email: Mapped[str | None] = mapped_column(Text)
    load_number: Mapped[str | None] = mapped_column(Text)
    pickup_location: Mapped[str | None] = mapped_column(Text)
    pickup_time: Mapped[datetime | None] = mapped_column()
    delivery_location: Mapped[str | None] = mapped_column(Text)
    delivery_time: Mapped[datetime | None] = mapped_column()
    rate: Mapped[Decimal | None] = mapped_column(Numeric(10, 2))
    commodity: Mapped[str | None] = mapped_column(Text)
    weight_lbs: Mapped[int | None] = mapped_column(Integer)
    equipment_type: Mapped[str | None] = mapped_column(Text)   # dry_van, reefer, flatbed…
    miles: Mapped[int | None] = mapped_column(Integer)
    pickup_number: Mapped[str | None] = mapped_column(Text)    # broker PU reference
    delivery_number: Mapped[str | None] = mapped_column(Text)  # broker DEL reference
    temperature_f: Mapped[int | None] = mapped_column(Integer)  # reefer set-point
    driver_instructions: Mapped[str | None] = mapped_column(Text)
    special_requirements: Mapped[str | None] = mapped_column(Text)
    assigned_driver_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("drivers.id")
    )
    assigned_truck_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("trucks.id")
    )
    status: Mapped[str] = mapped_column(Text, server_default="offered")
    # Office user who booked/dispatched it — the basis for dispatcher commission.
    dispatched_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL")
    )
    # Accessorial charges (migration 0036). Detention is worked out from the
    # stops' arrival and departure times unless detention_amount is typed in.
    detention_rate: Mapped[Decimal | None] = mapped_column(Numeric(10, 2))
    detention_free_hours: Mapped[Decimal | None] = mapped_column(Numeric(5, 2))
    detention_amount: Mapped[Decimal | None] = mapped_column(Numeric(10, 2))
    lumper_amount: Mapped[Decimal | None] = mapped_column(Numeric(10, 2))
    lumper_paid_by: Mapped[str | None] = mapped_column(Text)  # driver|carrier|broker|shipper
    tonu_amount: Mapped[Decimal | None] = mapped_column(Numeric(10, 2))
    cancelled_at: Mapped[datetime | None] = mapped_column()
    cancel_reason: Mapped[str | None] = mapped_column(Text)
    cancelled_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL")
    )
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        server_default=func.now(), onupdate=func.now()
    )

    carrier: Mapped["Carrier"] = relationship(back_populates="loads")
    broker: Mapped["Broker | None"] = relationship(back_populates="loads")
    lane: Mapped["Lane | None"] = relationship(back_populates="loads")
    assigned_driver: Mapped["Driver | None"] = relationship(
        foreign_keys=[assigned_driver_id]
    )
    assigned_truck: Mapped["Truck | None"] = relationship(foreign_keys=[assigned_truck_id])
    invoices: Mapped[list["Invoice"]] = relationship(back_populates="load")
    rate_confirmations: Mapped[list["RateConfirmation"]] = relationship(back_populates="load")
    documents: Mapped[list["LoadDocument"]] = relationship(back_populates="load", cascade="all, delete-orphan")
    stops: Mapped[list["LoadStop"]] = relationship(
        back_populates="load", cascade="all, delete-orphan", order_by="LoadStop.seq"
    )


class LoadStop(Base):
    """One pickup or delivery of a load, in order (migration 0036)."""

    __tablename__ = "load_stops"
    __table_args__ = (
        CheckConstraint("kind IN ('pickup','delivery')", name="ck_load_stop_kind"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    carrier_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("carriers.id", ondelete="CASCADE"), nullable=False
    )
    load_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("loads.id", ondelete="CASCADE"), nullable=False
    )
    seq: Mapped[int] = mapped_column(Integer, nullable=False)
    kind: Mapped[str] = mapped_column(Text, nullable=False)
    location: Mapped[str] = mapped_column(Text, nullable=False)
    appt_start: Mapped[datetime | None] = mapped_column()
    appt_end: Mapped[datetime | None] = mapped_column()
    reference: Mapped[str | None] = mapped_column(Text)
    contact_phone: Mapped[str | None] = mapped_column(Text)
    notes: Mapped[str | None] = mapped_column(Text)
    arrived_at: Mapped[datetime | None] = mapped_column()
    departed_at: Mapped[datetime | None] = mapped_column()
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())

    load: Mapped["Load"] = relationship(back_populates="stops")


class LoadDocument(Base):
    __tablename__ = "load_documents"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    carrier_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("carriers.id", ondelete="CASCADE"))
    load_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("loads.id", ondelete="CASCADE"))
    file_name: Mapped[str] = mapped_column(Text)
    storage_path: Mapped[str] = mapped_column(Text)
    content_type: Mapped[str | None] = mapped_column(Text)
    file_size_bytes: Mapped[int | None] = mapped_column(Integer)
    uploaded_by_user_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())

    load: Mapped["Load"] = relationship(back_populates="documents")


# =========================================================================== #
# Lanes & Rate Intelligence                                                    #
# =========================================================================== #


class Lane(Base):
    __tablename__ = "lanes"
    __table_args__ = (
        UniqueConstraint(
            "origin_city", "origin_state", "dest_city", "dest_state", name="uq_lane"
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    origin_city: Mapped[str] = mapped_column(Text, nullable=False)
    origin_state: Mapped[str] = mapped_column(Text, nullable=False)
    dest_city: Mapped[str] = mapped_column(Text, nullable=False)
    dest_state: Mapped[str] = mapped_column(Text, nullable=False)
    distance_miles: Mapped[float | None] = mapped_column(Float)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())

    rates: Mapped[list["LaneRate"]] = relationship(back_populates="lane")
    loads: Mapped[list["Load"]] = relationship(back_populates="lane")


class LaneRate(Base):
    __tablename__ = "lane_rates"
    __table_args__ = (
        CheckConstraint(
            "trailer_type IN ('dry_van','reefer','flatbed','step_deck','other')",
            name="ck_lane_rate_trailer",
        ),
        CheckConstraint(
            "source IN ('dat','greenscreens','truckstop','manual','historical')",
            name="ck_lane_rate_source",
        ),
        Index("idx_lane_rates_lane_time", "lane_id", "recorded_at"),
        Index("idx_lane_rates_carrier", "carrier_id", "recorded_at"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    lane_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("lanes.id", ondelete="CASCADE"), nullable=False
    )
    carrier_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("carriers.id", ondelete="CASCADE")
    )
    rate_per_mile: Mapped[Decimal | None] = mapped_column(Numeric(6, 3))
    flat_rate: Mapped[Decimal | None] = mapped_column(Numeric(10, 2))
    trailer_type: Mapped[str | None] = mapped_column(Text)
    source: Mapped[str | None] = mapped_column(Text)
    recorded_at: Mapped[datetime] = mapped_column(server_default=func.now())

    lane: Mapped["Lane"] = relationship(back_populates="rates")


class RateConfirmation(Base):
    __tablename__ = "rate_confirmations"
    __table_args__ = (
        CheckConstraint(
            "status IN ('received','verified','disputed','accepted','void')",
            name="ck_rate_con_status",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    carrier_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("carriers.id", ondelete="CASCADE"), nullable=False
    )
    load_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("loads.id"))
    broker_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("brokers.id"))
    # Null when the reader could not read a total from the PDF (0040).
    agreed_rate: Mapped[Decimal | None] = mapped_column(Numeric(10, 2))
    rate_per_mile: Mapped[Decimal | None] = mapped_column(Numeric(6, 3))
    fuel_surcharge: Mapped[Decimal | None] = mapped_column(Numeric(10, 2))
    detention_per_hr: Mapped[Decimal | None] = mapped_column(Numeric(8, 2))
    lumper_reimbursable: Mapped[bool] = mapped_column(Boolean, server_default="false")
    tonu_amount: Mapped[Decimal | None] = mapped_column(Numeric(10, 2))
    document_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("documents.id"))
    status: Mapped[str] = mapped_column(Text, server_default="received")
    received_at: Mapped[datetime | None] = mapped_column()
    accepted_at: Mapped[datetime | None] = mapped_column()
    accepted_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    # Read from the inbox (0040): where the PDF came from, what it says and how
    # it differs from the offer the carrier agreed to.
    email_thread_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("email_threads.id", ondelete="SET NULL")
    )
    source_message_id: Mapped[str | None] = mapped_column(Text)
    file_name: Mapped[str | None] = mapped_column(Text)
    storage_path: Mapped[str | None] = mapped_column(Text)
    file_sha256: Mapped[str | None] = mapped_column(Text)
    load_number: Mapped[str | None] = mapped_column(Text)
    extracted: Mapped[dict | None] = mapped_column(JSONB)
    differences: Mapped[list | None] = mapped_column(JSONB)
    approval_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("approval_queue.id", ondelete="SET NULL")
    )
    dispute_reason: Mapped[str | None] = mapped_column(Text)

    load: Mapped["Load | None"] = relationship(back_populates="rate_confirmations")


# =========================================================================== #
# Financial                                                                    #
# =========================================================================== #


class Invoice(Base):
    __tablename__ = "invoices"
    __table_args__ = (
        CheckConstraint(
            "status IN ('draft','submitted','factored','paid','disputed','void')",
            name="ck_invoice_status",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    carrier_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("carriers.id", ondelete="CASCADE"), nullable=False
    )
    load_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("loads.id"), nullable=False
    )
    invoice_number: Mapped[str | None] = mapped_column(Text)
    amount: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    fuel_surcharge: Mapped[Decimal | None] = mapped_column(Numeric(10, 2))
    detention_amount: Mapped[Decimal | None] = mapped_column(Numeric(10, 2))
    factoring_company: Mapped[str | None] = mapped_column(Text)
    factoring_fee_pct: Mapped[Decimal | None] = mapped_column(Numeric(5, 3))
    net_amount: Mapped[Decimal | None] = mapped_column(Numeric(10, 2))
    status: Mapped[str] = mapped_column(Text, server_default="draft")
    submitted_at: Mapped[datetime | None] = mapped_column()
    due_at: Mapped[datetime | None] = mapped_column()
    paid_at: Mapped[datetime | None] = mapped_column()
    quickbooks_id: Mapped[str | None] = mapped_column(Text)
    # The payment recorded in QuickBooks for this invoice (migration 0044).
    quickbooks_payment_id: Mapped[str | None] = mapped_column(Text)
    # Billing (migration 0037). `amount` is the linehaul.
    lumper_amount: Mapped[Decimal | None] = mapped_column(Numeric(10, 2))
    tonu_amount: Mapped[Decimal | None] = mapped_column(Numeric(10, 2))
    other_amount: Mapped[Decimal | None] = mapped_column(Numeric(10, 2))
    other_label: Mapped[str | None] = mapped_column(Text)
    detention_detail: Mapped[str | None] = mapped_column(Text)
    total_amount: Mapped[Decimal | None] = mapped_column(Numeric(10, 2))
    bill_to_name: Mapped[str | None] = mapped_column(Text)
    bill_to_email: Mapped[str | None] = mapped_column(Text)
    bill_to_address: Mapped[str | None] = mapped_column(Text)
    reference: Mapped[str | None] = mapped_column(Text)
    notes: Mapped[str | None] = mapped_column(Text)
    terms_days: Mapped[int | None] = mapped_column(Integer)
    sent_to: Mapped[str | None] = mapped_column(Text)
    factored_at: Mapped[datetime | None] = mapped_column()
    paid_amount: Mapped[Decimal | None] = mapped_column(Numeric(10, 2))
    disputed_reason: Mapped[str | None] = mapped_column(Text)
    void_reason: Mapped[str | None] = mapped_column(Text)
    voided_at: Mapped[datetime | None] = mapped_column()
    updated_at: Mapped[datetime | None] = mapped_column()
    created_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL")
    )
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())

    carrier: Mapped["Carrier"] = relationship(back_populates="invoices")
    load: Mapped["Load"] = relationship(back_populates="invoices")


class InvoiceFollowup(Base):
    """A payment follow-up drafted for an overdue invoice (migration 0042).

    Drafted by the daily job, never sent on its own: someone in the office
    reads it, edits it if they like, and sends it or skips it.
    """

    __tablename__ = "invoice_followups"
    __table_args__ = (
        CheckConstraint("status IN ('pending','sent','skipped')", name="ck_invoice_followup_status"),
        CheckConstraint("step IN (1,2,3)", name="ck_invoice_followup_step"),
        UniqueConstraint("invoice_id", "step", name="uq_invoice_followup_step"),
        Index("idx_invoice_followups_carrier", "carrier_id", "status"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    carrier_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("carriers.id", ondelete="CASCADE"), nullable=False
    )
    invoice_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("invoices.id", ondelete="CASCADE"), nullable=False
    )
    step: Mapped[int] = mapped_column(Integer, nullable=False)
    status: Mapped[str] = mapped_column(Text, server_default="pending", nullable=False)
    to_email: Mapped[str | None] = mapped_column(Text)
    subject: Mapped[str] = mapped_column(Text, nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False)
    days_overdue: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    decided_at: Mapped[datetime | None] = mapped_column()
    decided_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL")
    )
    message_id: Mapped[str | None] = mapped_column(Text)


class FuelTransaction(Base):
    __tablename__ = "fuel_transactions"
    __table_args__ = (
        CheckConstraint(
            "card_provider IN ('efs','comdata','wex','fleet_one','other')",
            name="ck_fuel_card_provider",
        ),
        CheckConstraint(
            "fuel_type IN ('diesel','def','gasoline','reefer')", name="ck_fuel_type"
        ),
        Index("idx_fuel_carrier_time", "carrier_id", "transacted_at"),
        Index("idx_fuel_truck_time", "truck_id", "transacted_at"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    carrier_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("carriers.id", ondelete="CASCADE"), nullable=False
    )
    truck_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("trucks.id"))
    driver_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("drivers.id"))
    card_provider: Mapped[str | None] = mapped_column(Text)
    external_txn_id: Mapped[str | None] = mapped_column(Text, unique=True)
    amount: Mapped[Decimal | None] = mapped_column(Numeric(10, 2))
    gallons: Mapped[Decimal | None] = mapped_column(Numeric(8, 3))
    price_per_gallon: Mapped[Decimal | None] = mapped_column(Numeric(6, 4))
    fuel_type: Mapped[str | None] = mapped_column(Text)
    location_name: Mapped[str | None] = mapped_column(Text)
    location_city: Mapped[str | None] = mapped_column(Text)
    location_state: Mapped[str | None] = mapped_column(Text)
    lat: Mapped[float | None] = mapped_column(Double)
    lng: Mapped[float | None] = mapped_column(Double)
    odometer_miles: Mapped[Decimal | None] = mapped_column(Numeric(8, 1))
    fleet_card: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="false")
    receipt_path: Mapped[str | None] = mapped_column(Text)
    transacted_at: Mapped[datetime | None] = mapped_column()
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


# =========================================================================== #
# Location / Telemetry                                                         #
# =========================================================================== #


class DriverLocation(Base):
    """High-volume append-only history table. Partition by recorded_at in production."""

    __tablename__ = "driver_locations"
    __table_args__ = (
        CheckConstraint(
            "load_status IN ('empty','loaded','at_pickup','at_delivery')",
            name="ck_dl_load_status",
        ),
        CheckConstraint(
            "source IN ('pwa','sms','manual','eld')", name="ck_dl_source"
        ),
        Index("idx_driver_locations_driver_time", "driver_id", "recorded_at"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    driver_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("drivers.id", ondelete="CASCADE"), nullable=False
    )
    lat: Mapped[float] = mapped_column(Double, nullable=False)
    lng: Mapped[float] = mapped_column(Double, nullable=False)
    heading: Mapped[float | None] = mapped_column(Float)
    speed_mph: Mapped[float | None] = mapped_column(Float)
    load_status: Mapped[str | None] = mapped_column(Text)
    source: Mapped[str] = mapped_column(Text, nullable=False)
    recorded_at: Mapped[datetime] = mapped_column(server_default=func.now())

    driver: Mapped["Driver"] = relationship(back_populates="locations")


class DriverCurrentLocation(Base):
    """Single-row-per-driver. Use for real-time queries — never scan driver_locations."""

    __tablename__ = "driver_current_location"
    __table_args__ = (
        CheckConstraint(
            "load_status IN ('empty','loaded','at_pickup','at_delivery')",
            name="ck_dcl_load_status",
        ),
        CheckConstraint(
            "source IN ('pwa','sms','manual','eld')", name="ck_dcl_source"
        ),
        Index("idx_dcl_carrier", "carrier_id"),
    )

    driver_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("drivers.id", ondelete="CASCADE"), primary_key=True
    )
    carrier_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("carriers.id", ondelete="CASCADE"), nullable=False
    )
    lat: Mapped[float] = mapped_column(Double, nullable=False)
    lng: Mapped[float] = mapped_column(Double, nullable=False)
    heading: Mapped[float | None] = mapped_column(Float)
    speed_mph: Mapped[float | None] = mapped_column(Float)
    load_status: Mapped[str | None] = mapped_column(Text)
    source: Mapped[str] = mapped_column(Text, nullable=False)
    recorded_at: Mapped[datetime] = mapped_column(nullable=False)
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now())

    driver: Mapped["Driver"] = relationship(back_populates="current_location")


# =========================================================================== #
# ELD Events                                                                   #
# =========================================================================== #


class EldEvent(Base):
    __tablename__ = "eld_events"
    __table_args__ = (
        CheckConstraint(
            "event_type IN ('duty_status','driving','on_duty','sleeper','off_duty',"
            "'pc','ym','login','logout','malfunction','dvir','cycle_reset')",
            name="ck_eld_event_type",
        ),
        CheckConstraint(
            "eld_provider IN ('motive','samsara','keeptruckin','omnitracs',"
            "'platform_science','ezlogz','geotab','other')",
            name="ck_eld_provider",
        ),
        Index("idx_eld_driver_time", "driver_id", "event_at"),
        Index("idx_eld_carrier_time", "carrier_id", "event_at"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    carrier_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("carriers.id", ondelete="CASCADE"), nullable=False
    )
    driver_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("drivers.id", ondelete="CASCADE"), nullable=False
    )
    truck_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("trucks.id"))
    event_type: Mapped[str] = mapped_column(Text, nullable=False)
    eld_provider: Mapped[str | None] = mapped_column(Text)
    eld_event_id: Mapped[str | None] = mapped_column(Text, unique=True)
    payload: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False)
    sequence_num: Mapped[int | None] = mapped_column(Integer)
    odometer_miles: Mapped[float | None] = mapped_column(Float)
    engine_hours: Mapped[float | None] = mapped_column(Float)
    lat: Mapped[float | None] = mapped_column(Double)
    lng: Mapped[float | None] = mapped_column(Double)
    event_at: Mapped[datetime] = mapped_column(nullable=False)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())

    driver: Mapped["Driver"] = relationship(back_populates="eld_events")
    truck: Mapped["Truck | None"] = relationship(back_populates="eld_events")


# =========================================================================== #
# Load Board Postings                                                          #
# =========================================================================== #


class LoadBoardPosting(Base):
    __tablename__ = "load_board_postings"
    __table_args__ = (
        CheckConstraint(
            "trailer_type IN ('dry_van','reefer','flatbed','step_deck','other')",
            name="ck_posting_trailer",
        ),
        CheckConstraint(
            "status IN ('active','expired','filled','cancelled')", name="ck_posting_status"
        ),
        Index("idx_postings_carrier", "carrier_id", "status"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    carrier_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("carriers.id", ondelete="CASCADE"), nullable=False
    )
    truck_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("trucks.id"), nullable=False
    )
    driver_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("drivers.id"))
    available_at: Mapped[datetime] = mapped_column(nullable=False)
    available_city: Mapped[str] = mapped_column(Text, nullable=False)
    available_state: Mapped[str] = mapped_column(Text, nullable=False)
    available_lat: Mapped[float | None] = mapped_column(Double)
    available_lng: Mapped[float | None] = mapped_column(Double)
    trailer_type: Mapped[str | None] = mapped_column(Text)
    max_weight_lbs: Mapped[int | None] = mapped_column(Integer)
    length_ft: Mapped[int | None] = mapped_column(Integer)
    dat_posting_id: Mapped[str | None] = mapped_column(Text)
    truckstop_posting_id: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text, server_default="active")
    expires_at: Mapped[datetime | None] = mapped_column()
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


# =========================================================================== #
# Documents                                                                    #
# =========================================================================== #


class Document(Base):
    __tablename__ = "documents"
    __table_args__ = (
        CheckConstraint(
            "entity_type IN ('load','driver','truck','carrier','invoice')",
            name="ck_doc_entity_type",
        ),
        CheckConstraint(
            "doc_type IN ('bol','pod','rate_con','insurance_cert','w9','cdl','ifta','lumper_receipt','other')",
            name="ck_doc_type",
        ),
        Index("idx_documents_entity", "entity_type", "entity_id"),
        Index("idx_documents_carrier", "carrier_id", "doc_type"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    carrier_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("carriers.id", ondelete="CASCADE"), nullable=False
    )
    entity_type: Mapped[str] = mapped_column(Text, nullable=False)
    entity_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    doc_type: Mapped[str] = mapped_column(Text, nullable=False)
    url: Mapped[str] = mapped_column(Text, nullable=False)
    storage_path: Mapped[str | None] = mapped_column(Text)
    filename: Mapped[str | None] = mapped_column(Text)
    file_size_bytes: Mapped[int | None] = mapped_column(Integer)
    uploaded_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"))
    signed_at: Mapped[datetime | None] = mapped_column()
    expires_at: Mapped[datetime | None] = mapped_column()
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())

    carrier: Mapped["Carrier"] = relationship(back_populates="documents")


# =========================================================================== #
# Email & Approvals                                                            #
# =========================================================================== #


class EmailThread(Base):
    __tablename__ = "email_threads"
    __table_args__ = (
        CheckConstraint(
            "intent IN ('info_request','load_offer','rate_con','rate_confirmation',"
            "'check_call','document_request','other')",
            name="ck_thread_intent",
        ),
        CheckConstraint(
            "status IN ('classifying','auto_replied','awaiting_approval','approved',"
            "'sent','escalated','ignored')",
            name="ck_thread_status",
        ),
        # A provider's thread id is unique within one mailbox, not across carriers (0045).
        UniqueConstraint(
            "carrier_id", "provider_thread_id", name="uq_email_threads_carrier_thread"
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    carrier_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("carriers.id", ondelete="CASCADE"), nullable=False
    )
    provider_thread_id: Mapped[str] = mapped_column(Text, nullable=False)
    broker_email: Mapped[str | None] = mapped_column(Text)
    subject: Mapped[str | None] = mapped_column(Text)
    intent: Mapped[str | None] = mapped_column(Text)
    classifier_confidence: Mapped[float | None] = mapped_column(Float)
    status: Mapped[str | None] = mapped_column(Text)
    last_message_at: Mapped[datetime | None] = mapped_column()
    # Fraud warnings found on this thread's emails (0041, services/fraud_shield.py).
    risk_flags: Mapped[list[dict[str, Any]] | None] = mapped_column(JSONB)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())

    carrier: Mapped["Carrier"] = relationship(back_populates="email_threads")
    messages: Mapped[list["EmailMessage"]] = relationship(back_populates="thread")
    approvals: Mapped[list["ApprovalQueue"]] = relationship(back_populates="thread")


class EmailMessage(Base):
    __tablename__ = "email_messages"
    __table_args__ = (
        CheckConstraint(
            "direction IN ('inbound','outbound')", name="ck_msg_direction"
        ),
        CheckConstraint(
            "processing_status IN ('received','classified','replied','queued','done','failed')",
            name="ck_msg_processing_status",
        ),
        # Unique within its thread, which belongs to one carrier (0045). Two
        # carriers' mailboxes can hold the same provider message id.
        UniqueConstraint("thread_id", "gmail_message_id", name="uq_email_messages_thread_msg"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    thread_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("email_threads.id", ondelete="CASCADE"), nullable=False
    )
    gmail_message_id: Mapped[str | None] = mapped_column(Text)
    direction: Mapped[str | None] = mapped_column(Text)
    from_addr: Mapped[str | None] = mapped_column(Text)
    to_addr: Mapped[str | None] = mapped_column(Text)
    subject: Mapped[str | None] = mapped_column(Text)
    body_text: Mapped[str | None] = mapped_column(Text)
    body_html: Mapped[str | None] = mapped_column(Text)
    sent_at: Mapped[datetime | None] = mapped_column()

    # Phase 4: Processing state machine for idempotent ingestion
    processing_status: Mapped[str] = mapped_column(Text, server_default="received")
    processing_attempts: Mapped[int] = mapped_column(Integer, server_default="0")
    processing_error: Mapped[str | None] = mapped_column(Text)

    thread: Mapped["EmailThread"] = relationship(back_populates="messages")


class ApprovalQueue(Base):
    __tablename__ = "approval_queue"
    __table_args__ = (
        CheckConstraint(
            "decision IN ('approve','edit','reject')", name="ck_approval_decision"
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    thread_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("email_threads.id", ondelete="CASCADE"), nullable=False
    )
    draft_reply: Mapped[str] = mapped_column(Text, nullable=False)
    action_summary: Mapped[str | None] = mapped_column(Text)
    context_json: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    decided_at: Mapped[datetime | None] = mapped_column()
    decided_by: Mapped[str | None] = mapped_column(Text)
    decision: Mapped[str | None] = mapped_column(Text)

    thread: Mapped["EmailThread"] = relationship(back_populates="approvals")


class FailedEmail(Base):
    """Phase 4 trust hardening — dead-letter queue for pipeline failures."""

    __tablename__ = "failed_emails"
    __table_args__ = (
        Index("idx_failed_emails_carrier", "carrier_id", "resolved"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    carrier_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("carriers.id", ondelete="CASCADE"), nullable=False
    )
    thread_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("email_threads.id", ondelete="SET NULL")
    )
    message_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("email_messages.id", ondelete="SET NULL")
    )
    provider_message_id: Mapped[str | None] = mapped_column(Text)
    error_message: Mapped[str | None] = mapped_column(Text)
    error_type: Mapped[str | None] = mapped_column(Text)
    attempts: Mapped[int] = mapped_column(Integer, server_default="1")
    resolved: Mapped[bool] = mapped_column(Boolean, server_default="false")
    resolved_at: Mapped[datetime | None] = mapped_column()
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


# =========================================================================== #
# Notifications                                                                #
# =========================================================================== #


class NotificationSetting(Base):
    __tablename__ = "notification_settings"
    __table_args__ = (
        CheckConstraint(
            "channel IN ('email','sms','push','slack','webhook')", name="ck_notif_channel"
        ),
        UniqueConstraint(
            "carrier_id", "user_id", "event_type", "channel", name="uq_notif_setting"
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    carrier_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("carriers.id", ondelete="CASCADE"), nullable=False
    )
    user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE")
    )
    event_type: Mapped[str] = mapped_column(Text, nullable=False)
    channel: Mapped[str] = mapped_column(Text, nullable=False)
    enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="true")
    config: Mapped[dict[str, Any] | None] = mapped_column(JSONB)


class NotificationLog(Base):
    __tablename__ = "notification_log"
    __table_args__ = (
        CheckConstraint(
            "status IN ('sent','failed','bounced','delivered')", name="ck_notif_status"
        ),
        Index("idx_notif_log_carrier", "carrier_id", "sent_at"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    carrier_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("carriers.id", ondelete="CASCADE"), nullable=False
    )
    user_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"))
    event_type: Mapped[str] = mapped_column(Text, nullable=False)
    channel: Mapped[str] = mapped_column(Text, nullable=False)
    recipient: Mapped[str | None] = mapped_column(Text)
    payload: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    status: Mapped[str | None] = mapped_column(Text)
    provider_id: Mapped[str | None] = mapped_column(Text)
    sent_at: Mapped[datetime] = mapped_column(server_default=func.now())
    delivered_at: Mapped[datetime | None] = mapped_column()


class DeviceToken(Base):
    """Expo push token registered by a native app install.

    One row per device token. Either user_id (operator/dispatcher app) or
    driver_id (driver app) is set, depending on which app registered it.
    Scoped by carrier_id like every tenant-owned table.
    """

    __tablename__ = "device_tokens"
    __table_args__ = (
        CheckConstraint("role IN ('operator','driver')", name="ck_device_token_role"),
        CheckConstraint(
            "platform IN ('ios','android','web')", name="ck_device_token_platform"
        ),
        Index("idx_device_token_carrier", "carrier_id"),
        Index("idx_device_token_driver", "driver_id"),
        Index("idx_device_token_user", "user_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    carrier_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("carriers.id", ondelete="CASCADE"), nullable=False
    )
    user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE")
    )
    driver_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("drivers.id", ondelete="CASCADE")
    )
    token: Mapped[str] = mapped_column(Text, nullable=False, unique=True)
    platform: Mapped[str | None] = mapped_column(Text)
    role: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now(), onupdate=func.now())
    last_used_at: Mapped[datetime | None] = mapped_column()


# =========================================================================== #
# Webhooks                                                                     #
# =========================================================================== #


class WebhookSubscription(Base):
    __tablename__ = "webhook_subscriptions"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    carrier_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("carriers.id", ondelete="CASCADE"), nullable=False
    )
    url: Mapped[str] = mapped_column(Text, nullable=False)
    secret: Mapped[str] = mapped_column(Text, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="true")
    description: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())

    carrier: Mapped["Carrier"] = relationship(back_populates="webhook_subscriptions")
    deliveries: Mapped[list["WebhookDelivery"]] = relationship(back_populates="subscription")


class WebhookDelivery(Base):
    __tablename__ = "webhook_deliveries"
    __table_args__ = (
        Index("idx_webhook_del_sub", "subscription_id", "created_at"),
        Index("idx_webhook_del_retry", "next_retry_at"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    subscription_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("webhook_subscriptions.id", ondelete="CASCADE"),
        nullable=False,
    )
    carrier_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("carriers.id", ondelete="CASCADE"), nullable=False
    )
    event_type: Mapped[str] = mapped_column(Text, nullable=False)
    payload: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False)
    attempt_count: Mapped[int] = mapped_column(Integer, nullable=False, server_default="1")
    last_http_status: Mapped[int | None] = mapped_column(Integer)
    last_response_body: Mapped[str | None] = mapped_column(Text)
    succeeded_at: Mapped[datetime | None] = mapped_column()
    next_retry_at: Mapped[datetime | None] = mapped_column()
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())

    subscription: Mapped["WebhookSubscription"] = relationship(back_populates="deliveries")


# =========================================================================== #
# API Keys                                                                     #
# =========================================================================== #


class ApiKey(Base):
    __tablename__ = "api_keys"
    __table_args__ = (
        Index("idx_api_keys_carrier", "carrier_id"),
        Index("idx_api_keys_hash", "key_hash"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    carrier_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("carriers.id", ondelete="CASCADE"), nullable=False
    )
    user_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"))
    name: Mapped[str] = mapped_column(Text, nullable=False)
    key_hash: Mapped[str] = mapped_column(Text, nullable=False, unique=True)
    key_prefix: Mapped[str] = mapped_column(Text, nullable=False)
    scopes: Mapped[list[str]] = mapped_column(ARRAY(Text), nullable=False)
    last_used_at: Mapped[datetime | None] = mapped_column()
    expires_at: Mapped[datetime | None] = mapped_column()
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="true")
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


# =========================================================================== #
# Audit                                                                        #
# =========================================================================== #


class AuditLog(Base):
    __tablename__ = "audit_log"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    carrier_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    actor: Mapped[str | None] = mapped_column(Text)
    action: Mapped[str | None] = mapped_column(Text)
    entity_type: Mapped[str | None] = mapped_column(Text)
    entity_id: Mapped[str | None] = mapped_column(Text)
    log_metadata: Mapped[dict[str, Any] | None] = mapped_column("metadata", JSONB)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class StripeEvent(Base):
    """Processed Stripe webhook event ids — idempotency guard.

    Stripe delivers events at-least-once (retries on any non-2xx / timeout). We
    record each handled event id and skip duplicates so a redelivery can't extend
    a subscription twice. `event_id` is Stripe's `evt_…` id (natural PK).
    """

    __tablename__ = "stripe_events"

    event_id: Mapped[str] = mapped_column(Text, primary_key=True)
    event_type: Mapped[str | None] = mapped_column(Text)
    carrier_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class CronRun(Base):
    """One row per scheduled job per slot — the "already ran today" guard.

    The API runs its daily subscription sweep itself (ADR-0018 addendum) and the
    GitHub workflow can call the same job; whoever inserts the (job, slot) row
    first runs it, everyone else skips. Not tenant data: no carrier_id.
    """

    __tablename__ = "cron_runs"

    job: Mapped[str] = mapped_column(Text, primary_key=True)
    slot: Mapped[date] = mapped_column(Date, primary_key=True)
    source: Mapped[str | None] = mapped_column(Text)
    started_at: Mapped[datetime] = mapped_column(server_default=func.now())
    finished_at: Mapped[datetime | None] = mapped_column()
    result: Mapped[dict[str, Any] | None] = mapped_column(JSONB)


class AgentAction(Base):
    """Phase 2 trust hardening — audit trail for every AI-processed email."""

    __tablename__ = "agent_actions"
    __table_args__ = (
        CheckConstraint(
            "action IN ('auto_reply','drafted','escalated','suppressed')",
            name="ck_agent_action_type",
        ),
        Index("idx_agent_actions_carrier", "carrier_id", "created_at"),
        Index("idx_agent_actions_thread", "thread_id"),
        Index("idx_agent_actions_intent", "intent", "action"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    carrier_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("carriers.id", ondelete="CASCADE"), nullable=False
    )
    email_message_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("email_messages.id", ondelete="SET NULL")
    )
    thread_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("email_threads.id", ondelete="SET NULL")
    )
    intent: Mapped[str | None] = mapped_column(Text)
    classifier_confidence: Mapped[float | None] = mapped_column(Float)
    action: Mapped[str] = mapped_column(Text, nullable=False)
    fields_sent: Mapped[list[str] | None] = mapped_column(ARRAY(Text))
    outbound_body: Mapped[str | None] = mapped_column(Text)
    broker_verification_status: Mapped[str | None] = mapped_column(Text)
    model_version: Mapped[str | None] = mapped_column(Text)
    prompt_version: Mapped[str | None] = mapped_column(Text)
    latency_ms: Mapped[int | None] = mapped_column(Integer)
    llm_cost_usd: Mapped[float | None] = mapped_column(Float)
    trace_id: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


# =========================================================================== #
# Driver Settlements (Payroll)                                                 #
# =========================================================================== #


class DriverSettlement(Base):
    __tablename__ = "driver_settlements"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    carrier_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("carriers.id", ondelete="CASCADE"), nullable=False
    )
    driver_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("drivers.id", ondelete="SET NULL"), nullable=True
    )
    driver_name: Mapped[str] = mapped_column(Text, nullable=False)
    driver_phone: Mapped[str | None] = mapped_column(Text)
    truck_unit: Mapped[str | None] = mapped_column(Text)
    carrier_name: Mapped[str | None] = mapped_column(Text)
    period_start: Mapped[datetime] = mapped_column(nullable=False)
    period_end: Mapped[datetime] = mapped_column(nullable=False)
    # [{route, pickDate, delDate, amount}]
    loads: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, nullable=False, server_default="[]")
    # [{label, amount}]
    deductions: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, nullable=False, server_default="[]")
    gross_pay: Mapped[float] = mapped_column(nullable=False, server_default="0")
    net_pay: Mapped[float] = mapped_column(nullable=False, server_default="0")
    status: Mapped[str] = mapped_column(Text, nullable=False, server_default="'draft'")
    notes: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now(), onupdate=func.now())


class StaffPayProfile(Base):
    """How an office employee is paid. One row per person per carrier.

    Any combination of weekly salary, hourly rate and commission may be set;
    each non-null field becomes a line on the pay stub preview.
    """

    __tablename__ = "staff_pay_profiles"
    __table_args__ = (
        UniqueConstraint("carrier_id", "user_id", name="uq_staff_pay_profile"),
        CheckConstraint("worker_type IN ('1099','w2')", name="ck_staff_pay_worker_type"),
        CheckConstraint(
            "commission_scope IN ('dispatched_by','all_loads')", name="ck_staff_pay_commission_scope"
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    carrier_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("carriers.id", ondelete="CASCADE"), nullable=False
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    worker_type: Mapped[str] = mapped_column(Text, nullable=False, server_default="1099")
    weekly_salary: Mapped[Decimal | None] = mapped_column(Numeric(10, 2))
    hourly_rate: Mapped[Decimal | None] = mapped_column(Numeric(10, 2))
    commission_pct: Mapped[Decimal | None] = mapped_column(Numeric(5, 2))
    # dispatched_by: only loads this person dispatched; all_loads: every carrier load.
    commission_scope: Mapped[str] = mapped_column(Text, nullable=False, server_default="dispatched_by")
    # Masked taxpayer ID for pay statements — type + last four digits only (migration 0030).
    tax_id_type: Mapped[str | None] = mapped_column(Text)
    tax_id_last4: Mapped[str | None] = mapped_column(Text)
    notes: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now(), onupdate=func.now())


class StaffPayStub(Base):
    """One pay period's earnings for an office employee.

    `lines` holds [{kind, label, quantity, rate, amount, load_ids}]; the server
    recomputes every total from them, so gross/net are never client-supplied.
    Olink records pay — it does not withhold tax or move money.
    """

    __tablename__ = "staff_pay_stubs"
    __table_args__ = (
        CheckConstraint("status IN ('draft','finalized','paid')", name="ck_staff_pay_stub_status"),
        Index("idx_staff_pay_stub_carrier_user", "carrier_id", "user_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    carrier_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("carriers.id", ondelete="CASCADE"), nullable=False
    )
    user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL")
    )
    employee_name: Mapped[str] = mapped_column(Text, nullable=False)
    employee_email: Mapped[str | None] = mapped_column(Text)
    # Role label at the time of the stub ("Dispatcher"); NULL on stubs before 0029.
    position: Mapped[str | None] = mapped_column(Text)
    worker_type: Mapped[str] = mapped_column(Text, nullable=False, server_default="1099")
    period_start: Mapped[date] = mapped_column(Date, nullable=False)
    period_end: Mapped[date] = mapped_column(Date, nullable=False)
    lines: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, nullable=False, server_default="[]")
    gross_pay: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False, server_default="0")
    deductions_total: Mapped[Decimal] = mapped_column(
        Numeric(10, 2), nullable=False, server_default="0"
    )
    net_pay: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False, server_default="0")
    status: Mapped[str] = mapped_column(Text, nullable=False, server_default="draft")
    paid_at: Mapped[datetime | None] = mapped_column()
    notes: Mapped[str | None] = mapped_column(Text)
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL")
    )
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now(), onupdate=func.now())


# =========================================================================== #
# Load Finder (AI Load Board Search)                                           #
# =========================================================================== #


class LoadSearchProfile(Base):
    __tablename__ = "load_search_profiles"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    carrier_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("carriers.id", ondelete="CASCADE"), nullable=False
    )
    name: Mapped[str] = mapped_column(Text, nullable=False)
    origin_city: Mapped[str | None] = mapped_column(Text)
    origin_state: Mapped[str | None] = mapped_column(Text)
    origin_radius_miles: Mapped[int] = mapped_column(Integer, server_default="150")
    destination_city: Mapped[str | None] = mapped_column(Text)
    destination_state: Mapped[str | None] = mapped_column(Text)
    destination_radius_miles: Mapped[int] = mapped_column(Integer, server_default="150")
    equipment_types: Mapped[list[str]] = mapped_column(ARRAY(Text), server_default="{}")
    min_rate: Mapped[Decimal | None] = mapped_column(Numeric)
    min_rpm: Mapped[Decimal | None] = mapped_column(Numeric)
    max_deadhead_miles: Mapped[int] = mapped_column(Integer, server_default="100")
    min_weight_lbs: Mapped[int | None] = mapped_column(Integer)
    max_weight_lbs: Mapped[int | None] = mapped_column(Integer)
    preferred_brokers: Mapped[list[str]] = mapped_column(ARRAY(Text), server_default="{}")
    excluded_brokers: Mapped[list[str]] = mapped_column(ARRAY(Text), server_default="{}")
    is_default: Mapped[bool] = mapped_column(Boolean, server_default="false")
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now(), onupdate=func.now())


class LoadBoardCache(Base):
    __tablename__ = "load_board_cache"
    __table_args__ = (
        UniqueConstraint("carrier_id", "source", "external_load_id", name="uq_load_board_cache_source_ext"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    carrier_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("carriers.id", ondelete="CASCADE"), nullable=False
    )
    source: Mapped[str] = mapped_column(Text, nullable=False)
    external_load_id: Mapped[str] = mapped_column(Text, nullable=False)
    origin_city: Mapped[str | None] = mapped_column(Text)
    origin_state: Mapped[str | None] = mapped_column(Text)
    destination_city: Mapped[str | None] = mapped_column(Text)
    destination_state: Mapped[str | None] = mapped_column(Text)
    pickup_date: Mapped[date | None] = mapped_column(Date)
    delivery_date: Mapped[date | None] = mapped_column(Date)
    rate: Mapped[Decimal | None] = mapped_column(Numeric)
    rate_per_mile: Mapped[Decimal | None] = mapped_column(Numeric)
    miles: Mapped[int | None] = mapped_column(Integer)
    weight_lbs: Mapped[int | None] = mapped_column(Integer)
    equipment_type: Mapped[str | None] = mapped_column(Text)
    commodity: Mapped[str | None] = mapped_column(Text)
    broker_name: Mapped[str | None] = mapped_column(Text)
    broker_email: Mapped[str | None] = mapped_column(Text)
    broker_phone: Mapped[str | None] = mapped_column(Text)
    broker_mc: Mapped[str | None] = mapped_column(Text)
    special_instructions: Mapped[str | None] = mapped_column(Text)
    raw_json: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    ai_score: Mapped[Decimal | None] = mapped_column(Numeric)
    ai_verdict: Mapped[str | None] = mapped_column(Text)
    market_rate_avg: Mapped[Decimal | None] = mapped_column(Numeric)
    status: Mapped[str] = mapped_column(Text, server_default="'new'")
    fetched_at: Mapped[datetime] = mapped_column(server_default=func.now())
    expires_at: Mapped[datetime | None] = mapped_column()


class LoadBid(Base):
    __tablename__ = "load_bids"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    carrier_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("carriers.id", ondelete="CASCADE"), nullable=False
    )
    cache_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("load_board_cache.id"))
    load_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("loads.id"))
    broker_email: Mapped[str] = mapped_column(Text, nullable=False)
    bid_rate: Mapped[Decimal | None] = mapped_column(Numeric)
    email_draft: Mapped[str] = mapped_column(Text, nullable=False)
    email_sent: Mapped[bool] = mapped_column(Boolean, server_default="false")
    sent_at: Mapped[datetime | None] = mapped_column()
    broker_response: Mapped[str | None] = mapped_column(Text)
    response_rate: Mapped[Decimal | None] = mapped_column(Numeric)
    responded_at: Mapped[datetime | None] = mapped_column()
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())  # load_bids


# =========================================================================== #
# IFTA (International Fuel Tax Agreement)                                       #
# =========================================================================== #


class IftaTaxRate(Base):
    """Diesel tax rates per state per quarter — published at iftach.org."""

    __tablename__ = "ifta_tax_rates"
    __table_args__ = (
        UniqueConstraint("quarter", "state", name="uq_ifta_rate_quarter_state"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    quarter: Mapped[str] = mapped_column(Text, nullable=False)  # e.g. "2026-Q2"
    state: Mapped[str] = mapped_column(Text, nullable=False)    # e.g. "MD"
    diesel_rate: Mapped[Decimal] = mapped_column(Numeric(8, 4), nullable=False)
    surcharge: Mapped[Decimal] = mapped_column(Numeric(8, 4), server_default="0")


class DriverStateMileage(Base):
    """Accumulated miles per driver per state per quarter, derived from GPS breadcrumbs."""

    __tablename__ = "driver_state_mileage"
    __table_args__ = (
        UniqueConstraint("carrier_id", "driver_id", "quarter", "state", name="uq_state_mileage"),
        Index("idx_state_mileage_carrier_quarter", "carrier_id", "quarter"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    carrier_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("carriers.id", ondelete="CASCADE"), nullable=False
    )
    driver_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("drivers.id", ondelete="CASCADE"), nullable=False
    )
    truck_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("trucks.id"))
    quarter: Mapped[str] = mapped_column(Text, nullable=False)
    state: Mapped[str] = mapped_column(Text, nullable=False)
    miles: Mapped[Decimal] = mapped_column(Numeric(10, 2), server_default="0")
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now(), onupdate=func.now())


class IftaReturn(Base):
    """Quarterly IFTA return with per-state line items."""

    __tablename__ = "ifta_returns"
    __table_args__ = (
        UniqueConstraint("carrier_id", "quarter", name="uq_ifta_return_carrier_quarter"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    carrier_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("carriers.id", ondelete="CASCADE"), nullable=False
    )
    quarter: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(Text, server_default="'draft'")  # draft, filed, amended
    total_miles: Mapped[Decimal] = mapped_column(Numeric(10, 2), server_default="0")
    total_gallons: Mapped[Decimal] = mapped_column(Numeric(10, 3), server_default="0")
    fleet_mpg: Mapped[Decimal] = mapped_column(Numeric(6, 2), server_default="0")
    net_tax_due: Mapped[Decimal] = mapped_column(Numeric(10, 2), server_default="0")
    line_items: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, nullable=False, server_default="[]")
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    filed_at: Mapped[datetime | None] = mapped_column()


# =========================================================================== #
# Metrics (ROI Instrumentation)                                                #
# =========================================================================== #


class TenantMetricsDaily(Base):
    """Daily rollup of agent actions for ROI reporting (Phase 5)."""

    __tablename__ = "tenant_metrics_daily"
    __table_args__ = (
        UniqueConstraint("carrier_id", "date", name="uq_tenant_metrics_carrier_date"),
        Index("idx_tenant_metrics_carrier_date", "carrier_id", "date"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    carrier_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("carriers.id", ondelete="CASCADE"), nullable=False
    )
    date: Mapped[date] = mapped_column(Date, nullable=False)
    emails_processed: Mapped[int] = mapped_column(Integer, server_default="0")
    emails_auto_replied: Mapped[int] = mapped_column(Integer, server_default="0")
    emails_drafted: Mapped[int] = mapped_column(Integer, server_default="0")
    emails_escalated: Mapped[int] = mapped_column(Integer, server_default="0")
    emails_suppressed: Mapped[int] = mapped_column(Integer, server_default="0")
    auto_reply_rate: Mapped[float | None] = mapped_column(Float)
    median_reply_latency_ms: Mapped[int | None] = mapped_column(Integer)
    drafts_approved: Mapped[int] = mapped_column(Integer, server_default="0")
    drafts_edited: Mapped[int] = mapped_column(Integer, server_default="0")
    drafts_rejected: Mapped[int] = mapped_column(Integer, server_default="0")
    loads_booked: Mapped[int] = mapped_column(Integer, server_default="0")
    total_llm_cost_usd: Mapped[float] = mapped_column(Float, server_default="0")
    total_sms_count: Mapped[int] = mapped_column(Integer, server_default="0")
    total_sms_cost_usd: Mapped[float] = mapped_column(Float, server_default="0")
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


# =========================================================================== #
# SMS Send Log (Rate Limiting)                                                 #
# =========================================================================== #


class SmsSendLog(Base):
    """Lightweight log of outbound SMS to drivers — used for rate limiting.

    Phase 6 trust hardening: tracks daily count and last-sent time per driver.
    """

    __tablename__ = "sms_send_log"
    __table_args__ = (
        Index("idx_sms_send_log_driver_sent", "driver_id", "sent_at"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    driver_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("drivers.id", ondelete="CASCADE"), nullable=False
    )
    carrier_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("carriers.id", ondelete="CASCADE"), nullable=False
    )
    message_body: Mapped[str | None] = mapped_column(Text)
    twilio_sid: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text, server_default="sent")
    sent_at: Mapped[datetime] = mapped_column(server_default=func.now())

# =========================================================================== #
# Recurring settlement deductions                                              #
# =========================================================================== #


class RecurringDeduction(Base):
    """A fixed weekly charge the carrier recovers from a driver's settlement.

    Trailer rental, occupational accident insurance, maintenance escrow and the
    like: real amounts the operator configures once, rather than a figure guessed
    per settlement. A row with driver_id NULL applies to every driver on the
    carrier; a row naming a driver applies only to them and overrides the
    carrier-wide row sharing its label.
    """

    __tablename__ = "recurring_deductions"
    __table_args__ = (
        Index("idx_recurring_deduction_carrier", "carrier_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    carrier_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("carriers.id", ondelete="CASCADE"), nullable=False
    )
    # NULL = applies to every driver on this carrier.
    driver_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("drivers.id", ondelete="CASCADE")
    )
    label: Mapped[str] = mapped_column(Text, nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="true")
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        server_default=func.now(), onupdate=func.now()
    )


# =========================================================================== #
# Owner tools: truck costs and the maintenance log (migration 0039)            #
# =========================================================================== #

TRUCK_COST_CATEGORIES = (
    "truck_payment", "insurance", "repair", "tires", "tolls", "permits",
    "parking", "registration", "other",
)
MAINTENANCE_SERVICES = (
    "oil_change", "pm_service", "tires", "brakes", "inspection", "repair", "other",
)


class TruckCost(Base):
    """Money the carrier spends to run its trucks, entered by the owner.

    A cost is paid once (a repair, a toll bill) or repeats every week or month
    (a truck payment, an insurance premium) from `starts_on` until `ends_on`.
    `truck_id` NULL is a cost for the whole fleet; `load_id` ties a one-off
    cost such as tolls to the load it was spent on. Nothing here is estimated:
    every row is an amount someone typed in.
    """

    __tablename__ = "truck_costs"
    __table_args__ = (
        CheckConstraint(
            "category IN ('truck_payment','insurance','repair','tires','tolls','permits',"
            "'parking','registration','other')",
            name="ck_truck_cost_category",
        ),
        CheckConstraint("repeats IN ('once','weekly','monthly')", name="ck_truck_cost_repeats"),
        CheckConstraint("amount > 0", name="ck_truck_cost_amount"),
        Index("idx_truck_costs_carrier", "carrier_id", "starts_on"),
        Index("idx_truck_costs_truck", "truck_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    carrier_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("carriers.id", ondelete="CASCADE"), nullable=False
    )
    truck_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("trucks.id", ondelete="SET NULL")
    )
    load_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("loads.id", ondelete="SET NULL")
    )
    category: Mapped[str] = mapped_column(Text, nullable=False)
    label: Mapped[str | None] = mapped_column(Text)
    amount: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    repeats: Mapped[str] = mapped_column(Text, nullable=False, server_default="once")
    starts_on: Mapped[date] = mapped_column(Date, nullable=False)
    ends_on: Mapped[date | None] = mapped_column(Date)
    vendor: Mapped[str | None] = mapped_column(Text)
    notes: Mapped[str | None] = mapped_column(Text)
    created_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL")
    )
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now(), onupdate=func.now())


class MaintenanceRecord(Base):
    """One service done on a truck or a trailer, and when the next one is due.

    The cost, when entered, counts toward the truck's costs on the profit
    report. `next_due_on` drives the maintenance reminders.
    """

    __tablename__ = "maintenance_records"
    __table_args__ = (
        CheckConstraint(
            "service IN ('oil_change','pm_service','tires','brakes','inspection','repair','other')",
            name="ck_maintenance_service",
        ),
        CheckConstraint("num_nonnulls(truck_id, trailer_id) = 1", name="ck_maintenance_unit"),
        CheckConstraint("cost IS NULL OR cost >= 0", name="ck_maintenance_cost"),
        Index("idx_maintenance_carrier", "carrier_id", "performed_on"),
        Index("idx_maintenance_truck", "truck_id"),
        Index("idx_maintenance_trailer", "trailer_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    carrier_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("carriers.id", ondelete="CASCADE"), nullable=False
    )
    truck_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("trucks.id", ondelete="CASCADE")
    )
    trailer_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("trailers.id", ondelete="CASCADE")
    )
    service: Mapped[str] = mapped_column(Text, nullable=False)
    label: Mapped[str | None] = mapped_column(Text)
    performed_on: Mapped[date] = mapped_column(Date, nullable=False)
    odometer_miles: Mapped[int | None] = mapped_column(Integer)
    cost: Mapped[Decimal | None] = mapped_column(Numeric(10, 2))
    vendor: Mapped[str | None] = mapped_column(Text)
    notes: Mapped[str | None] = mapped_column(Text)
    next_due_on: Mapped[date | None] = mapped_column(Date)
    next_due_miles: Mapped[int | None] = mapped_column(Integer)
    created_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL")
    )
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now(), onupdate=func.now())

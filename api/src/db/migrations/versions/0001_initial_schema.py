"""Initial schema — all tables from HANDOVER.md §4.

Revision ID: 0001
Revises:
Create Date: 2026-05-18
"""

from typing import Sequence, Union

from alembic import op

revision: str = "0001"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("CREATE EXTENSION IF NOT EXISTS pgcrypto;")

    # ------------------------------------------------------------------ #
    # Tenants                                                              #
    # ------------------------------------------------------------------ #
    op.execute("""
        CREATE TABLE carriers (
            id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            name                TEXT NOT NULL,
            mc_number           TEXT,
            dot_number          TEXT,
            ein                 TEXT,
            address             TEXT,
            contact_email       TEXT,
            contact_phone       TEXT,
            insurance_cert_url  TEXT,
            w9_url              TEXT,
            gmail_address       TEXT,
            gmail_oauth         JSONB,
            created_at          TIMESTAMPTZ DEFAULT now()
        );
    """)

    # ------------------------------------------------------------------ #
    # People / Equipment                                                   #
    # ------------------------------------------------------------------ #
    op.execute("""
        CREATE TABLE drivers (
            id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            carrier_id  UUID NOT NULL REFERENCES carriers(id) ON DELETE CASCADE,
            full_name   TEXT NOT NULL,
            email       TEXT,
            phone       TEXT NOT NULL,
            cdl_number  TEXT,
            cdl_state   TEXT,
            cdl_expiry  DATE,
            status      TEXT CHECK (status IN ('available','on_load','off_duty'))
                        DEFAULT 'available',
            created_at  TIMESTAMPTZ DEFAULT now()
        );
    """)

    op.execute("""
        CREATE TABLE trucks (
            id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            carrier_id        UUID NOT NULL REFERENCES carriers(id) ON DELETE CASCADE,
            unit_number       TEXT NOT NULL,
            vin               TEXT,
            plate             TEXT,
            plate_state       TEXT,
            trailer_tag       TEXT,
            trailer_type      TEXT CHECK (
                                trailer_type IN
                                ('dry_van','reefer','flatbed','step_deck','other')
                              ),
            current_driver_id UUID REFERENCES drivers(id),
            created_at        TIMESTAMPTZ DEFAULT now()
        );
    """)

    # ------------------------------------------------------------------ #
    # Loads                                                                #
    # ------------------------------------------------------------------ #
    op.execute("""
        CREATE TABLE loads (
            id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            carrier_id          UUID NOT NULL REFERENCES carriers(id) ON DELETE CASCADE,
            broker_name         TEXT,
            broker_email        TEXT,
            load_number         TEXT,
            pickup_location     TEXT,
            pickup_time         TIMESTAMPTZ,
            delivery_location   TEXT,
            delivery_time       TIMESTAMPTZ,
            rate                NUMERIC(10,2),
            commodity           TEXT,
            weight_lbs          INTEGER,
            assigned_driver_id  UUID REFERENCES drivers(id),
            assigned_truck_id   UUID REFERENCES trucks(id),
            status              TEXT CHECK (status IN (
                                    'offered','booked','dispatched','at_pickup',
                                    'picked_up','in_transit','at_delivery',
                                    'delivered','cancelled'
                                )) DEFAULT 'offered',
            created_at          TIMESTAMPTZ DEFAULT now(),
            updated_at          TIMESTAMPTZ DEFAULT now()
        );
    """)

    # ------------------------------------------------------------------ #
    # Location / Telemetry                                                 #
    # ------------------------------------------------------------------ #
    op.execute("""
        CREATE TABLE driver_locations (
            id          BIGSERIAL PRIMARY KEY,
            driver_id   UUID NOT NULL REFERENCES drivers(id) ON DELETE CASCADE,
            lat         DOUBLE PRECISION NOT NULL,
            lng         DOUBLE PRECISION NOT NULL,
            heading     REAL,
            speed_mph   REAL,
            load_status TEXT CHECK (load_status IN
                            ('empty','loaded','at_pickup','at_delivery')),
            source      TEXT NOT NULL CHECK (source IN ('pwa','sms','manual')),
            recorded_at TIMESTAMPTZ DEFAULT now()
        );
    """)
    op.execute("""
        CREATE INDEX idx_driver_locations_driver_time
            ON driver_locations(driver_id, recorded_at DESC);
    """)

    # ------------------------------------------------------------------ #
    # Email + Approvals                                                    #
    # ------------------------------------------------------------------ #
    op.execute("""
        CREATE TABLE email_threads (
            id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            carrier_id      UUID NOT NULL REFERENCES carriers(id) ON DELETE CASCADE,
            gmail_thread_id TEXT UNIQUE NOT NULL,
            broker_email    TEXT,
            subject         TEXT,
            intent          TEXT CHECK (intent IN (
                                'info_request','load_offer','rate_con',
                                'check_call','document_request','other'
                            )),
            status          TEXT CHECK (status IN (
                                'classifying','auto_replied','awaiting_approval',
                                'approved','sent','escalated','ignored'
                            )),
            last_message_at TIMESTAMPTZ,
            created_at      TIMESTAMPTZ DEFAULT now()
        );
    """)

    op.execute("""
        CREATE TABLE email_messages (
            id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            thread_id        UUID NOT NULL REFERENCES email_threads(id) ON DELETE CASCADE,
            gmail_message_id TEXT UNIQUE,
            direction        TEXT CHECK (direction IN ('inbound','outbound')),
            from_addr        TEXT,
            to_addr          TEXT,
            subject          TEXT,
            body_text        TEXT,
            body_html        TEXT,
            sent_at          TIMESTAMPTZ
        );
    """)

    op.execute("""
        CREATE TABLE approval_queue (
            id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            thread_id      UUID NOT NULL REFERENCES email_threads(id) ON DELETE CASCADE,
            draft_reply    TEXT NOT NULL,
            action_summary TEXT,
            context_json   JSONB,
            created_at     TIMESTAMPTZ DEFAULT now(),
            decided_at     TIMESTAMPTZ,
            decided_by     TEXT,
            decision       TEXT CHECK (decision IN ('approve','edit','reject'))
        );
    """)

    # ------------------------------------------------------------------ #
    # Audit                                                                #
    # ------------------------------------------------------------------ #
    op.execute("""
        CREATE TABLE audit_log (
            id          BIGSERIAL PRIMARY KEY,
            carrier_id  UUID,
            actor       TEXT,
            action      TEXT,
            entity_type TEXT,
            entity_id   TEXT,
            metadata    JSONB,
            created_at  TIMESTAMPTZ DEFAULT now()
        );
    """)


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS audit_log CASCADE;")
    op.execute("DROP TABLE IF EXISTS approval_queue CASCADE;")
    op.execute("DROP TABLE IF EXISTS email_messages CASCADE;")
    op.execute("DROP TABLE IF EXISTS email_threads CASCADE;")
    op.execute("DROP TABLE IF EXISTS driver_locations CASCADE;")
    op.execute("DROP TABLE IF EXISTS loads CASCADE;")
    op.execute("DROP TABLE IF EXISTS trucks CASCADE;")
    op.execute("DROP TABLE IF EXISTS drivers CASCADE;")
    op.execute("DROP TABLE IF EXISTS carriers CASCADE;")

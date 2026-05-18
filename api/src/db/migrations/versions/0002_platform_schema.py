"""Platform schema — scale from Nehim to enterprise.

Revision ID: 0002
Revises: 0001
Create Date: 2026-05-18

Changes from 0001:
  ALTER TABLE:
    carriers        — email provider abstraction, tier columns, timezone
    drivers         — user link, preferred language, ELD fields
    trucks          — ELD device fields, vehicle details
    loads           — broker_id FK, lane_id FK
    driver_locations — add 'eld' to source CHECK constraint

  NEW TABLES (18):
    users, user_roles
    documents
    brokers, broker_contacts
    lanes, lane_rates
    rate_confirmations
    invoices, fuel_transactions
    eld_events
    driver_current_location
    load_board_postings
    notification_settings, notification_log
    webhook_subscriptions, webhook_deliveries
    api_keys
"""

from typing import Sequence, Union

from alembic import op

revision: str = "0002"
down_revision: Union[str, None] = "0001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:

    # ================================================================== #
    # STEP 1 — ALTER existing tables before creating new ones that ref them
    # ================================================================== #

    # --- carriers: email provider abstraction + tier columns ----------- #
    # Rename gmail_* columns to email_* (provider-agnostic naming)
    op.execute("ALTER TABLE carriers RENAME COLUMN gmail_address TO email_address;")
    op.execute("ALTER TABLE carriers RENAME COLUMN gmail_oauth  TO email_oauth;")
    op.execute("""
        ALTER TABLE carriers
            ADD COLUMN email_provider      TEXT    DEFAULT 'gmail'
                CHECK (email_provider IN ('gmail','outlook','imap')),
            ADD COLUMN email_config        JSONB,
            ADD COLUMN isolation_tier      TEXT    DEFAULT 'starter'
                CHECK (isolation_tier IN ('starter','growth','enterprise')),
            ADD COLUMN subscription_tier   TEXT    DEFAULT 'starter'
                CHECK (subscription_tier IN ('starter','growth','enterprise','trial')),
            ADD COLUMN timezone            TEXT    DEFAULT 'America/New_York',
            ADD COLUMN fleet_size_estimate INTEGER,
            ADD COLUMN country             TEXT    DEFAULT 'US',
            ADD COLUMN stripe_customer_id  TEXT;
    """)

    # --- drivers: user link, preferred language, ELD ------------------- #
    op.execute("""
        ALTER TABLE drivers
            ADD COLUMN user_id             UUID,
            ADD COLUMN preferred_language  TEXT DEFAULT 'en'
                CHECK (preferred_language IN ('en','es')),
            ADD COLUMN eld_provider        TEXT
                CHECK (eld_provider IN ('motive','samsara','omnitracs','platform_science','other')),
            ADD COLUMN eld_driver_id       TEXT;
    """)

    # --- trucks: ELD device, vehicle details --------------------------- #
    op.execute("""
        ALTER TABLE trucks
            ADD COLUMN year                INTEGER,
            ADD COLUMN make                TEXT,
            ADD COLUMN model               TEXT,
            ADD COLUMN gross_weight_lbs    INTEGER,
            ADD COLUMN eld_provider        TEXT
                CHECK (eld_provider IN ('motive','samsara','omnitracs','platform_science','other')),
            ADD COLUMN eld_device_id       TEXT,
            ADD COLUMN eld_serial          TEXT;
    """)

    # --- driver_locations: add 'eld' as a valid source ----------------- #
    op.execute("ALTER TABLE driver_locations DROP CONSTRAINT IF EXISTS ck_dl_source;")
    op.execute("""
        ALTER TABLE driver_locations
            ADD CONSTRAINT ck_dl_source
            CHECK (source IN ('pwa','sms','manual','eld'));
    """)

    # ================================================================== #
    # STEP 2 — Users & Access Control                                     #
    # ================================================================== #

    op.execute("""
        CREATE TABLE users (
            id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            email           TEXT UNIQUE NOT NULL,
            full_name       TEXT NOT NULL,
            phone           TEXT,
            avatar_url      TEXT,
            is_active       BOOLEAN NOT NULL DEFAULT true,
            last_login_at   TIMESTAMPTZ,
            created_at      TIMESTAMPTZ DEFAULT now()
        );
    """)

    op.execute("""
        CREATE TABLE user_roles (
            id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            carrier_id      UUID NOT NULL REFERENCES carriers(id) ON DELETE CASCADE,
            role            TEXT NOT NULL
                CHECK (role IN (
                    'owner','dispatcher','driver_manager',
                    'accountant','read_only','driver'
                )),
            granted_by      UUID REFERENCES users(id),
            granted_at      TIMESTAMPTZ DEFAULT now(),
            UNIQUE (user_id, carrier_id, role)
        );
    """)
    op.execute("CREATE INDEX idx_user_roles_carrier ON user_roles(carrier_id);")

    # Now that users table exists, add FK from drivers.user_id
    op.execute("""
        ALTER TABLE drivers
            ADD CONSTRAINT fk_drivers_user_id
            FOREIGN KEY (user_id) REFERENCES users(id);
    """)

    # ================================================================== #
    # STEP 3 — Documents                                                  #
    # ================================================================== #

    op.execute("""
        CREATE TABLE documents (
            id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            carrier_id      UUID NOT NULL REFERENCES carriers(id) ON DELETE CASCADE,
            entity_type     TEXT NOT NULL
                CHECK (entity_type IN ('load','driver','truck','carrier','invoice')),
            entity_id       UUID NOT NULL,
            doc_type        TEXT NOT NULL
                CHECK (doc_type IN (
                    'bol','pod','rate_con','insurance_cert',
                    'w9','cdl','ifta','lumper_receipt','other'
                )),
            url             TEXT NOT NULL,
            storage_path    TEXT,
            filename        TEXT,
            file_size_bytes INTEGER,
            uploaded_by     UUID REFERENCES users(id),
            signed_at       TIMESTAMPTZ,
            expires_at      TIMESTAMPTZ,
            created_at      TIMESTAMPTZ DEFAULT now()
        );
    """)
    op.execute("CREATE INDEX idx_documents_entity ON documents(entity_type, entity_id);")
    op.execute("CREATE INDEX idx_documents_carrier ON documents(carrier_id, doc_type);")

    # ================================================================== #
    # STEP 4 — Brokers & Contacts                                        #
    # ================================================================== #

    op.execute("""
        CREATE TABLE brokers (
            id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            carrier_id      UUID NOT NULL REFERENCES carriers(id) ON DELETE CASCADE,
            company_name    TEXT NOT NULL,
            mc_number       TEXT,
            dot_number      TEXT,
            scac_code       TEXT,
            credit_score    INTEGER,
            payment_terms   INTEGER,
            factoring_required BOOLEAN DEFAULT false,
            is_preferred    BOOLEAN DEFAULT false,
            is_blocked      BOOLEAN DEFAULT false,
            block_reason    TEXT,
            notes           TEXT,
            created_at      TIMESTAMPTZ DEFAULT now(),
            UNIQUE (carrier_id, mc_number)
        );
    """)
    op.execute("CREATE INDEX idx_brokers_carrier ON brokers(carrier_id);")

    op.execute("""
        CREATE TABLE broker_contacts (
            id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            broker_id       UUID NOT NULL REFERENCES brokers(id) ON DELETE CASCADE,
            carrier_id      UUID NOT NULL REFERENCES carriers(id) ON DELETE CASCADE,
            full_name       TEXT,
            email           TEXT,
            phone           TEXT,
            is_primary      BOOLEAN DEFAULT false,
            created_at      TIMESTAMPTZ DEFAULT now()
        );
    """)
    op.execute("CREATE INDEX idx_broker_contacts_email ON broker_contacts(email);")

    # Add broker_id FK to loads (nullable — old loads won't have it)
    op.execute("ALTER TABLE loads ADD COLUMN broker_id UUID REFERENCES brokers(id);")

    # ================================================================== #
    # STEP 5 — Lanes & Rate Intelligence                                  #
    # ================================================================== #

    op.execute("""
        CREATE TABLE lanes (
            id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            origin_city     TEXT NOT NULL,
            origin_state    TEXT NOT NULL,
            dest_city       TEXT NOT NULL,
            dest_state      TEXT NOT NULL,
            distance_miles  REAL,
            created_at      TIMESTAMPTZ DEFAULT now(),
            UNIQUE (origin_city, origin_state, dest_city, dest_state)
        );
    """)

    op.execute("""
        CREATE TABLE lane_rates (
            id              BIGSERIAL PRIMARY KEY,
            lane_id         UUID NOT NULL REFERENCES lanes(id) ON DELETE CASCADE,
            carrier_id      UUID REFERENCES carriers(id) ON DELETE CASCADE,
            rate_per_mile   NUMERIC(6,3),
            flat_rate       NUMERIC(10,2),
            trailer_type    TEXT
                CHECK (trailer_type IN ('dry_van','reefer','flatbed','step_deck','other')),
            source          TEXT
                CHECK (source IN ('dat','greenscreens','truckstop','manual','historical')),
            recorded_at     TIMESTAMPTZ DEFAULT now()
        );
    """)
    op.execute("CREATE INDEX idx_lane_rates_lane_time ON lane_rates(lane_id, recorded_at DESC);")
    op.execute("CREATE INDEX idx_lane_rates_carrier ON lane_rates(carrier_id, recorded_at DESC);")

    # Add lane_id FK to loads
    op.execute("ALTER TABLE loads ADD COLUMN lane_id UUID REFERENCES lanes(id);")

    # ================================================================== #
    # STEP 6 — Rate Confirmations                                         #
    # ================================================================== #

    op.execute("""
        CREATE TABLE rate_confirmations (
            id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            carrier_id          UUID NOT NULL REFERENCES carriers(id) ON DELETE CASCADE,
            load_id             UUID REFERENCES loads(id),
            broker_id           UUID REFERENCES brokers(id),
            agreed_rate         NUMERIC(10,2) NOT NULL,
            rate_per_mile       NUMERIC(6,3),
            fuel_surcharge      NUMERIC(10,2),
            detention_per_hr    NUMERIC(8,2),
            lumper_reimbursable BOOLEAN DEFAULT false,
            tonu_amount         NUMERIC(10,2),
            document_id         UUID REFERENCES documents(id),
            status              TEXT
                CHECK (status IN ('received','verified','disputed','accepted','void'))
                DEFAULT 'received',
            received_at         TIMESTAMPTZ,
            accepted_at         TIMESTAMPTZ,
            accepted_by         UUID REFERENCES users(id),
            created_at          TIMESTAMPTZ DEFAULT now()
        );
    """)
    op.execute("CREATE INDEX idx_rate_cons_carrier ON rate_confirmations(carrier_id);")
    op.execute("CREATE INDEX idx_rate_cons_load ON rate_confirmations(load_id);")

    # ================================================================== #
    # STEP 7 — Financial: Invoices & Fuel                                 #
    # ================================================================== #

    op.execute("""
        CREATE TABLE invoices (
            id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            carrier_id          UUID NOT NULL REFERENCES carriers(id) ON DELETE CASCADE,
            load_id             UUID NOT NULL REFERENCES loads(id),
            invoice_number      TEXT,
            amount              NUMERIC(10,2) NOT NULL,
            fuel_surcharge      NUMERIC(10,2),
            detention_amount    NUMERIC(10,2),
            factoring_company   TEXT,
            factoring_fee_pct   NUMERIC(5,3),
            net_amount          NUMERIC(10,2),
            status              TEXT
                CHECK (status IN ('draft','submitted','factored','paid','disputed','void'))
                DEFAULT 'draft',
            submitted_at        TIMESTAMPTZ,
            due_at              TIMESTAMPTZ,
            paid_at             TIMESTAMPTZ,
            quickbooks_id       TEXT,
            created_at          TIMESTAMPTZ DEFAULT now()
        );
    """)
    op.execute("CREATE INDEX idx_invoices_carrier ON invoices(carrier_id, status);")
    op.execute("CREATE INDEX idx_invoices_load ON invoices(load_id);")

    op.execute("""
        CREATE TABLE fuel_transactions (
            id                  BIGSERIAL PRIMARY KEY,
            carrier_id          UUID NOT NULL REFERENCES carriers(id) ON DELETE CASCADE,
            truck_id            UUID REFERENCES trucks(id),
            driver_id           UUID REFERENCES drivers(id),
            card_provider       TEXT
                CHECK (card_provider IN ('efs','comdata','wex','fleet_one','other')),
            external_txn_id     TEXT UNIQUE,
            amount              NUMERIC(10,2),
            gallons             NUMERIC(8,3),
            price_per_gallon    NUMERIC(6,4),
            fuel_type           TEXT
                CHECK (fuel_type IN ('diesel','def','gasoline','reefer')),
            location_name       TEXT,
            location_city       TEXT,
            location_state      TEXT,
            lat                 DOUBLE PRECISION,
            lng                 DOUBLE PRECISION,
            transacted_at       TIMESTAMPTZ,
            created_at          TIMESTAMPTZ DEFAULT now()
        );
    """)
    op.execute("CREATE INDEX idx_fuel_carrier_time ON fuel_transactions(carrier_id, transacted_at DESC);")
    op.execute("CREATE INDEX idx_fuel_truck_time ON fuel_transactions(truck_id, transacted_at DESC);")

    # ================================================================== #
    # STEP 8 — ELD Events                                                 #
    # ================================================================== #

    op.execute("""
        CREATE TABLE eld_events (
            id              BIGSERIAL PRIMARY KEY,
            carrier_id      UUID NOT NULL REFERENCES carriers(id) ON DELETE CASCADE,
            driver_id       UUID NOT NULL REFERENCES drivers(id) ON DELETE CASCADE,
            truck_id        UUID REFERENCES trucks(id),
            event_type      TEXT NOT NULL
                CHECK (event_type IN (
                    'duty_status','driving','on_duty','sleeper',
                    'off_duty','pc','ym','login','logout',
                    'malfunction','dvir','cycle_reset'
                )),
            eld_provider    TEXT
                CHECK (eld_provider IN (
                    'motive','samsara','keeptruckin','omnitracs',
                    'platform_science','other'
                )),
            eld_event_id    TEXT UNIQUE,
            payload         JSONB NOT NULL,
            sequence_num    INTEGER,
            odometer_miles  REAL,
            engine_hours    REAL,
            lat             DOUBLE PRECISION,
            lng             DOUBLE PRECISION,
            event_at        TIMESTAMPTZ NOT NULL,
            created_at      TIMESTAMPTZ DEFAULT now()
        );
    """)
    op.execute("CREATE INDEX idx_eld_driver_time ON eld_events(driver_id, event_at DESC);")
    op.execute("CREATE INDEX idx_eld_carrier_time ON eld_events(carrier_id, event_at DESC);")

    # ================================================================== #
    # STEP 9 — Real-Time Driver Location (single-row-per-driver)          #
    # ================================================================== #

    op.execute("""
        CREATE TABLE driver_current_location (
            driver_id   UUID PRIMARY KEY REFERENCES drivers(id) ON DELETE CASCADE,
            carrier_id  UUID NOT NULL REFERENCES carriers(id) ON DELETE CASCADE,
            lat         DOUBLE PRECISION NOT NULL,
            lng         DOUBLE PRECISION NOT NULL,
            heading     REAL,
            speed_mph   REAL,
            load_status TEXT
                CHECK (load_status IN ('empty','loaded','at_pickup','at_delivery')),
            source      TEXT NOT NULL
                CHECK (source IN ('pwa','sms','manual','eld')),
            recorded_at TIMESTAMPTZ NOT NULL,
            updated_at  TIMESTAMPTZ DEFAULT now()
        );
    """)
    op.execute("CREATE INDEX idx_dcl_carrier ON driver_current_location(carrier_id);")

    # ================================================================== #
    # STEP 10 — Load Board Postings                                       #
    # ================================================================== #

    op.execute("""
        CREATE TABLE load_board_postings (
            id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            carrier_id              UUID NOT NULL REFERENCES carriers(id) ON DELETE CASCADE,
            truck_id                UUID NOT NULL REFERENCES trucks(id),
            driver_id               UUID REFERENCES drivers(id),
            available_at            TIMESTAMPTZ NOT NULL,
            available_city          TEXT NOT NULL,
            available_state         TEXT NOT NULL,
            available_lat           DOUBLE PRECISION,
            available_lng           DOUBLE PRECISION,
            trailer_type            TEXT
                CHECK (trailer_type IN ('dry_van','reefer','flatbed','step_deck','other')),
            max_weight_lbs          INTEGER,
            length_ft               INTEGER,
            preferred_dest_states   TEXT[],
            posted_to               TEXT[] NOT NULL,
            dat_posting_id          TEXT,
            truckstop_posting_id    TEXT,
            status                  TEXT
                CHECK (status IN ('active','expired','filled','cancelled'))
                DEFAULT 'active',
            expires_at              TIMESTAMPTZ,
            created_at              TIMESTAMPTZ DEFAULT now()
        );
    """)
    op.execute("CREATE INDEX idx_postings_carrier ON load_board_postings(carrier_id, status);")

    # ================================================================== #
    # STEP 11 — Notifications                                             #
    # ================================================================== #

    op.execute("""
        CREATE TABLE notification_settings (
            id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            carrier_id  UUID NOT NULL REFERENCES carriers(id) ON DELETE CASCADE,
            user_id     UUID REFERENCES users(id) ON DELETE CASCADE,
            event_type  TEXT NOT NULL,
            channel     TEXT NOT NULL
                CHECK (channel IN ('email','sms','push','slack','webhook')),
            enabled     BOOLEAN NOT NULL DEFAULT true,
            config      JSONB,
            UNIQUE (carrier_id, user_id, event_type, channel)
        );
    """)

    op.execute("""
        CREATE TABLE notification_log (
            id              BIGSERIAL PRIMARY KEY,
            carrier_id      UUID NOT NULL REFERENCES carriers(id) ON DELETE CASCADE,
            user_id         UUID REFERENCES users(id),
            event_type      TEXT NOT NULL,
            channel         TEXT NOT NULL,
            recipient       TEXT,
            payload         JSONB,
            status          TEXT
                CHECK (status IN ('sent','failed','bounced','delivered')),
            provider_id     TEXT,
            sent_at         TIMESTAMPTZ DEFAULT now(),
            delivered_at    TIMESTAMPTZ
        );
    """)
    op.execute("CREATE INDEX idx_notif_log_carrier ON notification_log(carrier_id, sent_at DESC);")

    # ================================================================== #
    # STEP 12 — Webhooks (enterprise outbound integrations)               #
    # ================================================================== #

    op.execute("""
        CREATE TABLE webhook_subscriptions (
            id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            carrier_id  UUID NOT NULL REFERENCES carriers(id) ON DELETE CASCADE,
            url         TEXT NOT NULL,
            event_types TEXT[] NOT NULL,
            secret      TEXT NOT NULL,
            is_active   BOOLEAN NOT NULL DEFAULT true,
            description TEXT,
            created_at  TIMESTAMPTZ DEFAULT now()
        );
    """)

    op.execute("""
        CREATE TABLE webhook_deliveries (
            id                  BIGSERIAL PRIMARY KEY,
            subscription_id     UUID NOT NULL
                REFERENCES webhook_subscriptions(id) ON DELETE CASCADE,
            carrier_id          UUID NOT NULL REFERENCES carriers(id) ON DELETE CASCADE,
            event_type          TEXT NOT NULL,
            payload             JSONB NOT NULL,
            attempt_count       INTEGER NOT NULL DEFAULT 1,
            last_http_status    INTEGER,
            last_response_body  TEXT,
            succeeded_at        TIMESTAMPTZ,
            next_retry_at       TIMESTAMPTZ,
            created_at          TIMESTAMPTZ DEFAULT now()
        );
    """)
    op.execute("CREATE INDEX idx_webhook_del_sub ON webhook_deliveries(subscription_id, created_at DESC);")
    op.execute("CREATE INDEX idx_webhook_del_retry ON webhook_deliveries(next_retry_at) WHERE succeeded_at IS NULL;")

    # ================================================================== #
    # STEP 13 — API Keys (enterprise programmatic access)                 #
    # ================================================================== #

    op.execute("""
        CREATE TABLE api_keys (
            id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            carrier_id      UUID NOT NULL REFERENCES carriers(id) ON DELETE CASCADE,
            user_id         UUID REFERENCES users(id),
            name            TEXT NOT NULL,
            key_hash        TEXT NOT NULL UNIQUE,
            key_prefix      TEXT NOT NULL,
            scopes          TEXT[] NOT NULL,
            last_used_at    TIMESTAMPTZ,
            expires_at      TIMESTAMPTZ,
            is_active       BOOLEAN NOT NULL DEFAULT true,
            created_at      TIMESTAMPTZ DEFAULT now()
        );
    """)
    op.execute("CREATE INDEX idx_api_keys_carrier ON api_keys(carrier_id);")
    op.execute("CREATE INDEX idx_api_keys_hash ON api_keys(key_hash);")


def downgrade() -> None:
    # Drop new tables in reverse dependency order
    op.execute("DROP TABLE IF EXISTS api_keys CASCADE;")
    op.execute("DROP TABLE IF EXISTS webhook_deliveries CASCADE;")
    op.execute("DROP TABLE IF EXISTS webhook_subscriptions CASCADE;")
    op.execute("DROP TABLE IF EXISTS notification_log CASCADE;")
    op.execute("DROP TABLE IF EXISTS notification_settings CASCADE;")
    op.execute("DROP TABLE IF EXISTS load_board_postings CASCADE;")
    op.execute("DROP TABLE IF EXISTS driver_current_location CASCADE;")
    op.execute("DROP TABLE IF EXISTS eld_events CASCADE;")
    op.execute("DROP TABLE IF EXISTS fuel_transactions CASCADE;")
    op.execute("DROP TABLE IF EXISTS invoices CASCADE;")
    op.execute("DROP TABLE IF EXISTS rate_confirmations CASCADE;")
    op.execute("DROP TABLE IF EXISTS lane_rates CASCADE;")
    op.execute("DROP TABLE IF EXISTS lanes CASCADE;")
    op.execute("DROP TABLE IF EXISTS broker_contacts CASCADE;")
    op.execute("DROP TABLE IF EXISTS brokers CASCADE;")
    op.execute("DROP TABLE IF EXISTS documents CASCADE;")
    op.execute("DROP TABLE IF EXISTS user_roles CASCADE;")
    op.execute("DROP TABLE IF EXISTS users CASCADE;")

    # Revert loads FKs
    op.execute("ALTER TABLE loads DROP COLUMN IF EXISTS lane_id;")
    op.execute("ALTER TABLE loads DROP COLUMN IF EXISTS broker_id;")

    # Revert driver_locations source constraint
    op.execute("ALTER TABLE driver_locations DROP CONSTRAINT IF EXISTS ck_dl_source;")
    op.execute("""
        ALTER TABLE driver_locations
            ADD CONSTRAINT ck_dl_source
            CHECK (source IN ('pwa','sms','manual'));
    """)

    # Revert trucks columns
    op.execute("""
        ALTER TABLE trucks
            DROP COLUMN IF EXISTS year,
            DROP COLUMN IF EXISTS make,
            DROP COLUMN IF EXISTS model,
            DROP COLUMN IF EXISTS gross_weight_lbs,
            DROP COLUMN IF EXISTS eld_provider,
            DROP COLUMN IF EXISTS eld_device_id,
            DROP COLUMN IF EXISTS eld_serial;
    """)

    # Revert drivers columns
    op.execute("ALTER TABLE drivers DROP CONSTRAINT IF EXISTS fk_drivers_user_id;")
    op.execute("""
        ALTER TABLE drivers
            DROP COLUMN IF EXISTS user_id,
            DROP COLUMN IF EXISTS preferred_language,
            DROP COLUMN IF EXISTS eld_provider,
            DROP COLUMN IF EXISTS eld_driver_id;
    """)

    # Revert carriers columns
    op.execute("""
        ALTER TABLE carriers
            DROP COLUMN IF EXISTS email_provider,
            DROP COLUMN IF EXISTS email_config,
            DROP COLUMN IF EXISTS isolation_tier,
            DROP COLUMN IF EXISTS subscription_tier,
            DROP COLUMN IF EXISTS timezone,
            DROP COLUMN IF EXISTS fleet_size_estimate,
            DROP COLUMN IF EXISTS country,
            DROP COLUMN IF EXISTS stripe_customer_id;
    """)
    op.execute("ALTER TABLE carriers RENAME COLUMN email_address TO gmail_address;")
    op.execute("ALTER TABLE carriers RENAME COLUMN email_oauth TO gmail_oauth;")

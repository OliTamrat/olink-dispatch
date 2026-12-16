from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # ------------------------------------------------------------------ #
    # Database                                                             #
    # ------------------------------------------------------------------ #
    # Supabase transaction pooler (port 6543) — use this for FastAPI/Cloud Run.
    database_url: str

    # Supabase direct connection (port 5432) — use this for Alembic migrations only.
    # Supabase transaction pooler does not support DDL statements in migrations.
    # Find it in: Supabase Dashboard → Settings → Database → Connection string → URI
    database_direct_url: str = ""

    # ------------------------------------------------------------------ #
    # Supabase (Auth + Storage + Realtime)                                 #
    # ------------------------------------------------------------------ #
    supabase_url: str = ""
    supabase_anon_key: str = ""
    supabase_service_role_key: str = ""

    # ------------------------------------------------------------------ #
    # Google Cloud (project: olink-dispatch)                               #
    # ------------------------------------------------------------------ #
    google_project_id: str = ""
    google_application_credentials: str = ""
    gemini_api_key: str = ""
    maps_api_key: str = ""
    trimble_api_key: str = ""   # PC*MILER truck routing — server-side only
    # OpenRouteService — the truck routing provider actually in use. Free
    # tier, no card; `driving-hgv` routes against OSM height/weight limits.
    ors_api_key: str = ""

    # Gmail OAuth
    gmail_client_id: str = ""
    gmail_client_secret: str = ""
    gmail_redirect_uri: str = ""
    gmail_pubsub_topic: str = ""

    # ------------------------------------------------------------------ #
    # Twilio                                                               #
    # ------------------------------------------------------------------ #
    twilio_account_sid: str = ""
    twilio_auth_token: str = ""
    twilio_phone_number: str = ""
    twilio_messaging_service_sid: str = ""  # A2P campaign messaging service
    twilio_verify_service_sid: str = ""    # Twilio Verify -- driver OTP auth
    twilio_brand_sid: str = ""             # A2P 10DLC Brand SID from Twilio registration
    twilio_campaign_sid: str = ""          # A2P 10DLC Campaign SID

    # ------------------------------------------------------------------ #
    # App                                                                  #
    # ------------------------------------------------------------------ #
    env: str = "development"
    operator_phone: str = ""
    operator_email: str = ""
    operator_notify_cc: str = ""  # comma-separated extra notification recipients
    app_base_url: str = "https://dispatch.olinkgo.us"  # operator dashboard — used in notification email links
    cron_secret: str = ""  # shared secret for /gmail/watch/renew-all cron endpoint
    # The API runs its own daily jobs (subscription sweep, ADR-0018) off incoming
    # requests. Tests turn this off so requests never start background work.
    run_daily_jobs: bool = True
    # Deletes driver location history older than 90 days (ADR-0021), as the
    # Privacy Policy promises. Switched on by the owner on 2026-12-16; deletes
    # can't be undone.
    location_purge_enabled: bool = True
    # One push a day to the office phones when a CDL, medical card, registration,
    # inspection, insurance or service date is coming up (services/renewals.py).
    renewal_reminders_enabled: bool = True
    resend_api_key: str = ""  # Resend API key — resend.com
    resend_from_email: str = "dispatch@olinkgo.us"  # verified sender domain in Resend

    # Stripe billing (subscription renewal). Empty keys = billing disabled.
    stripe_secret_key: str = ""       # sk_live_… / sk_test_…
    stripe_webhook_secret: str = ""   # whsec_… (Stripe endpoint signing secret)
    stripe_price_starter: str = ""    # Monthly Price ID — Starter
    stripe_price_growth: str = ""     # Monthly Price ID — Growth
    stripe_price_enterprise: str = ""  # Monthly Price ID — Enterprise
    stripe_price_starter_yearly: str = ""     # Annual Price ID — Starter
    stripe_price_growth_yearly: str = ""      # Annual Price ID — Growth
    stripe_price_enterprise_yearly: str = ""  # Annual Price ID — Enterprise

    # Expo push notifications — optional access token for enhanced security.
    # Basic sends to the Expo push service work without it.
    expo_access_token: str = ""

    # ------------------------------------------------------------------ #
    # ELD Integrations                                                     #
    # ------------------------------------------------------------------ #
    # Ezlogz
    ezlogz_client_key: str = ""  # Integration partner key — request from Ezlogz support

    # Samsara — org-level bearer token (self-service from Samsara dashboard)
    samsara_api_token: str = ""

    # Motive (KeepTruckin) — carrier-level API key or OAuth access token
    motive_api_key: str = ""

    # ------------------------------------------------------------------ #
    # Microsoft 365 / Outlook mailbox (Microsoft Graph). Off until all three
    # are set from an Azure app registration. The redirect URI is the
    # dashboard page that finishes the sign-in: <dashboard>/settings/outlook
    # ------------------------------------------------------------------ #
    microsoft_client_id: str = ""
    microsoft_client_secret: str = ""
    microsoft_redirect_uri: str = ""

    # ------------------------------------------------------------------ #
    # QuickBooks Online (Intuit). Off until all three are set from an Intuit
    # developer app. Redirect URI: <dashboard>/settings/quickbooks
    # ------------------------------------------------------------------ #
    quickbooks_client_id: str = ""
    quickbooks_client_secret: str = ""
    quickbooks_redirect_uri: str = ""
    quickbooks_environment: str = "production"  # or "sandbox" for Intuit test companies

    # ------------------------------------------------------------------ #
    # FMCSA SAFER Web API                                                   #
    # ------------------------------------------------------------------ #
    fmcsa_api_key: str = ""  # FMCSA SAFER Web API key — https://mobile.fmcsa.dot.gov

    # ------------------------------------------------------------------ #
    # Load Board APIs                                                       #
    # ------------------------------------------------------------------ #
    lb123_api_key: str = ""       # 123Loadboard API key (free, no integration fees)
    # DAT and Truckstop partner access (src/integrations/loadboards.py). Unset
    # until Olink's partner applications are approved; the boards show as
    # "not connected" meanwhile.
    dat_client_id: str = ""
    dat_client_secret: str = ""
    truckstop_integration_id: str = ""
    # Truckstop load search (src/integrations/loadboards_truckstop.py). Off
    # until Truckstop's integration access is in place; even when on, a
    # carrier's search reaches Truckstop only after the owner saves the
    # carrier's own Truckstop login in Settings.
    loadboard_truckstop_enabled: bool = False
    # Truckstop's reference lists http://webservices.truckstop.com (staging
    # http://testws.truckstop.com:8080); its method samples call https. The
    # carrier's password is in the request body, so https is the default.
    truckstop_base_url: str = "https://webservices.truckstop.com"
    jwt_secret: str = "dev-secret-change-in-production"  # HS256 signing key for operator JWTs
    jwt_access_token_expire_hours: int = 720  # 30 days — drivers shouldn't re-login daily

    # ------------------------------------------------------------------ #
    # Prompt & model versioning                                            #
    # ------------------------------------------------------------------ #
    classifier_model_version: str = "gemini-2.5-flash"
    composer_model_version: str = "gemini-2.5-pro"
    classifier_prompt_version: str = "v1.0"
    composer_prompt_version: str = "v1.0"

    # Phase 4: Pipeline robustness — max retries before dead-letter
    max_processing_attempts: int = 3

    # Phase 6: SMS rate limiting
    sms_max_per_driver_per_day: int = 6    # cap outbound SMS per driver per day
    sms_cooldown_seconds: int = 600        # min seconds between SMS to same driver (10 min)

    # Phase 6: GPS battery posture — intervals returned by /driver/gps-config
    gps_active_interval_seconds: int = 30   # GPS reporting while load is in_transit + foreground
    gps_passive_interval_seconds: int = 300 # GPS reporting when no active load (5 min)

    # Phase 7: Token encryption at rest (AES-256-GCM)
    # Base64-encoded 32-byte key — store in Google Secret Manager for production.
    # If empty, encryption is a no-op (dev fallback).
    encryption_key: str = ""

    @property
    def async_database_url(self) -> str:
        """Pooler URL with asyncpg driver — for FastAPI SQLAlchemy engine."""
        return self.database_url.replace("postgresql://", "postgresql+asyncpg://", 1)

    @property
    def migration_database_url(self) -> str:
        """Direct (non-pooler) URL for Alembic migrations.

        Falls back to database_url if database_direct_url is not set,
        which works for local Postgres but NOT for Supabase pooler.
        """
        url = self.database_direct_url or self.database_url
        # Strip asyncpg driver prefix if present
        return url.replace("postgresql+asyncpg://", "postgresql://", 1)


settings = Settings()

"""Factory: get the correct EmailProvider instance for a carrier."""

from typing import Any

from src.integrations.email.base import EmailProvider
from src.integrations.email.gmail import GmailProvider
from src.integrations.email.imap import ImapProvider
from src.integrations.email.outlook import OutlookProvider


def get_email_provider(
    email_provider: Any,
    email_oauth: dict[str, Any] | None = None,
    email_config: dict[str, Any] | None = None,
) -> EmailProvider:
    """Return the correct EmailProvider for a carrier's email settings.

    Takes either the three settings, or the carrier itself as the only
    argument: get_email_provider(carrier).

    Args:
        email_provider: 'gmail' | 'outlook' | 'imap', or a Carrier
        email_oauth:    OAuth tokens for Gmail / Outlook
        email_config:   IMAP host/port config for generic providers

    Raises:
        ValueError: If email_provider is unknown or required config is missing.
    """
    if not isinstance(email_provider, str) and hasattr(email_provider, "email_provider"):
        carrier = email_provider
        email_provider = carrier.email_provider or "gmail"
        email_oauth = carrier.email_oauth
        email_config = getattr(carrier, "email_config", None)

    if email_provider == "gmail":
        if not email_oauth:
            raise ValueError("Gmail provider requires email_oauth tokens.")
        return GmailProvider(oauth_tokens=email_oauth)

    if email_provider == "outlook":
        if not email_oauth:
            raise ValueError("Outlook provider requires email_oauth tokens.")
        return OutlookProvider(oauth_tokens=email_oauth)

    if email_provider == "imap":
        if not email_config:
            raise ValueError("IMAP provider requires email_config (host, port, credentials).")
        return ImapProvider(config=email_config)

    raise ValueError(f"Unknown email provider: '{email_provider}'")

"""Factory: get the correct EmailProvider instance for a carrier."""

from typing import Any

from src.integrations.email.base import EmailProvider
from src.integrations.email.gmail import GmailProvider
from src.integrations.email.imap import ImapProvider
from src.integrations.email.outlook import OutlookProvider


def get_email_provider(
    email_provider: str,
    email_oauth: dict[str, Any] | None,
    email_config: dict[str, Any] | None,
) -> EmailProvider:
    """Return the correct EmailProvider for a carrier's email settings.

    Args:
        email_provider: 'gmail' | 'outlook' | 'imap'
        email_oauth:    OAuth tokens for Gmail / Outlook
        email_config:   IMAP host/port config for generic providers

    Raises:
        ValueError: If email_provider is unknown or required config is missing.
    """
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

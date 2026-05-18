"""Generic IMAP fallback implementation of EmailProvider.

For carriers using non-Google / non-Microsoft email (e.g. GoDaddy, custom Exchange).
Uses imaplib + smtplib from stdlib; no push support (falls back to polling).

Week 4+ implementation. Stub only.
"""

from typing import Any

from src.integrations.email.base import EmailProvider, EmailThread


class ImapProvider(EmailProvider):
    """Generic IMAP/SMTP provider.

    config dict expected:
      imap_host, imap_port, smtp_host, smtp_port, username, password, use_tls
    """

    def __init__(self, config: dict[str, Any]) -> None:
        self._config = config
        raise NotImplementedError("IMAP provider not yet implemented")

    def get_thread(self, thread_id: str) -> EmailThread:
        # IMAP doesn't have native thread IDs — group by In-Reply-To / References headers
        raise NotImplementedError

    def list_recent_threads(self, max_results: int = 10) -> list[dict[str, Any]]:
        raise NotImplementedError

    def send_reply(self, thread_id: str, to: str, subject: str, body: str) -> str:
        raise NotImplementedError

    def setup_push(self, push_endpoint: str) -> dict[str, Any]:
        # IMAP IDLE is the closest equivalent — not a true push
        # In practice: set up a polling cron job instead
        raise NotImplementedError("IMAP has no push support. Use polling cron instead.")

    def renew_push(self) -> dict[str, Any]:
        raise NotImplementedError

"""Abstract email provider interface.

Every email provider (Gmail, Outlook, IMAP) implements this protocol.
The rest of the application talks only to this interface — never to a
provider-specific class directly.
"""

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any


@dataclass
class AttachmentMeta:
    """A file on a message. The bytes are fetched on demand with get_attachment."""

    filename: str
    mime_type: str
    attachment_id: str
    size: int = 0


@dataclass
class EmailMessage:
    """Normalised email message — provider-agnostic."""

    provider_message_id: str
    provider_thread_id: str
    direction: str                  # 'inbound' | 'outbound'
    from_addr: str
    to_addr: str
    subject: str
    body_text: str
    body_html: str
    sent_at: str | None             # ISO-8601 or None
    label_ids: list[str]
    headers: dict[str, str] | None = None  # lowercased header name -> value (for auth checks)
    attachments: list[AttachmentMeta] = field(default_factory=list)


@dataclass
class EmailThread:
    provider_thread_id: str
    messages: list[EmailMessage]


class EmailProvider(ABC):
    """Abstract interface for dispatch inbox providers."""

    @abstractmethod
    def get_thread(self, thread_id: str) -> EmailThread:
        """Fetch all messages in a thread by provider thread ID."""
        ...

    @abstractmethod
    def list_recent_threads(self, max_results: int = 10) -> list[dict[str, Any]]:
        """Return a list of recent thread metadata dicts from the inbox."""
        ...

    @abstractmethod
    def send_reply(self, thread_id: str, to: str, subject: str, body: str) -> str:
        """Send a reply in an existing thread. Returns the sent message ID."""
        ...

    def send_with_attachments(
        self,
        to: str,
        subject: str,
        body: str,
        attachments: list[tuple[str, bytes, str]],
        thread_id: str | None = None,
    ) -> str:
        """Send a message carrying files. Returns the sent message ID.

        Not abstract: only Gmail implements it today, and making it abstract
        would break the Outlook and IMAP providers for a capability they do not
        yet need. Each attachment is (filename, bytes, content_type).
        """
        raise NotImplementedError(
            f"{type(self).__name__} cannot send attachments yet"
        )

    def get_attachment(self, message_id: str, attachment_id: str) -> bytes:
        """Download one attachment's bytes.

        Not abstract for the same reason as send_with_attachments: Gmail is the
        only provider that lists attachments today.
        """
        raise NotImplementedError(
            f"{type(self).__name__} cannot read attachments yet"
        )

    @abstractmethod
    def setup_push(self, push_endpoint: str) -> dict[str, Any]:
        """Register push/webhook notifications for new messages.

        Returns provider-specific metadata (e.g. historyId, subscription URL).
        """
        ...

    @abstractmethod
    def renew_push(self) -> dict[str, Any]:
        """Renew push notification registration (Gmail watch expires every 7 days)."""
        ...

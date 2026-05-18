"""Gmail API integration — OAuth flow, message fetch, send."""

import base64
from typing import Any

import structlog
from google.oauth2.credentials import Credentials
from googleapiclient.discovery import build

log = structlog.get_logger()

SCOPES = [
    "https://www.googleapis.com/auth/gmail.readonly",
    "https://www.googleapis.com/auth/gmail.send",
    "https://www.googleapis.com/auth/gmail.modify",
]


def build_service(oauth_tokens: dict[str, Any]) -> Any:
    """Build an authenticated Gmail API client from stored OAuth tokens."""
    creds = Credentials(
        token=oauth_tokens.get("access_token"),
        refresh_token=oauth_tokens.get("refresh_token"),
        token_uri="https://oauth2.googleapis.com/token",
        client_id=oauth_tokens.get("client_id"),
        client_secret=oauth_tokens.get("client_secret"),
        scopes=SCOPES,
    )
    return build("gmail", "v1", credentials=creds)


def get_message(service: Any, gmail_message_id: str) -> dict[str, Any]:
    """Fetch a single Gmail message by ID."""
    return service.users().messages().get(userId="me", id=gmail_message_id, format="full").execute()


def get_thread(service: Any, provider_thread_id: str) -> dict[str, Any]:
    """Fetch a full Gmail thread by ID."""
    return service.users().threads().get(userId="me", id=provider_thread_id, format="full").execute()


def send_message(service: Any, to: str, subject: str, body: str, thread_id: str) -> dict[str, Any]:
    """Send a reply email in an existing thread."""
    raw = base64.urlsafe_b64encode(
        f"To: {to}\r\nSubject: Re: {subject}\r\n\r\n{body}".encode()
    ).decode()
    return (
        service.users()
        .messages()
        .send(userId="me", body={"raw": raw, "threadId": thread_id})
        .execute()
    )


def watch_inbox(service: Any, pubsub_topic: str) -> dict[str, Any]:
    """Set up Gmail push notifications to a Pub/Sub topic.

    Expires after 7 days — must be renewed via cron.
    """
    return (
        service.users()
        .watch(userId="me", body={"topicName": pubsub_topic, "labelIds": ["INBOX"]})
        .execute()
    )


def extract_body(payload: dict[str, Any]) -> tuple[str, str]:
    """Extract plain text and HTML body from a Gmail message payload.

    Returns (body_text, body_html).
    """
    body_text = ""
    body_html = ""

    def _decode(data: str) -> str:
        return base64.urlsafe_b64decode(data + "==").decode("utf-8", errors="replace")

    parts = payload.get("parts", [])
    if not parts:
        # Single-part message
        mime = payload.get("mimeType", "")
        data = payload.get("body", {}).get("data", "")
        if mime == "text/plain":
            body_text = _decode(data)
        elif mime == "text/html":
            body_html = _decode(data)
        return body_text, body_html

    for part in parts:
        mime = part.get("mimeType", "")
        data = part.get("body", {}).get("data", "")
        if mime == "text/plain" and data:
            body_text = _decode(data)
        elif mime == "text/html" and data:
            body_html = _decode(data)

    return body_text, body_html

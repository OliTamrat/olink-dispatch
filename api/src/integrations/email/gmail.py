"""Gmail API implementation of EmailProvider."""

import base64
from typing import Any

import structlog

from src.integrations.email.base import EmailMessage, EmailProvider, EmailThread

log = structlog.get_logger()

SCOPES = [
    "https://www.googleapis.com/auth/gmail.readonly",
    "https://www.googleapis.com/auth/gmail.send",
    "https://www.googleapis.com/auth/gmail.modify",
]


class GmailProvider(EmailProvider):
    def __init__(self, oauth_tokens: dict[str, Any]) -> None:
        from google.oauth2.credentials import Credentials
        from googleapiclient.discovery import build

        creds = Credentials(
            token=oauth_tokens.get("access_token"),
            refresh_token=oauth_tokens.get("refresh_token"),
            token_uri="https://oauth2.googleapis.com/token",
            client_id=oauth_tokens.get("client_id"),
            client_secret=oauth_tokens.get("client_secret"),
            scopes=SCOPES,
        )
        self._service = build("gmail", "v1", credentials=creds)

    def get_thread(self, thread_id: str) -> EmailThread:
        raw = (
            self._service.users()
            .threads()
            .get(userId="me", id=thread_id, format="full")
            .execute()
        )
        messages = [self._normalise_message(m) for m in raw.get("messages", [])]
        return EmailThread(provider_thread_id=thread_id, messages=messages)

    def list_recent_threads(self, max_results: int = 10) -> list[dict[str, Any]]:
        resp = (
            self._service.users()
            .threads()
            .list(userId="me", labelIds=["INBOX"], maxResults=max_results)
            .execute()
        )
        return resp.get("threads", [])

    def send_reply(self, thread_id: str, to: str, subject: str, body: str) -> str:
        raw = base64.urlsafe_b64encode(
            f"To: {to}\r\nSubject: Re: {subject}\r\n\r\n{body}".encode()
        ).decode()
        result = (
            self._service.users()
            .messages()
            .send(userId="me", body={"raw": raw, "threadId": thread_id})
            .execute()
        )
        return result["id"]

    def setup_push(self, push_endpoint: str) -> dict[str, Any]:
        """Gmail uses Pub/Sub, not a direct HTTP endpoint.

        push_endpoint here is the Pub/Sub topic name:
          projects/{project}/topics/{topic}
        """
        return (
            self._service.users()
            .watch(userId="me", body={"topicName": push_endpoint, "labelIds": ["INBOX"]})
            .execute()
        )

    def renew_push(self) -> dict[str, Any]:
        """Re-call setup_push with the stored topic. Gmail watch expires every 7 days."""
        raise NotImplementedError("Call setup_push with the stored GMAIL_PUBSUB_TOPIC")

    # ------------------------------------------------------------------ #
    # Internal helpers                                                     #
    # ------------------------------------------------------------------ #

    def _normalise_message(self, raw_msg: dict[str, Any]) -> EmailMessage:
        headers = {
            h["name"].lower(): h["value"]
            for h in raw_msg.get("payload", {}).get("headers", [])
        }
        body_text, body_html = self._extract_body(raw_msg.get("payload", {}))
        label_ids: list[str] = raw_msg.get("labelIds", [])
        direction = "outbound" if "SENT" in label_ids else "inbound"
        return EmailMessage(
            provider_message_id=raw_msg.get("id", ""),
            provider_thread_id=raw_msg.get("threadId", ""),
            direction=direction,
            from_addr=headers.get("from", ""),
            to_addr=headers.get("to", ""),
            subject=headers.get("subject", ""),
            body_text=body_text,
            body_html=body_html,
            sent_at=headers.get("date"),
            label_ids=label_ids,
        )

    @staticmethod
    def _extract_body(payload: dict[str, Any]) -> tuple[str, str]:
        body_text = ""
        body_html = ""

        def _decode(data: str) -> str:
            return base64.urlsafe_b64decode(data + "==").decode("utf-8", errors="replace")

        parts = payload.get("parts", [])
        if not parts:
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

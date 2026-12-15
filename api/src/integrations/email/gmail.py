"""Gmail API implementation of EmailProvider."""

import base64
from email import encoders
from email.mime.base import MIMEBase
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from typing import Any

import structlog

from src.integrations.email.base import (
    AttachmentMeta,
    EmailMessage,
    EmailProvider,
    EmailThread,
)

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
        # A real MIME message, so accents (Spanish drafts) arrive intact, and
        # one "Re:" only: callers often pass a subject that already has it.
        message = MIMEText(body, "plain", "utf-8")
        message["To"] = to
        message["Subject"] = subject if subject.lower().startswith("re:") else f"Re: {subject}"
        raw = base64.urlsafe_b64encode(message.as_bytes()).decode()
        result = (
            self._service.users()
            .messages()
            .send(userId="me", body={"raw": raw, "threadId": thread_id})
            .execute()
        )
        return result["id"]

    def send_with_attachments(
        self,
        to: str,
        subject: str,
        body: str,
        attachments: list[tuple[str, bytes, str]],
        thread_id: str | None = None,
    ) -> str:
        """Send a MIME message with files attached.

        send_reply builds a bare RFC 822 string, which cannot carry a file. A
        broker asking for the POD wants the document itself: a signed link
        expires, and the dispatcher is usually answering a dispute weeks after
        delivery. The bytes travel with the message so the broker can file it.
        """
        message = MIMEMultipart()
        message["To"] = to
        message["Subject"] = subject
        message.attach(MIMEText(body, "plain", "utf-8"))

        for filename, data, content_type in attachments:
            maintype, _, subtype = content_type.partition("/")
            part = MIMEBase(maintype or "application", subtype or "octet-stream")
            part.set_payload(data)
            encoders.encode_base64(part)
            part.add_header("Content-Disposition", "attachment", filename=filename)
            message.attach(part)

        raw = base64.urlsafe_b64encode(message.as_bytes()).decode()
        payload: dict[str, Any] = {"raw": raw}
        if thread_id:
            payload["threadId"] = thread_id

        result = self._service.users().messages().send(userId="me", body=payload).execute()
        return str(result["id"])

    def list_history(self, start_history_id: str) -> list[dict[str, Any]]:
        """Return thread IDs that had new messages added since start_history_id.

        Uses the Gmail History API instead of listing all recent threads, so we
        only process the exact threads that triggered the Pub/Sub notification.
        Returns [] on any error so the caller can fall back to list_recent_threads.
        """
        try:
            resp = (
                self._service.users()
                .history()
                .list(
                    userId="me",
                    startHistoryId=start_history_id,
                    historyTypes=["messageAdded"],
                    labelId="INBOX",
                )
                .execute()
            )
            thread_ids: set[str] = set()
            for record in resp.get("history", []):
                for added in record.get("messagesAdded", []):
                    tid = added.get("message", {}).get("threadId")
                    if tid:
                        thread_ids.add(tid)
            return [{"id": tid} for tid in thread_ids]
        except Exception as exc:
            log.warning("gmail_history_api_error", error=str(exc))
            return []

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
            headers=headers,
            attachments=self._extract_attachments(raw_msg.get("payload", {})),
        )

    def get_attachment(self, message_id: str, attachment_id: str) -> bytes:
        raw = (
            self._service.users()
            .messages()
            .attachments()
            .get(userId="me", messageId=message_id, id=attachment_id)
            .execute()
        )
        return base64.urlsafe_b64decode(raw.get("data", "") + "==")

    @staticmethod
    def _extract_attachments(payload: dict[str, Any]) -> list[AttachmentMeta]:
        """List the files on a message (any part with a filename and an attachment id).

        Inline images in signatures also come through here; callers filter by type.
        """
        found: list[AttachmentMeta] = []

        def _walk(part: dict[str, Any]) -> None:
            if not isinstance(part, dict):
                return
            body = part.get("body", {}) or {}
            filename = part.get("filename") or ""
            attachment_id = body.get("attachmentId") or ""
            if filename and attachment_id:
                found.append(
                    AttachmentMeta(
                        filename=filename,
                        mime_type=(part.get("mimeType") or "").lower(),
                        attachment_id=attachment_id,
                        size=int(body.get("size") or 0),
                    )
                )
            for sub in part.get("parts", []) or []:
                _walk(sub)

        _walk(payload)
        return found

    @staticmethod
    def _extract_body(payload: dict[str, Any]) -> tuple[str, str]:
        """Extract plain-text and HTML body from a Gmail message payload.

        Gmail wraps forwarded emails in nested multipart containers, e.g.:
          multipart/mixed
            └─ multipart/alternative   (no "data" here — must recurse)
                 ├─ text/plain
                 └─ text/html
        We recurse into any multipart/* part to find the actual body parts.
        """
        body_text = ""
        body_html = ""

        def _decode(data: str) -> str:
            return base64.urlsafe_b64decode(data + "==").decode("utf-8", errors="replace")

        def _walk(part: dict[str, Any]) -> None:
            nonlocal body_text, body_html
            if not isinstance(part, dict):
                return
            mime = part.get("mimeType", "")
            data = part.get("body", {}).get("data", "")
            if part.get("filename"):
                # An attached .txt or .html file is a document, not the message body.
                return

            if mime == "text/plain" and data and not body_text:
                body_text = _decode(data)
            elif mime == "text/html" and data and not body_html:
                body_html = _decode(data)
            elif mime.startswith("multipart/"):
                for sub in part.get("parts", []):
                    _walk(sub)

        _walk(payload)
        return body_text, body_html

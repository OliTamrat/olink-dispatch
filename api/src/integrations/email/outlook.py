"""Outlook and Microsoft 365 inboxes, through Microsoft Graph.

The owner signs in with Microsoft once (src/routes/mailbox_api.py). Dispatch
keeps only the refresh token, encrypted, in `carrier.email_config`, and asks
Microsoft for a short-lived access token when it needs one. Nothing else about
the account is stored.

Graph has no push that reaches Cloud Run without a public webhook per tenant,
so Outlook is read the same way as IMAP: the mailbox poll
(src/services/mailbox_poll.py) asks for mail received since the last check.

Ids are Graph's immutable ids, so a message keeps its id when the owner files
it in another folder.
"""

from __future__ import annotations

import base64
import time
from datetime import datetime
from typing import Any

import httpx
import structlog

from src.config import settings
from src.integrations.email.base import AttachmentMeta, EmailMessage, EmailProvider, EmailThread
from src.integrations.email.imap import MailboxConnectError, MailboxLoginError
from src.services.encryption import decrypt, encrypt
from src.utils.time import utcnow

log = structlog.get_logger()

GRAPH = "https://graph.microsoft.com/v1.0"
AUTHORIZE_URL = "https://login.microsoftonline.com/common/oauth2/v2.0/authorize"
TOKEN_URL = "https://login.microsoftonline.com/common/oauth2/v2.0/token"
SCOPES = " ".join([
    "offline_access",
    "https://graph.microsoft.com/User.Read",
    "https://graph.microsoft.com/Mail.ReadWrite",
    "https://graph.microsoft.com/Mail.Send",
])
PREFER = 'outlook.body-content-type="text", IdType="ImmutableId"'
# Graph takes a file up to 3 MB in one request; bigger files go in pieces.
SMALL_FILE = 3 * 1024 * 1024
CHUNK = 320 * 1024 * 10  # pieces must be multiples of 320 KiB
THREAD_FIELDS = (
    "id,conversationId,subject,from,toRecipients,receivedDateTime,sentDateTime,"
    "body,internetMessageHeaders,hasAttachments,isDraft"
)

# Access tokens live about an hour; keep them per mailbox so every send and
# check doesn't go back to Microsoft.
_ACCESS: dict[str, tuple[str, float]] = {}


def outlook_configured() -> bool:
    return bool(
        settings.microsoft_client_id
        and settings.microsoft_client_secret
        and settings.microsoft_redirect_uri
    )


def _token_request(data: dict[str, str], client: httpx.Client | None = None) -> dict[str, Any]:
    form = {
        "client_id": settings.microsoft_client_id,
        "client_secret": settings.microsoft_client_secret,
        "scope": SCOPES,
        **data,
    }
    try:
        if client is not None:
            resp = client.post(TOKEN_URL, data=form)
        else:
            with httpx.Client(timeout=20) as c:
                resp = c.post(TOKEN_URL, data=form)
    except httpx.HTTPError as e:
        raise MailboxConnectError(f"microsoft token: {type(e).__name__}") from None
    if resp.status_code == 200:
        return resp.json()  # type: ignore[no-any-return]
    try:
        error = resp.json().get("error", "")
    except ValueError:
        error = ""
    log.warning("outlook_token_refused", status=resp.status_code, error=error)
    if error in ("invalid_grant", "interaction_required", "consent_required", "invalid_client"):
        raise MailboxLoginError(error)
    raise MailboxConnectError(f"microsoft token {resp.status_code}")


def exchange_code(code: str, client: httpx.Client | None = None) -> dict[str, Any]:
    """Trade the sign-in code for tokens. Raises MailboxLoginError if refused."""
    return _token_request(
        {
            "grant_type": "authorization_code",
            "code": code,
            "redirect_uri": settings.microsoft_redirect_uri,
        },
        client,
    )


def mailbox_address(access_token: str, client: httpx.Client | None = None) -> str:
    """The signed-in account's email address."""
    headers = {"Authorization": f"Bearer {access_token}"}
    params = {"$select": "mail,userPrincipalName"}
    try:
        if client is not None:
            resp = client.get(f"{GRAPH}/me", params=params, headers=headers)
        else:
            with httpx.Client(timeout=20) as c:
                resp = c.get(f"{GRAPH}/me", params=params, headers=headers)
    except httpx.HTTPError as e:
        raise MailboxConnectError(f"graph me: {type(e).__name__}") from None
    if resp.status_code != 200:
        raise MailboxConnectError(f"graph me {resp.status_code}")
    me = resp.json()
    return str(me.get("mail") or me.get("userPrincipalName") or "").strip().lower()


def _addr(field: Any) -> str:
    if not isinstance(field, dict):
        return ""
    return str((field.get("emailAddress") or {}).get("address") or "").strip()


def _when(value: Any) -> float:
    if not value:
        return 0.0
    try:
        return datetime.fromisoformat(str(value).replace("Z", "+00:00")).timestamp()
    except ValueError:
        return 0.0


class OutlookProvider(EmailProvider):
    """Microsoft Graph email provider for Outlook.com and Microsoft 365 inboxes."""

    def __init__(self, config: dict[str, Any], client: httpx.Client | None = None) -> None:
        enc = config.get("refresh_token_enc")
        if not enc:
            raise ValueError("Outlook mailbox is not signed in.")
        self._address = str(config.get("address") or "").strip().lower()
        self._refresh_token = decrypt(enc)
        self._key = str(config.get("_carrier") or self._address)
        self._http = client or httpx.Client(timeout=30)
        # Set when Microsoft hands back a new refresh token; the caller saves it.
        self.new_refresh_token_enc: str | None = None

    # ------------------------------------------------------------------ auth

    def _access_token(self) -> str:
        cached = _ACCESS.get(self._key)
        if cached and cached[1] > time.time() + 60:
            return cached[0]
        data = _token_request(
            {"grant_type": "refresh_token", "refresh_token": self._refresh_token}, self._http
        )
        token = str(data["access_token"])
        _ACCESS[self._key] = (token, time.time() + int(data.get("expires_in") or 3600))
        rotated = data.get("refresh_token")
        if rotated and rotated != self._refresh_token:
            self._refresh_token = str(rotated)
            self.new_refresh_token_enc = encrypt(self._refresh_token)
        return token

    def _call(
        self,
        method: str,
        path: str,
        *,
        params: dict[str, Any] | None = None,
        json: Any = None,
        ok: tuple[int, ...] = (200, 201, 202, 204),
    ) -> httpx.Response:
        url = path if path.startswith("http") else f"{GRAPH}{path}"
        for attempt in (1, 2):
            headers = {"Authorization": f"Bearer {self._access_token()}", "Prefer": PREFER}
            try:
                resp = self._http.request(method, url, params=params, json=json, headers=headers)
            except httpx.HTTPError as e:
                raise MailboxConnectError(f"graph: {type(e).__name__}") from None
            if resp.status_code == 401 and attempt == 1:
                _ACCESS.pop(self._key, None)  # token revoked or expired early; get a new one
                continue
            if resp.status_code in ok:
                return resp
            if resp.status_code in (401, 403):
                raise MailboxLoginError(f"graph {resp.status_code}")
            raise MailboxConnectError(f"graph {method} {resp.status_code}")
        raise MailboxConnectError("graph: unreachable")  # pragma: no cover

    def check_login(self) -> str:
        """Read the account's address; raises if the sign-in no longer works."""
        resp = self._call("GET", "/me", params={"$select": "mail,userPrincipalName"})
        me = resp.json()
        return str(me.get("mail") or me.get("userPrincipalName") or "").strip().lower()

    # ------------------------------------------------------------------ read

    def list_new(
        self, cursor: str | None, seen_ids: list[str], max_threads: int = 20
    ) -> dict[str, Any]:
        """Conversations with inbox mail received since `cursor`.

        The first call (no cursor) only marks where the inbox stands. Graph
        times are to the second, so the check asks for mail at or after the
        cursor and skips the ids already seen at that second.
        """
        inbox = "/me/mailFolders/inbox/messages"
        if not cursor:
            resp = self._call("GET", inbox, params={
                "$top": "1", "$orderby": "receivedDateTime desc",
                "$select": "id,receivedDateTime",
            })
            newest = resp.json().get("value") or []
            if newest:
                return {
                    "threads": [],
                    "cursor": newest[0].get("receivedDateTime"),
                    "cursor_ids": [newest[0].get("id")],
                }
            now = utcnow().strftime("%Y-%m-%dT%H:%M:%SZ")  # naive UTC
            return {"threads": [], "cursor": now, "cursor_ids": []}

        resp = self._call("GET", inbox, params={
            "$filter": f"receivedDateTime ge {cursor}",
            "$orderby": "receivedDateTime asc",
            "$top": "50",
            "$select": "id,conversationId,receivedDateTime",
        })
        seen = set(seen_ids or [])
        threads: list[str] = []
        new_cursor, new_ids = cursor, list(seen_ids or [])
        for msg in resp.json().get("value") or []:
            mid, conv, when = msg.get("id"), msg.get("conversationId"), msg.get("receivedDateTime")
            if not mid or mid in seen:
                continue
            if conv and conv not in threads:
                if len(threads) >= max_threads:
                    break  # the rest waits for the next check
                threads.append(conv)
            if when != new_cursor:
                new_cursor, new_ids = when, []
            new_ids.append(mid)
        return {
            "threads": [{"id": t} for t in threads],
            "cursor": new_cursor,
            "cursor_ids": new_ids[-50:],
        }

    def list_recent_threads(self, max_results: int = 10) -> list[dict[str, Any]]:
        resp = self._call("GET", "/me/mailFolders/inbox/messages", params={
            "$top": str(max(1, min(max_results * 2, 50))),
            "$orderby": "receivedDateTime desc",
            "$select": "id,conversationId",
        })
        out: list[str] = []
        for msg in resp.json().get("value") or []:
            conv = msg.get("conversationId")
            if conv and conv not in out:
                out.append(conv)
            if len(out) >= max_results:
                break
        return [{"id": c} for c in out]

    def _conversation(self, thread_id: str, fields: str) -> list[dict[str, Any]]:
        safe = thread_id.replace("'", "''")
        resp = self._call("GET", "/me/messages", params={
            "$filter": f"conversationId eq '{safe}'",
            "$top": "50",
            "$select": fields,
        })
        rows = [m for m in resp.json().get("value") or [] if not m.get("isDraft")]
        rows.sort(key=lambda m: _when(m.get("receivedDateTime") or m.get("sentDateTime")))
        return rows

    def _attachments(self, message_id: str) -> list[AttachmentMeta]:
        resp = self._call("GET", f"/me/messages/{message_id}/attachments", params={
            "$select": "id,name,contentType,size",
        })
        out: list[AttachmentMeta] = []
        for a in resp.json().get("value") or []:
            kind = a.get("@odata.type", "#microsoft.graph.fileAttachment")
            if kind != "#microsoft.graph.fileAttachment":
                continue  # a forwarded email or calendar item, not a file
            out.append(AttachmentMeta(
                filename=str(a.get("name") or "attachment"),
                mime_type=str(a.get("contentType") or "application/octet-stream"),
                attachment_id=str(a.get("id")),
                size=int(a.get("size") or 0),
            ))
        return out

    def get_thread(self, thread_id: str) -> EmailThread:
        messages: list[EmailMessage] = []
        for m in self._conversation(thread_id, THREAD_FIELDS):
            frm = _addr(m.get("from"))
            to = ", ".join(a for a in (_addr(r) for r in m.get("toRecipients") or []) if a)
            body = m.get("body") or {}
            text = str(body.get("content") or "")
            is_html = str(body.get("contentType") or "").lower() == "html"
            headers = {
                str(h.get("name", "")).lower(): str(h.get("value", ""))
                for h in m.get("internetMessageHeaders") or []
                if h.get("name")
            } or None
            mid = str(m.get("id"))
            messages.append(EmailMessage(
                provider_message_id=mid,
                provider_thread_id=thread_id,
                direction="outbound" if frm.lower() == self._address else "inbound",
                from_addr=frm,
                to_addr=to,
                subject=str(m.get("subject") or ""),
                body_text="" if is_html else text,
                body_html=text if is_html else "",
                sent_at=m.get("receivedDateTime") or m.get("sentDateTime"),
                label_ids=[],
                headers=headers,
                attachments=self._attachments(mid) if m.get("hasAttachments") else [],
            ))
        return EmailThread(provider_thread_id=thread_id, messages=messages)

    def get_attachment(self, message_id: str, attachment_id: str) -> bytes:
        resp = self._call("GET", f"/me/messages/{message_id}/attachments/{attachment_id}/$value")
        return resp.content

    # ------------------------------------------------------------------ send

    def _reply_draft(self, thread_id: str) -> str | None:
        rows = self._conversation(thread_id, "id,receivedDateTime,sentDateTime,isDraft")
        if not rows:
            return None
        resp = self._call("POST", f"/me/messages/{rows[-1]['id']}/createReply", json={})
        return str(resp.json()["id"])

    def _draft(self, to: str, subject: str, body: str, thread_id: str | None) -> str:
        recipients = [{"emailAddress": {"address": a.strip()}} for a in to.split(",") if a.strip()]
        if not recipients:
            raise ValueError("No recipient.")
        draft_id = self._reply_draft(thread_id) if thread_id else None
        content = {"contentType": "Text", "content": body}
        if draft_id:
            # The reply keeps Outlook's own "RE:" subject so it stays in the conversation.
            self._call("PATCH", f"/me/messages/{draft_id}", json={
                "toRecipients": recipients, "body": content,
            })
            return draft_id
        resp = self._call("POST", "/me/messages", json={
            "subject": subject, "body": content, "toRecipients": recipients,
        })
        return str(resp.json()["id"])

    def _attach(self, draft_id: str, name: str, data: bytes, content_type: str) -> None:
        if len(data) <= SMALL_FILE:
            self._call("POST", f"/me/messages/{draft_id}/attachments", json={
                "@odata.type": "#microsoft.graph.fileAttachment",
                "name": name,
                "contentType": content_type,
                "contentBytes": base64.b64encode(data).decode("ascii"),
            })
            return
        resp = self._call(
            "POST", f"/me/messages/{draft_id}/attachments/createUploadSession",
            json={"AttachmentItem": {"attachmentType": "file", "name": name, "size": len(data)}},
        )
        upload_url = resp.json()["uploadUrl"]
        total = len(data)
        for start in range(0, total, CHUNK):
            piece = data[start:start + CHUNK]
            end = start + len(piece) - 1
            try:
                # The upload address carries its own permission; no sign-in header.
                put = self._http.put(upload_url, content=piece, headers={
                    "Content-Length": str(len(piece)),
                    "Content-Range": f"bytes {start}-{end}/{total}",
                })
            except httpx.HTTPError as e:
                raise MailboxConnectError(f"graph upload: {type(e).__name__}") from None
            if put.status_code not in (200, 201):
                raise MailboxConnectError(f"graph upload {put.status_code}")

    def _send_draft(self, draft_id: str) -> str:
        self._call("POST", f"/me/messages/{draft_id}/send")
        return draft_id

    def _discard(self, draft_id: str) -> None:
        try:
            self._call("DELETE", f"/me/messages/{draft_id}")
        except (MailboxConnectError, MailboxLoginError):
            log.warning("outlook_draft_not_removed")

    def send_reply(self, thread_id: str, to: str, subject: str, body: str) -> str:
        draft_id = self._draft(to, subject, body, thread_id)
        return self._send_draft(draft_id)

    def send_with_attachments(
        self,
        to: str,
        subject: str,
        body: str,
        attachments: list[tuple[str, bytes, str]],
        thread_id: str | None = None,
    ) -> str:
        draft_id = self._draft(to, subject, body, thread_id)
        try:
            for name, data, content_type in attachments:
                self._attach(draft_id, name, data, content_type)
        except Exception:
            self._discard(draft_id)  # never leave a half-built draft behind
            raise
        return self._send_draft(draft_id)

    # ------------------------------------------------------------------ push

    def setup_push(self, push_endpoint: str) -> dict[str, Any]:
        return {"mode": "poll"}

    def renew_push(self) -> dict[str, Any]:
        return {"mode": "poll"}

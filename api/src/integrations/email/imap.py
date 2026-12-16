"""IMAP/SMTP implementation of EmailProvider.

For carriers whose dispatch inbox is not Gmail or Microsoft 365: Yahoo, iCloud,
AOL, Zoho, GoDaddy and most web hosts. It uses only the standard library
(imaplib + smtplib), reads the INBOX and sends through the account's own SMTP
server, so a reply leaves from the carrier's own address.

IMAP has no push, so new mail is found by polling (src/services/mailbox_poll.py).

Threads: IMAP has no thread id. A thread is keyed by its root Message-ID, the
first id in References, else In-Reply-To, else the message's own id. Ids are
prefixed with the carrier so two carriers who get the same broker email never
share a row. (Since 0045 thread ids are unique per carrier and message ids per
thread, so the prefix is no longer required for that; it stays so ids already
stored keep matching.)

config (Carrier.email_config):
  address, username, password_enc (encrypted with src.services.encryption),
  imap_host, imap_port, smtp_host, smtp_port, last_uid, uidvalidity.
  "_carrier" is added by the factory and never stored.
"""

from __future__ import annotations

import contextlib
import email
import email.policy
import hashlib
import imaplib
import re
import smtplib
import ssl
from email.message import EmailMessage as MimeMessage
from email.utils import formatdate, getaddresses, make_msgid, parseaddr
from typing import Any

import structlog

from src.integrations.email.base import (
    AttachmentMeta,
    EmailMessage,
    EmailProvider,
    EmailThread,
)

log = structlog.get_logger()

TIMEOUT_S = 20
MAX_THREAD_MESSAGES = 50
_ID_RE = re.compile(r"<[^<>\s\"\\]+>")
_HEADER_FIELDS = (
    "(BODY.PEEK[HEADER.FIELDS (MESSAGE-ID REFERENCES IN-REPLY-TO FROM DATE SUBJECT)])"
)


class MailboxLoginError(Exception):
    """The server refused the address and password (or app password)."""


class MailboxConnectError(Exception):
    """The server could not be reached or did not speak IMAP/SMTP over TLS."""


def _ids(value: Any) -> list[str]:
    return _ID_RE.findall(str(value or ""))


def root_message_id(msg: Any) -> str:
    """The id that keys a message's thread."""
    refs = _ids(msg.get("References"))
    if refs:
        return refs[0]
    reply_to = _ids(msg.get("In-Reply-To"))
    if reply_to:
        return reply_to[0]
    own = _ids(msg.get("Message-ID"))
    if own:
        return own[0]
    # No id at all (rare, usually spam): key it on what we have.
    digest = hashlib.sha1(
        f"{msg.get('From', '')}|{msg.get('Date', '')}|{msg.get('Subject', '')}".encode()
    ).hexdigest()[:20]
    return f"<no-id-{digest}@olink>"


class ImapProvider(EmailProvider):
    def __init__(self, config: dict[str, Any]) -> None:
        from src.services.encryption import decrypt

        self._cfg = config
        self.address = (config.get("address") or config.get("username") or "").strip().lower()
        self._username = config.get("username") or self.address
        enc = config.get("password_enc")
        self._password = decrypt(enc) if enc else (config.get("password") or "")
        self._imap_host = config.get("imap_host") or ""
        self._imap_port = int(config.get("imap_port") or 993)
        self._smtp_host = config.get("smtp_host") or ""
        self._smtp_port = int(config.get("smtp_port") or 465)
        if not (self._imap_host and self._smtp_host and self._password and self._username):
            raise ValueError("IMAP provider requires host, address and password in email_config.")
        self._key = config.get("_carrier") or "anon"

    # ------------------------------------------------------------------ ids

    def thread_key(self, root_id: str) -> str:
        return f"imap:{self._key}:{root_id}"

    def message_key(self, message_id: str) -> str:
        return f"imap:{self._key}:{message_id}"

    @staticmethod
    def _strip_key(key: str) -> str:
        # "imap:<carrier id>:<id>" -> "<id>"
        parts = key.split(":", 2)
        return parts[2] if len(parts) == 3 and parts[0] == "imap" else key

    # ---------------------------------------------------------- connections

    def _imap(self) -> imaplib.IMAP4_SSL:
        ctx = ssl.create_default_context()
        try:
            conn = imaplib.IMAP4_SSL(
                self._imap_host, self._imap_port, ssl_context=ctx, timeout=TIMEOUT_S
            )
        except (OSError, imaplib.IMAP4.error) as e:
            raise MailboxConnectError(str(e)[:200]) from None
        try:
            conn.login(self._username, self._password)
        except imaplib.IMAP4.error as e:
            _logout(conn)
            raise MailboxLoginError(str(e)[:200]) from None
        typ, _ = conn.select("INBOX", readonly=True)
        if typ != "OK":
            _logout(conn)
            raise MailboxConnectError("INBOX could not be opened")
        return conn

    def _smtp(self) -> smtplib.SMTP:
        ctx = ssl.create_default_context()
        try:
            if self._smtp_port == 465:
                conn: smtplib.SMTP = smtplib.SMTP_SSL(
                    self._smtp_host, self._smtp_port, context=ctx, timeout=TIMEOUT_S
                )
            else:
                conn = smtplib.SMTP(self._smtp_host, self._smtp_port, timeout=TIMEOUT_S)
                conn.starttls(context=ctx)
        except (OSError, smtplib.SMTPException) as e:
            raise MailboxConnectError(str(e)[:200]) from None
        try:
            conn.login(self._username, self._password)
        except smtplib.SMTPAuthenticationError as e:
            _quit(conn)
            raise MailboxLoginError(str(e)[:200]) from None
        except smtplib.SMTPException as e:
            _quit(conn)
            raise MailboxConnectError(str(e)[:200]) from None
        return conn

    def check_login(self) -> None:
        """Sign in to both servers and sign out. Sends nothing."""
        _logout(self._imap())
        _quit(self._smtp())

    # -------------------------------------------------------------- reading

    def _fetch(self, conn: imaplib.IMAP4_SSL, uids: list[bytes]) -> list[tuple[int, Any]]:
        out: list[tuple[int, Any]] = []
        for uid in uids:
            typ, data = conn.uid("FETCH", uid, "(BODY.PEEK[])")
            if typ != "OK" or not data or not isinstance(data[0], tuple):
                continue
            parsed = email.message_from_bytes(data[0][1], policy=email.policy.default)
            out.append((int(uid), parsed))
        return out

    def _normalise(self, uid: int, msg: Any) -> EmailMessage:
        from_addr = str(msg.get("From", ""))
        sender = parseaddr(from_addr)[1].lower()
        direction = "outbound" if self.address and sender == self.address else "inbound"
        body_text, body_html = "", ""
        attachments: list[AttachmentMeta] = []
        index = 0
        for part in msg.walk():
            if part.is_multipart():
                continue
            index += 1
            filename = part.get_filename()
            ctype = (part.get_content_type() or "").lower()
            if filename:
                payload = part.get_payload(decode=True) or b""
                attachments.append(
                    AttachmentMeta(
                        filename=filename, mime_type=ctype,
                        attachment_id=str(index), size=len(payload),
                    )
                )
                continue
            if ctype == "text/plain" and not body_text:
                body_text = _text_of(part)
            elif ctype == "text/html" and not body_html:
                body_html = _text_of(part)
        own_id = (_ids(msg.get("Message-ID")) or [f"<uid-{uid}@{self._imap_host}>"])[0]
        headers = {k.lower(): str(v) for k, v in msg.items()}
        return EmailMessage(
            provider_message_id=self.message_key(own_id),
            provider_thread_id=self.thread_key(root_message_id(msg)),
            direction=direction,
            from_addr=from_addr,
            to_addr=str(msg.get("To", "")),
            subject=str(msg.get("Subject", "")),
            body_text=body_text,
            body_html=body_html,
            sent_at=str(msg.get("Date")) if msg.get("Date") else None,
            label_ids=["INBOX"],
            headers=headers,
            attachments=attachments,
        )

    def list_new(
        self, last_uid: int, uidvalidity: str | None, max_results: int = 20
    ) -> dict[str, Any]:
        """Threads with mail newer than last_uid.

        Returns {"threads": [{"id": thread_key}], "last_uid": int, "uidvalidity": str}.
        A first run, or a mailbox whose UIDVALIDITY changed, starts at the newest
        max_results messages instead of replaying the whole inbox.
        """
        conn = self._imap()
        try:
            validity = _uidvalidity(conn)
            if uidvalidity and validity and validity != uidvalidity:
                last_uid = 0
            if last_uid > 0:
                typ, data = conn.uid("SEARCH", None, f"UID {last_uid + 1}:*")
            else:
                typ, data = conn.uid("SEARCH", None, "ALL")
            uids = data[0].split() if typ == "OK" and data and data[0] else []
            # "N:*" always returns the newest message, even when it is <= N.
            uids = [u for u in uids if int(u) > last_uid][-max_results:]
            threads: list[dict[str, Any]] = []
            seen: set[str] = set()
            newest = last_uid
            for uid in uids:
                newest = max(newest, int(uid))
                typ, hdata = conn.uid(
                    "FETCH", uid, _HEADER_FIELDS,
                )
                if typ != "OK" or not hdata or not isinstance(hdata[0], tuple):
                    continue
                head = email.message_from_bytes(hdata[0][1], policy=email.policy.default)
                key = self.thread_key(root_message_id(head))
                if key not in seen:
                    seen.add(key)
                    threads.append({"id": key})
            return {"threads": threads, "last_uid": newest, "uidvalidity": validity}
        finally:
            _logout(conn)

    def list_recent_threads(self, max_results: int = 10) -> list[dict[str, Any]]:
        return self.list_new(0, None, max_results)["threads"]

    def get_thread(self, thread_id: str) -> EmailThread:
        root = self._strip_key(thread_id)
        if not _ID_RE.fullmatch(root):
            return EmailThread(provider_thread_id=thread_id, messages=[])
        conn = self._imap()
        try:
            typ, data = conn.uid(
                "SEARCH", None, "OR", "OR",
                "HEADER", "Message-ID", f'"{root}"',
                "HEADER", "References", f'"{root}"',
                "HEADER", "In-Reply-To", f'"{root}"',
            )
            uids = data[0].split() if typ == "OK" and data and data[0] else []
            fetched = self._fetch(conn, uids[-MAX_THREAD_MESSAGES:])
        finally:
            _logout(conn)
        ordered = sorted(fetched, key=lambda x: x[0])
        messages = [self._normalise(uid, m) for uid, m in ordered]
        # A header search matches substrings; keep only this thread's own messages.
        messages = [m for m in messages if m.provider_thread_id == thread_id]
        return EmailThread(provider_thread_id=thread_id, messages=messages)

    def get_attachment(self, message_id: str, attachment_id: str) -> bytes:
        own = self._strip_key(message_id)
        if not _ID_RE.fullmatch(own):
            raise ValueError("Unknown message")
        conn = self._imap()
        try:
            typ, data = conn.uid("SEARCH", None, "HEADER", "Message-ID", f'"{own}"')
            uids = data[0].split() if typ == "OK" and data and data[0] else []
            fetched = self._fetch(conn, uids[-5:])
        finally:
            _logout(conn)
        # A header search matches substrings; take the message whose id is exactly this one.
        exact = [m for _, m in fetched if own in _ids(m.get("Message-ID"))[:1]]
        if not exact:
            raise ValueError("Message not found")
        index = 0
        for part in exact[-1].walk():
            if part.is_multipart():
                continue
            index += 1
            if str(index) == attachment_id:
                return part.get_payload(decode=True) or b""
        raise ValueError("Attachment not found")

    # -------------------------------------------------------------- sending

    def _send(self, mime: MimeMessage, to: str) -> str:
        recipients = [a for _, a in getaddresses([to]) if a]
        if not recipients:
            raise ValueError("No recipient")
        mime["From"] = self.address
        mime["To"] = to
        msg_id = make_msgid(domain=self.address.split("@")[-1] or None)
        mime["Message-ID"] = msg_id
        mime["Date"] = formatdate(localtime=False)
        smtp = self._smtp()
        try:
            smtp.send_message(mime, from_addr=self.address, to_addrs=recipients)
        finally:
            _quit(smtp)
        return self.message_key(msg_id)

    @staticmethod
    def _thread_headers(mime: MimeMessage, thread_id: str | None) -> None:
        if not thread_id:
            return
        root = ImapProvider._strip_key(thread_id)
        if _ID_RE.fullmatch(root):
            mime["In-Reply-To"] = root
            mime["References"] = root

    def send_reply(self, thread_id: str, to: str, subject: str, body: str) -> str:
        mime = MimeMessage()
        mime["Subject"] = subject if subject.lower().startswith("re:") else f"Re: {subject}"
        self._thread_headers(mime, thread_id)
        mime.set_content(body)
        return self._send(mime, to)

    def send_with_attachments(
        self,
        to: str,
        subject: str,
        body: str,
        attachments: list[tuple[str, bytes, str]],
        thread_id: str | None = None,
    ) -> str:
        mime = MimeMessage()
        mime["Subject"] = subject
        self._thread_headers(mime, thread_id)
        mime.set_content(body)
        for filename, data, content_type in attachments:
            maintype, _, subtype = (content_type or "application/octet-stream").partition("/")
            mime.add_attachment(
                data, maintype=maintype or "application",
                subtype=subtype or "octet-stream", filename=filename,
            )
        return self._send(mime, to)

    # ----------------------------------------------------------------- push

    def setup_push(self, push_endpoint: str) -> dict[str, Any]:
        raise NotImplementedError("IMAP has no push. New mail is found by polling.")

    def renew_push(self) -> dict[str, Any]:
        raise NotImplementedError("IMAP has no push. New mail is found by polling.")


def _text_of(part: Any) -> str:
    try:
        return str(part.get_content())
    except Exception:  # noqa: BLE001 — bad charset; fall back to bytes
        raw = part.get_payload(decode=True) or b""
        return raw.decode("utf-8", errors="replace")


def _uidvalidity(conn: imaplib.IMAP4_SSL) -> str | None:
    _typ, data = conn.response("UIDVALIDITY")
    if data and data[0]:
        v = data[0]
        return v.decode() if isinstance(v, bytes) else str(v)
    return None


def _logout(conn: imaplib.IMAP4_SSL) -> None:
    with contextlib.suppress(Exception):
        conn.logout()


def _quit(conn: smtplib.SMTP) -> None:
    with contextlib.suppress(Exception):
        conn.quit()

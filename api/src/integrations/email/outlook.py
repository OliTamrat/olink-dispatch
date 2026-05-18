"""Microsoft Graph API / Outlook implementation of EmailProvider.

Week 3+ implementation. Stub only.

Auth flow: OAuth 2.0 with Microsoft Identity Platform.
Scopes: Mail.ReadWrite, Mail.Send
Graph API base: https://graph.microsoft.com/v1.0/me/
"""

from typing import Any

from src.integrations.email.base import EmailProvider, EmailThread


class OutlookProvider(EmailProvider):
    """Microsoft Graph API email provider for Outlook / Microsoft 365 inboxes."""

    def __init__(self, oauth_tokens: dict[str, Any]) -> None:
        # TODO: build httpx client with Bearer token from oauth_tokens
        self._tokens = oauth_tokens
        raise NotImplementedError("Outlook provider not yet implemented")

    def get_thread(self, thread_id: str) -> EmailThread:
        # GET /me/messages?$filter=conversationId eq '{thread_id}'
        raise NotImplementedError

    def list_recent_threads(self, max_results: int = 10) -> list[dict[str, Any]]:
        # GET /me/mailFolders/inbox/messages?$top={max_results}&$orderby=receivedDateTime desc
        raise NotImplementedError

    def send_reply(self, thread_id: str, to: str, subject: str, body: str) -> str:
        # POST /me/messages/{reply_message_id}/reply
        raise NotImplementedError

    def setup_push(self, push_endpoint: str) -> dict[str, Any]:
        # POST /subscriptions — Microsoft Graph change notifications
        raise NotImplementedError

    def renew_push(self) -> dict[str, Any]:
        # PATCH /subscriptions/{id} — renew before expiry
        raise NotImplementedError

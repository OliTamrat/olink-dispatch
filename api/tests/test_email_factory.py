"""The email provider factory takes the carrier itself, as the send routes call it.

Invoice, document, factoring and follow-up sends call get_email_provider(carrier).
Their route tests swap the factory out, so this file checks the real one.
"""

from types import SimpleNamespace

import pytest

from src.integrations.email.factory import get_email_provider
from src.integrations.email.gmail import GmailProvider


def _carrier(**kw):
    base = {"email_provider": "gmail", "email_oauth": None, "email_config": None}
    base.update(kw)
    return SimpleNamespace(**base)


def test_carrier_with_gmail_gets_gmail_provider():
    oauth = {
        "access_token": "x",
        "refresh_token": "y",
        "client_id": "id",
        "client_secret": "secret",
        "scopes": ["https://www.googleapis.com/auth/gmail.modify"],
    }
    provider = get_email_provider(_carrier(email_oauth=oauth))
    assert isinstance(provider, GmailProvider)


def test_carrier_without_gmail_sign_in_says_so():
    with pytest.raises(ValueError, match="Gmail provider requires"):
        get_email_provider(_carrier())


def test_carrier_with_no_provider_set_defaults_to_gmail():
    with pytest.raises(ValueError, match="Gmail provider requires"):
        get_email_provider(_carrier(email_provider=None))


def test_three_settings_still_work():
    with pytest.raises(ValueError, match="IMAP provider requires"):
        get_email_provider(email_provider="imap", email_oauth=None, email_config=None)
    with pytest.raises(ValueError, match="Unknown email provider"):
        get_email_provider("fax", None, None)

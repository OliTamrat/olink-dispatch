"""ELD provider integrations.

Supported providers:
  - Samsara (#1 market share, bearer token auth)
  - Motive  (#2 market share, OAuth 2.0 / API key)
  - Ezlogz  (used by Nehm Trucking, dual-key auth)

All providers implement the EldProvider abstract interface from base.py
and can be instantiated as async context managers.
"""

from src.integrations.eld.base import EldProvider
from src.integrations.eld.ezlogz import EzlogzClient
from src.integrations.eld.motive import MotiveProvider
from src.integrations.eld.samsara import SamsaraProvider

__all__ = ["EldProvider", "EzlogzClient", "MotiveProvider", "SamsaraProvider"]

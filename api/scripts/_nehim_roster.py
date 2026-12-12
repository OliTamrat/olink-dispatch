"""Load the Nehim Trucking pilot roster from a private file outside the repo.

The drivers' names, phone numbers, emails and trucks are kept privately by
Olink and never committed. Point NEHIM_ROSTER_FILE at the JSON copy:

    set NEHIM_ROSTER_FILE=C:\\path\\outside\\repo\\nehim_roster.json

Shape:

    {
      "carrier_contact_phone": "+1...",
      "owner_name": "...",
      "drivers": [
        {"full_name": "...", "phone": "+1...", "email": "... or null",
         "unit": "...", "trailer": "...", "vin": "... or null",
         "eld_device_id": "... or null"}
      ]
    }

A driver whose truck has no ELD device (eld_device_id null) is tracked
through the Driver PWA instead of Ezlogz.
"""

import json
import os
import sys


def load_roster() -> dict:
    path = os.environ.get("NEHIM_ROSTER_FILE", "")
    if not path or not os.path.isfile(path):
        print("ERROR: set NEHIM_ROSTER_FILE to the privately kept roster JSON first.")
        sys.exit(1)
    with open(path, encoding="utf-8") as fh:
        roster = json.load(fh)
    if not roster.get("drivers"):
        print("ERROR: the roster file lists no drivers.")
        sys.exit(1)
    return roster

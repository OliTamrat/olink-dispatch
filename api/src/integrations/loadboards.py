"""Load boards Dispatch can search, and whether each one is connected.

Find loads must never suggest it searched a board it didn't. Each board here
says plainly whether it is connected and, if not, what is missing, and the
search reports that list next to its results.

DAT and Truckstop both need partner access before any search is possible:
DAT's API sits behind its developer portal (developer.dat.com) and Truckstop's
load search needs an integration ID plus the carrier's own Truckstop login.
Their request and response formats are only published to partners, so no
search code is written for them until that access and documentation arrive;
the boards report "not connected" instead of guessing.

123Loadboard publishes an API too, but no client is built for it yet.
"""

from dataclasses import dataclass

from src.config import settings


@dataclass(frozen=True)
class BoardStatus:
    source: str
    name: str
    connected: bool
    needs: str  # what is missing, in a dispatcher's words; "" when connected

    def as_dict(self) -> dict[str, object]:
        return {
            "source": self.source,
            "name": self.name,
            "connected": self.connected,
            "needs": self.needs,
        }


def _partner_note(has_partner_keys: bool, board: str) -> str:
    if has_partner_keys:
        return f"Olink's {board} partner access is set; the search itself is still being built."
    return f"Waiting on Olink's {board} partner access."


def board_statuses() -> list[BoardStatus]:
    """Every board the search knows about, Warp first because it is live."""
    dat_keys = bool(settings.dat_client_id and settings.dat_client_secret)
    ts_keys = bool(settings.truckstop_integration_id)
    return [
        BoardStatus("warp", "Warp Freight", True, ""),
        BoardStatus("dat", "DAT", False, _partner_note(dat_keys, "DAT")),
        BoardStatus("truckstop", "Truckstop", False, _partner_note(ts_keys, "Truckstop")),
        BoardStatus("123loadboard", "123Loadboard", False, "No connection built yet."),
    ]

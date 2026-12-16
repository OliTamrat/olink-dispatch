"""Load boards Dispatch can search, and whether each one is connected.

Find loads must never suggest it searched a board it didn't. Each board here
says plainly whether it is connected and, if not, what is missing, and the
search reports that list next to its results.

Truckstop: the search is built (loadboards_truckstop.py) against Truckstop's
public SOAP reference. It runs only when the `loadboard_truckstop_enabled`
switch is on AND the carrier's owner has saved the carrier's own Truckstop
login (user name, password, integration ID). Otherwise the board says which of
the two is missing.

DAT: its API sits behind its partner portal (developer.dat.com) and its
documentation is only published to partners, so no search code is written for
it. It needs Olink's DAT partner access and the carrier's own DAT subscription,
and stays "not connected" until both exist and the search is built.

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
    # Whether this search actually asked the board, and what went wrong if it
    # failed. A connected board that failed is not "searched".
    searched: bool = False
    problem: str = ""

    def as_dict(self) -> dict[str, object]:
        return {
            "source": self.source,
            "name": self.name,
            "connected": self.connected,
            "needs": self.needs,
            "searched": self.searched,
            "problem": self.problem,
        }


DAT_NEEDS = (
    "Waiting on Olink's DAT partner access, and the carrier's own DAT load board subscription."
)


def truckstop_status(
    *, has_login: bool, searched: bool = False, problem: str = ""
) -> BoardStatus:
    """Truckstop is connected only with the switch on and the carrier's login saved."""
    if not settings.loadboard_truckstop_enabled:
        needs = "Truckstop search isn't switched on in Dispatch yet."
        return BoardStatus("truckstop", "Truckstop", False, needs)
    if not has_login:
        needs = "The owner hasn't added the carrier's Truckstop login in Settings."
        return BoardStatus("truckstop", "Truckstop", False, needs)
    return BoardStatus(
        "truckstop", "Truckstop", True, "", searched=searched and not problem, problem=problem
    )


def board_statuses(
    *,
    warp_searched: bool = False,
    truckstop_login: bool = False,
    truckstop_searched: bool = False,
    truckstop_problem: str = "",
) -> list[BoardStatus]:
    """Every board the search knows about, Warp first because it is live."""
    return [
        BoardStatus("warp", "Warp Freight", True, "", searched=warp_searched),
        BoardStatus("dat", "DAT", False, DAT_NEEDS),
        truckstop_status(
            has_login=truckstop_login, searched=truckstop_searched, problem=truckstop_problem
        ),
        BoardStatus("123loadboard", "123Loadboard", False, "No connection built yet."),
    ]

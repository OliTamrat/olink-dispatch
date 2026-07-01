"""FMCSA SAFER Web API — best-effort carrier/broker lookup.

Cross-checks broker MC numbers against the federal FMCSA database to verify
that the broker is a real, active entity allowed to operate.

API endpoint: https://mobile.fmcsa.dot.gov/qc/services/carriers/{mc_number}
Requires a free FMCSA API key (web registration).

Rules:
  - API failure or missing key is treated as "unverified" — never blocks pipeline.
  - Results are informational and stored on the broker record when available.
"""

from dataclasses import dataclass

import httpx
import structlog

from src.config import settings

log = structlog.get_logger()

FMCSA_BASE_URL = "https://mobile.fmcsa.dot.gov/qc/services/carriers"


@dataclass
class FMCSAResult:
    """Parsed FMCSA lookup result."""

    legal_name: str
    allowed_to_operate: bool
    out_of_service_date: str | None
    raw: dict  # full API response for audit


async def lookup_fmcsa(mc_number: str) -> FMCSAResult | None:
    """Look up a broker/carrier by MC number in the FMCSA SAFER Web API.

    Args:
        mc_number: The MC number to look up (e.g. "MC-123456" or "123456").

    Returns:
        FMCSAResult if the API responds successfully and the entity is found.
        None if the API key is missing, the API is down, or the entity is not found.
    """
    if not settings.fmcsa_api_key:
        log.debug("fmcsa_lookup_skipped", reason="FMCSA_API_KEY not set")
        return None

    # Normalise MC number — strip "MC-" prefix if present
    mc_clean = mc_number.strip().upper().replace("MC-", "").replace("MC", "").strip()
    if not mc_clean:
        return None

    url = f"{FMCSA_BASE_URL}/{mc_clean}"
    params = {"webKey": settings.fmcsa_api_key}

    try:
        async with httpx.AsyncClient(timeout=10) as client:
            resp = await client.get(url, params=params)

        if resp.status_code != 200:
            log.warning(
                "fmcsa_lookup_http_error",
                mc_number=mc_number,
                status=resp.status_code,
            )
            return None

        data = resp.json()

        # FMCSA API returns a nested structure — extract the carrier record
        content = data.get("content", {})
        carrier_data = content.get("carrier", content)

        legal_name = carrier_data.get("legalName", "") or carrier_data.get("dbaName", "")
        allowed = carrier_data.get("allowedToOperate", "").upper()
        oos_date = carrier_data.get("outOfServiceDate")

        result = FMCSAResult(
            legal_name=legal_name,
            allowed_to_operate=allowed == "Y",
            out_of_service_date=oos_date if oos_date else None,
            raw=data,
        )

        log.info(
            "fmcsa_lookup_success",
            mc_number=mc_number,
            legal_name=legal_name,
            allowed_to_operate=result.allowed_to_operate,
        )
        return result

    except httpx.TimeoutException:
        log.warning("fmcsa_lookup_timeout", mc_number=mc_number)
        return None
    except Exception as e:
        log.warning("fmcsa_lookup_error", mc_number=mc_number, error=str(e))
        return None

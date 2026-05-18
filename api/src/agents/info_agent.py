"""InfoAgent — handles info_request, check_call, document_request intents.

Pulls data from tools (never invents values) and passes to ReplyComposerAgent.

Week 2 implementation. Stub only for Week 1.
"""


async def handle_info_request(thread_id: str, carrier_id: str) -> str:
    """Compose and auto-send an info reply. Returns the sent message ID."""
    raise NotImplementedError("InfoAgent not yet implemented (Week 2)")


async def handle_check_call(thread_id: str, carrier_id: str) -> str:
    """Reply with current driver ETA and load status."""
    raise NotImplementedError("InfoAgent not yet implemented (Week 2)")


async def handle_document_request(thread_id: str, carrier_id: str) -> str:
    """Reply with insurance cert URL and/or W9 URL."""
    raise NotImplementedError("InfoAgent not yet implemented (Week 2)")

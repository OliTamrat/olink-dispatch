"""ReplyComposerAgent — formats a final email reply from structured data.

CRITICAL RULE: Only use field values returned by tool calls.
Never generate or infer field values (phone numbers, MC numbers, rates, etc.).

Week 2 implementation. Stub only for Week 1.
"""
from typing import Any


async def compose_reply(
    intent: str,
    data: dict[str, Any],
    thread_subject: str,
) -> str:
    """Return a formatted email body string ready to send.

    Args:
        intent: The classified email intent.
        data: Dict of field values sourced exclusively from tool output.
        thread_subject: Original subject line for context.
    """
    raise NotImplementedError("ReplyComposerAgent not yet implemented (Week 2)")

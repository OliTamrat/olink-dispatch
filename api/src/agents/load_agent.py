"""LoadAgent — handles load_offer and rate_con intents.

RULES (enforced in prompt):
- NEVER draft a reply that accepts a specific dollar rate.
- Default phrasing: "Truck available, please send rate confirmation for review."
- All drafts go to approval_queue — never auto-send.

Week 4 implementation. Stub only for Week 1.
"""


async def handle_load_offer(thread_id: str, carrier_id: str) -> str:
    """Extract load details, draft a response, queue for operator approval.

    Returns the approval_queue row ID.
    """
    raise NotImplementedError("LoadAgent not yet implemented (Week 4)")


async def handle_rate_con(thread_id: str, carrier_id: str) -> str:
    """Parse rate confirmation email, queue for operator approval."""
    raise NotImplementedError("LoadAgent not yet implemented (Week 4)")

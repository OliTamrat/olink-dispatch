"""Root DispatchAgent — orchestrates ClassifierAgent, InfoAgent, LoadAgent.

Week 2 implementation. Stub only for Week 1.
"""
# TODO(week-2): Wire up ADK root agent with sub-agents.
# from google.adk.agents import Agent
# from src.agents.classifier import classifier_agent
# from src.agents.info_agent import info_agent
# from src.agents.load_agent import load_agent


async def process_inbound_thread(thread_id: str, carrier_id: str) -> None:
    """Entry point called by the Gmail webhook after a new message is stored."""
    # Week 1: no-op placeholder. Week 2 wires ADK here.
    raise NotImplementedError("DispatchAgent not yet implemented (Week 2)")

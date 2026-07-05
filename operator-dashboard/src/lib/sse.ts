/**
 * SSE client — connects to /operator/stream for real-time push events.
 * Auto-reconnects on disconnect with exponential backoff.
 */

type EventHandler = (data: unknown) => void;

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'https://olink-dispatch-api-77787515848.us-east1.run.app';

let eventSource: EventSource | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let reconnectDelay = 1000;
const MAX_RECONNECT_DELAY = 30000;

const listeners: Map<string, Set<EventHandler>> = new Map();

export function subscribe(eventType: string, handler: EventHandler): () => void {
  if (!listeners.has(eventType)) listeners.set(eventType, new Set());
  listeners.get(eventType)!.add(handler);
  return () => {
    listeners.get(eventType)?.delete(handler);
  };
}

function dispatch(eventType: string, data: unknown) {
  listeners.get(eventType)?.forEach((fn) => {
    try { fn(data); } catch { /* swallow handler errors */ }
  });
  // Also fire a wildcard for "any event" listeners
  listeners.get('*')?.forEach((fn) => {
    try { fn({ type: eventType, data }); } catch { /* swallow */ }
  });
}

export function connect() {
  if (eventSource) return;
  const token = typeof window !== 'undefined' ? localStorage.getItem('olink_token') : null;
  if (!token) return;

  // SSE doesn't support Authorization header natively — pass token as query param
  const url = `${API_BASE}/operator/stream?token=${encodeURIComponent(token)}`;
  eventSource = new EventSource(url);

  eventSource.onopen = () => {
    reconnectDelay = 1000; // reset backoff on successful connect
  };

  // Listen for typed events
  const eventTypes = [
    'connected',
    'approval_new',
    'approval_resolved',
    'load_updated',
    'driver_location',
    'inbox_new',
    'metrics_refresh',
    'subscription_changed',
  ];

  eventTypes.forEach((type) => {
    eventSource!.addEventListener(type, (e: MessageEvent) => {
      try {
        const parsed = JSON.parse(e.data);
        dispatch(type, parsed.data ?? parsed);
      } catch {
        dispatch(type, e.data);
      }
    });
  });

  eventSource.onerror = () => {
    eventSource?.close();
    eventSource = null;
    // Reconnect with backoff
    reconnectTimer = setTimeout(() => {
      reconnectDelay = Math.min(reconnectDelay * 2, MAX_RECONNECT_DELAY);
      connect();
    }, reconnectDelay);
  };
}

export function disconnect() {
  if (reconnectTimer) clearTimeout(reconnectTimer);
  eventSource?.close();
  eventSource = null;
}

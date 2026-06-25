/**
 * useLivePoll — battery-aware polling hook.
 * Polls every `intervalMs` when app is active, pauses when backgrounded.
 */
import { useEffect, useRef, useCallback } from 'react';
import { AppState, AppStateStatus } from 'react-native';

export function useLivePoll(fetcher: () => Promise<void>, intervalMs = 8000) {
  const appState = useRef<AppStateStatus>(AppState.currentState);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const tick = useCallback(() => {
    if (appState.current === 'active') {
      fetcher().catch(() => {});
    }
  }, [fetcher]);

  useEffect(() => {
    // Initial fetch
    tick();

    // Set up polling
    intervalRef.current = setInterval(tick, intervalMs);

    // Pause/resume on app state change
    const sub = AppState.addEventListener('change', (state) => {
      appState.current = state;
      if (state === 'active') tick();
    });

    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
      sub.remove();
    };
  }, [tick, intervalMs]);
}

export default useLivePoll;

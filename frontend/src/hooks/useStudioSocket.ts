import { useCallback, useEffect, useRef, useState } from 'react';
import type { DspState, StudioFullState, TelemetryFrame } from '../types';

export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'error';

function applyOptimisticAction(
  prev: StudioFullState,
  url: string,
  body?: unknown
): StudioFullState {
  if (!body || typeof body !== 'object') return prev;
  const b = body as Record<string, unknown>;

  if (url === '/api/preset/apply' && typeof b.preset_id === 'string') {
    const preset = prev.presets.find((p) => p.id === b.preset_id);
    if (!preset) return prev;
    const pParams = preset.params || {};
    return {
      ...prev,
      dsp: {
        ...prev.dsp,
        ...pParams,
        preset_id: preset.id,
        channels: pParams.channels
          ? { ...prev.dsp.channels, ...pParams.channels }
          : prev.dsp.channels,
      },
    };
  }

  if (url === '/api/streams/route' && typeof b.stream_index === 'number') {
    const target = b.target === 'direct' ? 'direct' : 'dsp';
    return {
      ...prev,
      hardware: {
        ...prev.hardware,
        active_streams: prev.hardware.active_streams.map((s) =>
          s.index === b.stream_index ? { ...s, routed_to: target } : s
        ),
      },
    };
  }

  if (url === '/api/device/wired-mode' && (b.mode === 'anc_on' || b.mode === 'passive')) {
    const aeqId = b.mode === 'passive' ? 'xm2_wired_passive' : 'xm2_wired_anc_on';
    return {
      ...prev,
      dsp: {
        ...prev.dsp,
        autoeq_profile_id: aeqId,
        autoeq_intensity_pct: 100,
      },
      hardware: {
        ...prev.hardware,
        wired_anc_mode: b.mode,
      },
    };
  }

  if (url === '/api/bluetooth/auto-lock' && typeof b.enabled === 'boolean') {
    return {
      ...prev,
      hardware: {
        ...prev.hardware,
        auto_lock_a2dp: b.enabled,
      },
    };
  }

  if (url === '/api/device/sample-rate' && typeof b.mode === 'string') {
    return {
      ...prev,
      hardware: {
        ...prev.hardware,
        sample_rate_mode: b.mode,
      },
    };
  }

  if (url === '/api/device/quantum' && typeof b.quantum === 'number') {
    return {
      ...prev,
      hardware: {
        ...prev.hardware,
        quantum: b.quantum,
      },
    };
  }

  if (
    url === '/api/device/volume' &&
    typeof b.sink_name === 'string' &&
    typeof b.volume_pct === 'number'
  ) {
    const vol = b.volume_pct;
    return {
      ...prev,
      hardware: {
        ...prev.hardware,
        active_sink:
          prev.hardware.active_sink && prev.hardware.active_sink.node_name === b.sink_name
            ? { ...prev.hardware.active_sink, volume_pct: vol }
            : prev.hardware.active_sink,
        physical_sinks: prev.hardware.physical_sinks.map((s) =>
          s.node_name === b.sink_name ? { ...s, volume_pct: vol } : s
        ),
      },
    };
  }

  if (url === '/api/device/select' && typeof b.sink_name === 'string') {
    const matched = prev.hardware.physical_sinks.find((s) => s.node_name === b.sink_name) || null;
    return {
      ...prev,
      hardware: {
        ...prev.hardware,
        target_hw_sink: b.sink_name,
        active_sink: matched ?? prev.hardware.active_sink,
      },
    };
  }

  if (url === '/api/telemetry' && typeof b.enabled === 'boolean') {
    return {
      ...prev,
      dsp: {
        ...prev.dsp,
        telemetry_enabled: b.enabled,
      },
    };
  }

  return prev;
}

export function useStudioSocket() {
  const [fullState, setFullState] = useState<StudioFullState | null>(null);
  const [connected, setConnected] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('connecting');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const telemetryRef = useRef<TelemetryFrame | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const hasStateRef = useRef(false);
  const pendingPatchRef = useRef<Partial<DspState>>({});
  const patchTimerRef = useRef<number | null>(null);
  const actionSeqRef = useRef(0);
  const patchSeqRef = useRef(0);
  const lastLocalEditTsRef = useRef(0);

  const dismissError = useCallback(() => {
    setErrorMsg(null);
  }, []);

  const fetchFullState = useCallback(async () => {
    try {
      const res = await fetch('/api/state');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data: StudioFullState = await res.json();
      hasStateRef.current = true;
      setFullState(data);
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
      if (!hasStateRef.current) {
        setConnectionStatus('error');
      }
    }
  }, []);

  useEffect(() => {
    void fetchFullState();
    let alive = true;
    let reconnectTimer: number | null = null;

    const connect = () => {
      if (!alive) return;
      setConnectionStatus(hasStateRef.current ? 'reconnecting' : 'connecting');
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        if (!alive) return;
        setConnected(true);
        setConnectionStatus('connected');
        setErrorMsg(null);
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.type === 'state') {
            hasStateRef.current = true;
            setFullState(msg.data as StudioFullState);
          } else if (msg.type === 'dsp_ack') {
            if (
              Object.keys(pendingPatchRef.current).length === 0 &&
              performance.now() - lastLocalEditTsRef.current > 45
            ) {
              setFullState((prev) => (prev ? { ...prev, dsp: msg.data as DspState } : prev));
            }
          } else if (msg.type === 'telemetry') {
            telemetryRef.current = msg.data as TelemetryFrame;
          }
        } catch {
          // ignore malformed frame
        }
      };

      ws.onclose = () => {
        if (!alive) return;
        setConnected(false);
        setConnectionStatus(hasStateRef.current ? 'reconnecting' : 'error');
        wsRef.current = null;
        reconnectTimer = window.setTimeout(connect, 1000);
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    connect();
    return () => {
      alive = false;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (wsRef.current) wsRef.current.close();
    };
  }, [fetchFullState]);

  const flushPatch = useCallback(async () => {
    const patch = pendingPatchRef.current;
    pendingPatchRef.current = {};
    patchTimerRef.current = null;
    if (Object.keys(patch).length === 0) return;

    const myPatchSeq = ++patchSeqRef.current;
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'patch', data: patch }));
    } else {
      try {
        const res = await fetch('/api/params', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ patch }),
        });
        if (res.ok && myPatchSeq === patchSeqRef.current) {
          const d = await res.json();
          setFullState((prev) => (prev ? { ...prev, dsp: d.dsp } : prev));
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : String(err));
      }
    }
  }, []);

  /** Optimistically updates React DSP state at 60fps while coalescing socket sends cleanly */
  const patchDsp = useCallback(
    (patch: Partial<DspState>, immediate = false) => {
      lastLocalEditTsRef.current = performance.now();
      setFullState((prev) => {
        if (!prev) return prev;
        const mergedChannels = patch.channels
          ? { ...prev.dsp.channels, ...patch.channels }
          : prev.dsp.channels;
        return {
          ...prev,
          dsp: {
            ...prev.dsp,
            ...patch,
            channels: mergedChannels,
          },
        };
      });

      pendingPatchRef.current = {
        ...pendingPatchRef.current,
        ...patch,
        ...(patch.channels
          ? { channels: { ...(pendingPatchRef.current.channels || {}), ...patch.channels } }
          : {}),
      };

      if (immediate) {
        if (patchTimerRef.current !== null) {
          window.clearTimeout(patchTimerRef.current);
          patchTimerRef.current = null;
        }
        void flushPatch();
      } else if (patchTimerRef.current === null) {
        patchTimerRef.current = window.setTimeout(() => {
          void flushPatch();
        }, 16);
      }
    },
    [flushPatch]
  );

  const postAction = useCallback(
    async (url: string, body?: unknown, method: 'POST' | 'DELETE' = 'POST') => {
      const seq = ++actionSeqRef.current;
      if (method === 'POST') {
        setFullState((prev) => (prev ? applyOptimisticAction(prev, url, body) : prev));
      }

      const res = await fetch(url, {
        method,
        headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const detail = data.detail || `Erreur HTTP ${res.status}`;
        setErrorMsg(detail);
        void fetchFullState();
        throw new Error(detail);
      }
      setErrorMsg(null);
      if (seq === actionSeqRef.current) {
        if (data && data.dsp && data.hardware) {
          setFullState(data as StudioFullState);
        } else if (data && data.state && data.state.dsp) {
          setFullState(data.state as StudioFullState);
        }
      }
      return data;
    },
    [fetchFullState]
  );

  return {
    fullState,
    setFullState,
    connected,
    connectionStatus,
    errorMsg,
    dismissError,
    telemetryRef,
    patchDsp,
    postAction,
    refreshState: fetchFullState,
  };
}

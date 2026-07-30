import { Audio, InterruptionModeAndroid } from 'expo-av';
import { useCallback, useEffect, useRef, useState } from 'react';
import { insertQueuedSession } from '../db/queries';
import { persistRecording } from '../lib/audioFiles';
import { uuid } from '../lib/format';
import { MAX_RECORDING_MS } from '../types/domain';

/**
 * Owns the entire `expo-av` recorder lifecycle. Nothing else in the app may touch
 * `Audio.Recording` — see CLAUDE.md.
 */

/** Fixed ring buffer: the visualizer allocates nothing per frame. */
const WAVEFORM_SLOTS = 60;
const METERING_INTERVAL_MS = 100;

export type RecorderState = 'idle' | 'requesting' | 'recording' | 'saving' | 'denied';

export interface UseAudioRecorder {
  state: RecorderState;
  isRecording: boolean;
  /** Normalized 0–1 amplitudes, oldest first. Always WAVEFORM_SLOTS long. */
  levels: number[];
  elapsedMs: number;
  error: string | null;
  start: () => Promise<void>;
  stop: () => Promise<string | null>;
  cancel: () => Promise<void>;
}

/** expo-av reports dBFS (about -160 silent, 0 peak). Map to a usable 0–1 range. */
function normalizeMetering(db: number | undefined): number {
  if (db === undefined || !Number.isFinite(db)) return 0;
  const floor = -55;
  return Math.max(0, Math.min(1, (db - floor) / -floor));
}

export function useAudioRecorder(): UseAudioRecorder {
  const [state, setState] = useState<RecorderState>('idle');
  const [levels, setLevels] = useState<number[]>(() => new Array(WAVEFORM_SLOTS).fill(0));
  const [elapsedMs, setElapsedMs] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const recordingRef = useRef<Audio.Recording | null>(null);
  const autoStopRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const clearTimers = useCallback(() => {
    if (autoStopRef.current) clearTimeout(autoStopRef.current);
    if (tickRef.current) clearInterval(tickRef.current);
    autoStopRef.current = null;
    tickRef.current = null;
  }, []);

  const teardown = useCallback(async () => {
    clearTimers();
    const recording = recordingRef.current;
    recordingRef.current = null;
    if (recording) {
      await recording.stopAndUnloadAsync().catch(() => undefined);
    }
    await Audio.setAudioModeAsync({ allowsRecordingIOS: false }).catch(() => undefined);
  }, [clearTimers]);

  // A recorder left loaded holds the microphone and blocks other apps.
  useEffect(() => () => void teardown(), [teardown]);

  /** Stops, persists the file, and queues a session row. Returns the new session id. */
  const stopInternal = useCallback(async (): Promise<string | null> => {
    const recording = recordingRef.current;
    if (!recording) return null;

    recordingRef.current = null;
    clearTimers();
    setState('saving');

    try {
      const status = await recording.getStatusAsync();
      await recording.stopAndUnloadAsync();

      const cacheUri = recording.getURI();
      if (!cacheUri) throw new Error('The recording produced no file.');

      const id = uuid();
      const durationMs = Math.min(status.durationMillis || elapsedMs, MAX_RECORDING_MS);

      const storedUri = await persistRecording(cacheUri, id);
      await insertQueuedSession({ id, durationMs, audioUri: storedUri });

      setState('idle');
      setElapsedMs(0);
      setLevels(new Array(WAVEFORM_SLOTS).fill(0));
      return id;
    } catch (err) {
      setState('idle');
      setError(err instanceof Error ? err.message : 'Could not save the recording.');
      return null;
    } finally {
      await Audio.setAudioModeAsync({ allowsRecordingIOS: false }).catch(() => undefined);
    }
  }, [clearTimers, elapsedMs]);

  const start = useCallback(async () => {
    if (recordingRef.current) return;

    setError(null);
    setState('requesting');

    try {
      // Requested here rather than at cold start: asking in context materially improves
      // grant rates, and some OEMs auto-deny an out-of-context prompt.
      const permission = await Audio.requestPermissionsAsync();
      if (!permission.granted) {
        setState('denied');
        return;
      }

      await Audio.setAudioModeAsync({
        allowsRecordingIOS: true,
        playsInSilentModeIOS: true,
        // Requires FOREGROUND_SERVICE_MICROPHONE on API 34+, declared in app.json.
        staysActiveInBackground: true,
        shouldDuckAndroid: true,
        interruptionModeAndroid: InterruptionModeAndroid.DuckOthers,
        playThroughEarpieceAndroid: false,
      });

      const recording = new Audio.Recording();
      // The preset's nested option objects declare optional properties without `| undefined`,
      // which `exactOptionalPropertyTypes` rejects on spread. The shape is correct at
      // runtime — expo-av's own preset — so assert rather than loosen the compiler option.
      await recording.prepareToRecordAsync({
        ...Audio.RecordingOptionsPresets.HIGH_QUALITY,
        isMeteringEnabled: true,
      } as Audio.RecordingOptions);

      recording.setProgressUpdateInterval(METERING_INTERVAL_MS);
      recording.setOnRecordingStatusUpdate((status) => {
        if (!status.isRecording) return;
        setElapsedMs(status.durationMillis);
        setLevels((prior) => [...prior.slice(1), normalizeMetering(status.metering)]);
      });

      await recording.startAsync();
      recordingRef.current = recording;
      setElapsedMs(0);
      setLevels(new Array(WAVEFORM_SLOTS).fill(0));
      setState('recording');

      // Hard cap. The status callback is not a reliable stop trigger on all OEM builds,
      // so the timer is authoritative.
      autoStopRef.current = setTimeout(() => {
        void stopInternal();
      }, MAX_RECORDING_MS);
    } catch (err) {
      await teardown();
      setState('idle');
      setError(err instanceof Error ? err.message : 'Could not start recording.');
    }
  }, [teardown, stopInternal]);

  const cancel = useCallback(async () => {
    await teardown();
    setState('idle');
    setElapsedMs(0);
    setLevels(new Array(WAVEFORM_SLOTS).fill(0));
  }, [teardown]);

  return {
    state,
    isRecording: state === 'recording',
    levels,
    elapsedMs,
    error,
    start,
    stop: stopInternal,
    cancel,
  };
}

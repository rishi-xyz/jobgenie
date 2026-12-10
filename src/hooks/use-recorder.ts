"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Microphone capture for the spoken interview.
 *
 * A hook rather than inline state because three things here have to happen in
 * the right order and are easy to get wrong in a component body:
 *
 *  - **The stream is released.** Every track is stopped on unmount and after
 *    each recording. A MediaStream left open keeps the browser's recording
 *    indicator lit and the microphone held, which users reasonably read as an
 *    app that is still listening to them.
 *  - **The blob is assembled in an event handler, not in render.** `stop()` is
 *    asynchronous: the final `dataavailable` fires after it returns, so the
 *    recording is only complete in `onstop`. Reading the chunks any earlier
 *    silently truncates the last few hundred milliseconds of the answer.
 *  - **The container is negotiated.** There is no format every browser
 *    records: Chrome and Firefox give WebM/Opus, Safari gives MP4/AAC. The
 *    candidates are tried in order and the first supported one wins.
 */

/** In preference order: Opus where available, then whatever Safari will do. */
const CANDIDATE_TYPES = [
  "audio/webm;codecs=opus",
  "audio/ogg;codecs=opus",
  "audio/webm",
  "audio/mp4",
  "audio/aac",
];

function pickMimeType(): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  return CANDIDATE_TYPES.find((type) => MediaRecorder.isTypeSupported(type));
}

export type RecorderError =
  "unsupported" | "denied" | "no-device" | "in-use" | "failed" | "insecure";

export type Recording = {
  blob: Blob;
  mimeType: string;
  durationMs: number;
};

export type UseRecorder = {
  /** True between `start()` resolving and `stop()` being called. */
  recording: boolean;
  /** Whole seconds elapsed, for the UI's counter. */
  elapsedSeconds: number;
  error: RecorderError | null;
  /** Null until permission has been asked for at least once. */
  permitted: boolean | null;
  start: () => Promise<boolean>;
  /** Resolves with the recording, or null if nothing was captured. */
  stop: () => Promise<Recording | null>;
  cancel: () => void;
};

export function useRecorder(options?: {
  /** Hard stop, so a forgotten recording cannot exceed the server's cap. */
  maxSeconds?: number;
  onAutoStop?: () => void;
}): UseRecorder {
  const maxSeconds = options?.maxSeconds ?? 180;

  const [recording, setRecording] = useState(false);
  const [elapsedSeconds, setElapsed] = useState(0);
  const [error, setError] = useState<RecorderError | null>(null);
  const [permitted, setPermitted] = useState<boolean | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startedAtRef = useRef<number>(0);
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const autoStopRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Kept in a ref so the auto-stop timer calls the current handler. */
  const onAutoStopRef = useRef(options?.onAutoStop);

  /**
   * Assigned in an effect rather than during render: under StrictMode and the
   * React Compiler a render can be thrown away, and a ref written during one
   * that is discarded leaves the timer holding a stale closure. The effect
   * runs before any timer can fire, since the timer is only created once
   * `start()` has been called from an event handler.
   */
  useEffect(() => {
    onAutoStopRef.current = options?.onAutoStop;
  }, [options?.onAutoStop]);

  const releaseStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, []);

  const clearTimers = useCallback(() => {
    if (tickRef.current) clearInterval(tickRef.current);
    if (autoStopRef.current) clearTimeout(autoStopRef.current);
    tickRef.current = null;
    autoStopRef.current = null;
  }, []);

  // Unmount is the case that matters: navigating away mid-answer must not
  // leave the microphone held.
  useEffect(() => {
    return () => {
      clearTimers();
      try {
        if (recorderRef.current?.state === "recording") recorderRef.current.stop();
      } catch {
        // Already stopped, or never started. Nothing to do.
      }
      releaseStream();
    };
  }, [clearTimers, releaseStream]);

  const start = useCallback(async () => {
    setError(null);

    /**
     * getUserMedia is absent, not merely restricted, outside a secure context
     * — so on plain http the symptom is `navigator.mediaDevices` being
     * undefined rather than a permission error, and the message needs to say
     * so instead of blaming the user's browser.
     */
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setError(window.isSecureContext === false ? "insecure" : "unsupported");
      return false;
    }
    if (!pickMimeType()) {
      setError("unsupported");
      return false;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        /**
         * The three processing flags are the difference between a usable
         * transcript and one full of room noise: Whisper is good, but it
         * transcribes what it is given. Mono at 16 kHz is also what the model
         * wants, and asking for less data makes the upload smaller.
         */
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
          sampleRate: 16_000,
        },
      });

      streamRef.current = stream;
      setPermitted(true);

      const mimeType = pickMimeType()!;
      const recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 24_000 });
      recorderRef.current = recorder;
      chunksRef.current = [];

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };

      // One second of audio per chunk, so a long answer streams into memory in
      // pieces rather than arriving as one allocation at the end.
      recorder.start(1_000);
      startedAtRef.current = Date.now();
      setElapsed(0);
      setRecording(true);

      tickRef.current = setInterval(() => {
        setElapsed(Math.floor((Date.now() - startedAtRef.current) / 1_000));
      }, 500);

      autoStopRef.current = setTimeout(() => {
        // The server caps the upload, so running past the limit would mean
        // recording an answer that can only be rejected.
        onAutoStopRef.current?.();
      }, maxSeconds * 1_000);

      return true;
    } catch (cause) {
      releaseStream();
      setPermitted(false);

      const name = cause instanceof Error ? cause.name : "";
      setError(
        name === "NotAllowedError" || name === "SecurityError"
          ? "denied"
          : name === "NotFoundError" || name === "OverconstrainedError"
            ? "no-device"
            : name === "NotReadableError" || name === "AbortError"
              ? "in-use"
              : "failed",
      );
      return false;
    }
  }, [maxSeconds, releaseStream]);

  const stop = useCallback(async () => {
    const recorder = recorderRef.current;
    clearTimers();

    if (!recorder || recorder.state === "inactive") {
      setRecording(false);
      releaseStream();
      return null;
    }

    const durationMs = Date.now() - startedAtRef.current;

    /**
     * `stop()` returns before the last chunk arrives, so the blob is only
     * whole once `onstop` has fired. Awaiting that event is what keeps the end
     * of the answer in the recording.
     */
    const recorded = await new Promise<Recording | null>((resolve) => {
      recorder.onstop = () => {
        const chunks = chunksRef.current;
        chunksRef.current = [];
        if (chunks.length === 0) return resolve(null);

        const mimeType = recorder.mimeType || "audio/webm";
        resolve({ blob: new Blob(chunks, { type: mimeType }), mimeType, durationMs });
      };
      recorder.stop();
    });

    setRecording(false);
    recorderRef.current = null;
    releaseStream();
    return recorded;
  }, [clearTimers, releaseStream]);

  const cancel = useCallback(() => {
    clearTimers();
    chunksRef.current = [];
    try {
      if (recorderRef.current?.state === "recording") {
        // Drop the handler first: `onstop` would otherwise resolve a promise
        // for a recording that is being deliberately thrown away.
        recorderRef.current.onstop = null;
        recorderRef.current.stop();
      }
    } catch {
      // Nothing to stop.
    }
    recorderRef.current = null;
    setRecording(false);
    setElapsed(0);
    releaseStream();
  }, [clearTimers, releaseStream]);

  return { recording, elapsedSeconds, error, permitted, start, stop, cancel };
}

/** Human-readable reason, for the UI. */
export const RECORDER_ERRORS: Record<RecorderError, string> = {
  unsupported: "This browser cannot record audio. You can type your answers instead.",
  insecure: "Recording needs a secure connection (https). You can type your answers instead.",
  denied:
    "Microphone access was blocked. Allow it in your browser's site settings, or type your answers instead.",
  "no-device": "No microphone was found. You can type your answers instead.",
  "in-use": "Your microphone is in use by another app. Close it and try again, or type instead.",
  failed: "The microphone could not be started. You can type your answers instead.",
};

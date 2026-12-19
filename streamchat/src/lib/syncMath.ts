export type SyncStatus = "synced" | "nudging" | "seeking" | "buffering";

export interface RoomPlaybackAnchor {
  anchorTime: number;
  anchorServerTs: number;
  paused: boolean;
  playbackRate: number;
}

interface ClockSample {
  rttMs: number;
  /** serverUnixMs - perfNowMs */
  monoOffsetMs: number;
}

const MAX_CLOCK_SAMPLES = 8;

/**
 * Cristian's algorithm clock estimator using monotonic performance.now()
 * instead of Date.now() so OS clock jumps never disrupt playback sync.
 * Keeps a sliding window of recent samples and selects the minimum-RTT
 * reading (lowest queuing jitter / tightest error bound <= RTT_min / 2).
 */
export class MonotonicClockEstimator {
  private samples: ClockSample[] = [];
  private initialized = false;

  recordPong(
    clientSentPerfMs: number,
    serverTs: number,
    receivedPerfMs: number
  ): {
    rttMs: number;
    minRttMs: number;
    offsetMs: number;
  } {
    const rttMs = Math.max(1, receivedPerfMs - clientSentPerfMs);
    const monoOffsetMs = serverTs + rttMs / 2 - receivedPerfMs;

    this.samples.push({ rttMs, monoOffsetMs });
    if (this.samples.length > MAX_CLOCK_SAMPLES) {
      this.samples.shift();
    }
    this.initialized = true;

    const best = this.getBestSample();
    return {
      rttMs: Math.round(rttMs),
      minRttMs: Math.round(best.rttMs),
      offsetMs: best.monoOffsetMs,
    };
  }

  reset(): void {
    this.samples = [];
    this.initialized = false;
  }

  isSynced(): boolean {
    return this.initialized && this.samples.length > 0;
  }

  private getBestSample(): ClockSample {
    let best = this.samples[0];
    for (let i = 1; i < this.samples.length; i++) {
      if (this.samples[i].rttMs < best.rttMs) {
        best = this.samples[i];
      }
    }
    return best;
  }

  getBestOffset(): number {
    if (this.samples.length === 0) return 0;
    return this.getBestSample().monoOffsetMs;
  }

  getMinRttMs(): number {
    if (this.samples.length === 0) return 0;
    return Math.round(this.getBestSample().rttMs);
  }

  getServerNow(perfNowMs: number = performance.now()): number {
    if (!this.initialized || this.samples.length === 0) return Date.now();
    return perfNowMs + this.getBestOffset();
  }
}

/**
 * Projects where the video playback cursor should be at `serverNowMs`
 * from the authoritative server-stamped room anchor.
 */
export function computeExpectedMediaTime(
  anchor: RoomPlaybackAnchor | null,
  serverNowMs: number
): number {
  if (!anchor) return 0;
  if (anchor.paused) {
    return Math.max(0, anchor.anchorTime);
  }
  const elapsedSec = Math.max(0, (serverNowMs - anchor.anchorServerTs) / 1000);
  return Math.max(0, anchor.anchorTime + elapsedSec * anchor.playbackRate);
}

export type DriftCorrectionMode = "continuous" | "discrete";

export interface DriftDecision {
  action: "none" | "nudge" | "seek";
  targetRate: number;
  driftMs: number;
  syncStatus: SyncStatus;
}

/**
 * Drift controller supporting two modes:
 * - "continuous" (HTML5 / HLS): proportional playbackRate nudging (±1.5%..±5%)
 *   between 100ms (release < 35ms) and 550ms, hard seek beyond 550ms (or > 250ms paused).
 * - "discrete" (YouTube IFrame API): wider deadzone (< 750ms playing, <= 350ms paused)
 *   followed by a single clean seekTo() to avoid jarring ±25% discrete speed jumps.
 */
export function evaluateDriftCorrection(input: {
  expectedSec: number;
  actualSec: number;
  shouldPlay: boolean;
  playbackRate: number;
  wasNudging: boolean;
  isBuffering: boolean;
  mode?: DriftCorrectionMode;
}): DriftDecision {
  const {
    expectedSec,
    actualSec,
    shouldPlay,
    playbackRate,
    wasNudging,
    isBuffering,
    mode = "continuous",
  } = input;
  const driftSec = expectedSec - actualSec;
  const absDrift = Math.abs(driftSec);
  const driftMs = Math.round(driftSec * 1000);

  if (isBuffering) {
    return { action: "none", targetRate: playbackRate, driftMs, syncStatus: "buffering" };
  }

  if (mode === "discrete") {
    if (!shouldPlay) {
      if (absDrift > 0.35) {
        return { action: "seek", targetRate: playbackRate, driftMs, syncStatus: "seeking" };
      }
      return { action: "none", targetRate: playbackRate, driftMs, syncStatus: "synced" };
    }

    if (absDrift >= 0.75) {
      return { action: "seek", targetRate: playbackRate, driftMs, syncStatus: "seeking" };
    }

    return { action: "none", targetRate: playbackRate, driftMs, syncStatus: "synced" };
  }

  if (!shouldPlay) {
    if (absDrift > 0.25) {
      return { action: "seek", targetRate: playbackRate, driftMs, syncStatus: "seeking" };
    }
    return { action: "none", targetRate: playbackRate, driftMs, syncStatus: "synced" };
  }

  if (absDrift > 0.55) {
    return { action: "seek", targetRate: playbackRate, driftMs, syncStatus: "seeking" };
  }

  const shouldNudge = wasNudging ? absDrift >= 0.035 : absDrift >= 0.1;
  if (shouldNudge) {
    const proportionalDelta = Math.max(-0.05, Math.min(0.05, driftSec * 0.25));
    const minSigned = Math.sign(driftSec) * Math.max(0.015, Math.abs(proportionalDelta));
    const targetRate = Number((playbackRate * (1 + minSigned)).toFixed(3));
    return { action: "nudge", targetRate, driftMs, syncStatus: "nudging" };
  }

  return { action: "none", targetRate: playbackRate, driftMs, syncStatus: "synced" };
}

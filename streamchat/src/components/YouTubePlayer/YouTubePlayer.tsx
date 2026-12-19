import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { AlertTriangle, Youtube } from "lucide-react";
import type { DriftDecision } from "@/lib/syncMath";
import type { MediaSyncPayload, VideoPlayerHandle } from "@/components/VideoPlayer/VideoPlayer";
import {
  YT_PLAYER_STATE,
  getYouTubeErrorMessage,
  loadYouTubeIframeApi,
  type YTPlayerInstance,
} from "@/lib/youtubeApi";

export interface YouTubePlayerProps {
  videoId: string;
  className?: string;
  isHost?: boolean;
  onMediaAction?: (payload: MediaSyncPayload) => void;
  onVideoTitle?: (title: string) => void;
  onPlayerError?: (code: number, message: string) => void;
}

interface PendingSync {
  payload: MediaSyncPayload;
  expectedSec?: number;
  allowAutoPlay: boolean;
}

function snapToDiscreteRate(player: YTPlayerInstance, desiredRate: number): number {
  const rates = player.getAvailablePlaybackRates?.();
  if (!rates || rates.length === 0) return desiredRate;
  let best = rates[0];
  let bestDiff = Math.abs(best - desiredRate);
  for (let i = 1; i < rates.length; i++) {
    const diff = Math.abs(rates[i] - desiredRate);
    if (diff < bestDiff) {
      best = rates[i];
      bestDiff = diff;
    }
  }
  return best;
}

const YouTubePlayer = forwardRef<VideoPlayerHandle, YouTubePlayerProps>(
  function YouTubePlayer(
    { videoId, className, isHost = true, onMediaAction, onVideoTitle, onPlayerError },
    ref
  ) {
    const hostContainerRef = useRef<HTMLDivElement | null>(null);
    const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
    const isReadyRef = useRef(false);
    const currentVideoIdRef = useRef(videoId);
    const isRemoteActionRef = useRef(false);
    const remoteResetTimerRef = useRef<number | null>(null);
    const lastSeekTsRef = useRef(0);
    const lastPausedTimeRef = useRef<number | null>(null);
    const pendingSyncRef = useRef<PendingSync | null>(null);

    const isHostRef = useRef(isHost);
    const onMediaActionRef = useRef(onMediaAction);
    const onVideoTitleRef = useRef(onVideoTitle);
    const onPlayerErrorRef = useRef(onPlayerError);

    useEffect(() => {
      isHostRef.current = isHost;
      onMediaActionRef.current = onMediaAction;
      onVideoTitleRef.current = onVideoTitle;
      onPlayerErrorRef.current = onPlayerError;
    }, [isHost, onMediaAction, onVideoTitle, onPlayerError]);

    const [playerError, setPlayerError] = useState<{ code: number; message: string } | null>(null);
    const [loadingPlayer, setLoadingPlayer] = useState(true);

    const markRemoteAction = useCallback((durationMs = 450) => {
      isRemoteActionRef.current = true;
      if (remoteResetTimerRef.current !== null) {
        window.clearTimeout(remoteResetTimerRef.current);
      }
      remoteResetTimerRef.current = window.setTimeout(() => {
        isRemoteActionRef.current = false;
        remoteResetTimerRef.current = null;
      }, durationMs);
    }, []);

    const reportVideoTitle = useCallback((player: YTPlayerInstance) => {
      try {
        const title = player.getVideoData?.()?.title?.trim();
        if (title) {
          onVideoTitleRef.current?.(title);
        }
      } catch {
        // ignore if getVideoData is unavailable
      }
    }, []);

    const applySyncNow = useCallback(
      (player: YTPlayerInstance, payload: MediaSyncPayload, expectedSec?: number, allowAutoPlay = true) => {
        markRemoteAction(500);
        const baseRate =
          typeof payload.playbackRate === "number" && payload.playbackRate > 0
            ? payload.playbackRate
            : 1;
        const shouldPlay =
          payload.type === "play" || (payload.type !== "pause" && !payload.paused);
        const targetTime =
          typeof expectedSec === "number" && Number.isFinite(expectedSec)
            ? expectedSec
            : (payload.anchorTime ?? payload.currentTime);

        try {
          const snappedRate = snapToDiscreteRate(player, baseRate);
          if (Math.abs((player.getPlaybackRate?.() ?? 1) - snappedRate) > 0.001) {
            player.setPlaybackRate(snappedRate);
          }

          if (typeof targetTime === "number" && Number.isFinite(targetTime)) {
            const current = player.getCurrentTime?.() ?? 0;
            const diff = Math.abs(targetTime - current);
            if (diff > 0.65 || (!shouldPlay && diff > 0.25)) {
              player.seekTo(Math.max(0, targetTime), true);
              lastSeekTsRef.current = Date.now();
            }
          }

          const state = player.getPlayerState?.();
          if (shouldPlay) {
            if (allowAutoPlay && state !== YT_PLAYER_STATE.PLAYING) {
              player.playVideo();
            }
          } else if (state === YT_PLAYER_STATE.PLAYING || state === YT_PLAYER_STATE.BUFFERING) {
            player.pauseVideo();
          }
        } catch (err) {
          console.error("[YouTubePlayer] Sync error:", err);
        }
      },
      [markRemoteAction]
    );

    // Mount the YouTube IFrame Player once
    useEffect(() => {
      let cancelled = false;
      const container = hostContainerRef.current;

      loadYouTubeIframeApi()
        .then((YT) => {
          if (cancelled || !container) return;

          // Hand a fresh child div to YT.Player so React never loses track of its own node
          container.innerHTML = "";
          const mountNode = document.createElement("div");
          mountNode.style.width = "100%";
          mountNode.style.height = "100%";
          container.appendChild(mountNode);

          const initialVideoId = currentVideoIdRef.current;

          const player = new YT.Player(mountNode, {
            videoId: initialVideoId,
            width: "100%",
            height: "100%",
            playerVars: {
              autoplay: 0,
              controls: 1,
              rel: 0,
              modestbranding: 1,
              playsinline: 1,
              enablejsapi: 1,
              origin: window.location.origin,
            },
            events: {
              onReady: ({ target }) => {
                if (cancelled) return;
                ytPlayerRef.current = target;
                isReadyRef.current = true;
                setLoadingPlayer(false);
                reportVideoTitle(target);

                if (pendingSyncRef.current) {
                  const pending = pendingSyncRef.current;
                  pendingSyncRef.current = null;
                  applySyncNow(target, pending.payload, pending.expectedSec, pending.allowAutoPlay);
                }
              },
              onStateChange: ({ target, data }) => {
                if (cancelled) return;
                if (data === YT_PLAYER_STATE.PLAYING || data === YT_PLAYER_STATE.CUED) {
                  setPlayerError(null);
                  reportVideoTitle(target);
                }

                if (!isHostRef.current || isRemoteActionRef.current || !onMediaActionRef.current) {
                  return;
                }

                const currentTime = target.getCurrentTime?.() ?? 0;
                const playbackRate = target.getPlaybackRate?.() ?? 1;

                if (data === YT_PLAYER_STATE.PLAYING) {
                  lastPausedTimeRef.current = null;
                  onMediaActionRef.current({
                    type: "play",
                    currentTime,
                    paused: false,
                    playbackRate,
                  });
                } else if (data === YT_PLAYER_STATE.PAUSED) {
                  lastPausedTimeRef.current = currentTime;
                  onMediaActionRef.current({
                    type: "pause",
                    currentTime,
                    paused: true,
                    playbackRate,
                  });
                }
              },
              onPlaybackRateChange: ({ target, data }) => {
                if (cancelled) return;
                if (!isHostRef.current || isRemoteActionRef.current || !onMediaActionRef.current) {
                  return;
                }
                const state = target.getPlayerState?.();
                onMediaActionRef.current({
                  type: "ratechange",
                  currentTime: target.getCurrentTime?.() ?? 0,
                  paused: state !== YT_PLAYER_STATE.PLAYING,
                  playbackRate: data,
                });
              },
              onError: ({ data }) => {
                if (cancelled) return;
                const message = getYouTubeErrorMessage(data);
                setLoadingPlayer(false);
                setPlayerError({ code: data, message });
                onPlayerErrorRef.current?.(data, message);
              },
            },
          });

          ytPlayerRef.current = player;
        })
        .catch((err) => {
          if (cancelled) return;
          const message = err instanceof Error ? err.message : "Failed to initialize YouTube player.";
          setLoadingPlayer(false);
          setPlayerError({ code: -1, message });
          onPlayerErrorRef.current?.(-1, message);
        });

      return () => {
        cancelled = true;
        isReadyRef.current = false;
        pendingSyncRef.current = null;
        if (remoteResetTimerRef.current !== null) {
          window.clearTimeout(remoteResetTimerRef.current);
          remoteResetTimerRef.current = null;
        }
        try {
          ytPlayerRef.current?.destroy();
        } catch {
          // ignore destroy race
        }
        ytPlayerRef.current = null;
        if (container) {
          container.innerHTML = "";
        }
      };
    }, [applySyncNow, reportVideoTitle]);

    // Switch YouTube video cleanly without tearing down the iframe
    useEffect(() => {
      if (currentVideoIdRef.current === videoId) return;
      currentVideoIdRef.current = videoId;
      lastPausedTimeRef.current = null;
      pendingSyncRef.current = null;

      const player = ytPlayerRef.current;
      if (player && isReadyRef.current) {
        markRemoteAction(600);
        try {
          player.cueVideoById(videoId, 0);
          window.setTimeout(() => {
            setPlayerError(null);
            if (ytPlayerRef.current && isReadyRef.current) {
              reportVideoTitle(ytPlayerRef.current);
            }
          }, 300);
        } catch (err) {
          console.error("[YouTubePlayer] Failed to switch video:", err);
        }
      }
    }, [videoId, markRemoteAction, reportVideoTitle]);

    // Host paused-seek detector (YouTube IFrame API does not emit an onSeeked event)
    useEffect(() => {
      if (!isHost) return;
      const interval = window.setInterval(() => {
        const player = ytPlayerRef.current;
        if (!player || !isReadyRef.current || isRemoteActionRef.current) return;

        const state = player.getPlayerState?.();
        if (state === YT_PLAYER_STATE.PAUSED || state === YT_PLAYER_STATE.CUED) {
          const currentTime = player.getCurrentTime?.() ?? 0;
          if (
            lastPausedTimeRef.current !== null &&
            Math.abs(currentTime - lastPausedTimeRef.current) > 0.35
          ) {
            lastPausedTimeRef.current = currentTime;
            onMediaActionRef.current?.({
              type: "seek",
              currentTime,
              paused: true,
              playbackRate: player.getPlaybackRate?.() ?? 1,
            });
          } else {
            lastPausedTimeRef.current = currentTime;
          }
        } else {
          lastPausedTimeRef.current = null;
        }
      }, 250);

      return () => window.clearInterval(interval);
    }, [isHost]);

    useImperativeHandle(
      ref,
      () => ({
        play: async () => {
          const player = ytPlayerRef.current;
          if (!player || !isReadyRef.current) return;
          markRemoteAction(450);
          player.playVideo();
        },
        pause: () => {
          const player = ytPlayerRef.current;
          if (!player || !isReadyRef.current) return;
          markRemoteAction(450);
          player.pauseVideo();
        },
        seek: async (time: number) => {
          const player = ytPlayerRef.current;
          if (!player || !isReadyRef.current) return time;
          markRemoteAction(450);
          player.seekTo(Math.max(0, time), true);
          lastSeekTsRef.current = Date.now();
          return time;
        },
        setPlaybackRate: (rate: number) => {
          const player = ytPlayerRef.current;
          if (!player || !isReadyRef.current) return;
          const snapped = snapToDiscreteRate(player, rate);
          if (Math.abs((player.getPlaybackRate?.() ?? 1) - snapped) > 0.001) {
            markRemoteAction(450);
            player.setPlaybackRate(snapped);
          }
        },
        getCurrentTime: () => {
          const player = ytPlayerRef.current;
          if (!player || !isReadyRef.current) return 0;
          return player.getCurrentTime?.() ?? 0;
        },
        getPaused: () => {
          const player = ytPlayerRef.current;
          if (!player || !isReadyRef.current) return true;
          return player.getPlayerState?.() !== YT_PLAYER_STATE.PLAYING;
        },
        getPlaybackRate: () => {
          const player = ytPlayerRef.current;
          if (!player || !isReadyRef.current) return 1;
          return player.getPlaybackRate?.() ?? 1;
        },
        getReadyState: () => (isReadyRef.current ? 4 : 0),
        isBuffering: () => {
          const player = ytPlayerRef.current;
          if (!player || !isReadyRef.current) return false;
          return player.getPlayerState?.() === YT_PLAYER_STATE.BUFFERING;
        },
        syncState: async (
          payload: MediaSyncPayload,
          expectedSec?: number,
          allowAutoPlay = true
        ) => {
          const player = ytPlayerRef.current;
          if (!player || !isReadyRef.current) {
            pendingSyncRef.current = { payload, expectedSec, allowAutoPlay };
            return;
          }
          applySyncNow(player, payload, expectedSec, allowAutoPlay);
        },
        applyDriftCorrection: (
          expectedSec: number,
          basePlaybackRate: number,
          shouldPlay: boolean,
          decision: DriftDecision,
          allowAutoPlay = true
        ) => {
          const player = ytPlayerRef.current;
          if (!player || !isReadyRef.current) return;

          const state = player.getPlayerState?.();
          if (shouldPlay && state !== YT_PLAYER_STATE.PLAYING && allowAutoPlay) {
            markRemoteAction(450);
            player.playVideo();
          } else if (
            !shouldPlay &&
            (state === YT_PLAYER_STATE.PLAYING || state === YT_PLAYER_STATE.BUFFERING)
          ) {
            markRemoteAction(450);
            player.pauseVideo();
          }

          const snappedRate = snapToDiscreteRate(player, basePlaybackRate);
          if (Math.abs((player.getPlaybackRate?.() ?? 1) - snappedRate) > 0.001) {
            markRemoteAction(450);
            player.setPlaybackRate(snappedRate);
          }

          if (decision.action === "seek") {
            const now = Date.now();
            const isLargeJump = Math.abs(decision.driftMs) > 3000;
            // Throttle discrete YouTube seeks to 1.5s unless host jumped far away
            if (isLargeJump || now - lastSeekTsRef.current >= 1500) {
              markRemoteAction(500);
              lastSeekTsRef.current = now;
              player.seekTo(Math.max(0, expectedSec), true);
            }
          }
        },
      }),
      [applySyncNow, markRemoteAction]
    );

    return (
      <div
        className={`relative w-full h-full bg-black overflow-hidden rounded-2xl ${className ?? ""}`}
      >
        <div ref={hostContainerRef} className="w-full h-full" />

        {loadingPlayer && !playerError && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-black/80 pointer-events-none">
            <div className="w-10 h-10 rounded-full border-2 border-red-500/30 border-t-red-500 animate-spin" />
            <span className="text-xs font-medium text-neutral-400">
              Loading YouTube player...
            </span>
          </div>
        )}

        {playerError && (
          <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 bg-black/95 p-6 text-center">
            <div className="w-12 h-12 rounded-2xl bg-red-500/10 border border-red-500/25 flex items-center justify-center text-red-400">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <div className="space-y-1 max-w-md">
              <h3 className="text-sm sm:text-base font-bold text-white flex items-center justify-center gap-2">
                <Youtube className="w-4 h-4 text-red-500" />
                YouTube Playback Unavailable
              </h3>
              <p className="text-xs sm:text-sm text-neutral-400 leading-relaxed">
                {playerError.message}
              </p>
              {isHost && (
                <p className="text-xs text-purple-400 pt-1">
                  Paste a different YouTube link in the switcher below to continue the watch party.
                </p>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }
);

export default YouTubePlayer;

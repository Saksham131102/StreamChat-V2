import { useEffect, useState, useRef, useCallback } from "react";
import {
  // useLocation,
  useNavigate,
  useParams
} from "react-router-dom";
import { getMediaById } from "@/api/media";
import { getRoomByIdAPI, joinRoomAPI, closeRoomAPI, updateRoomVideoAPI } from "@/api/room";
import { useAuthContext } from "@/contexts/authContext";
import { RoomMembersDialog } from "@/components/RoomMembersDialog/RoomMembersDialog";
import { ShareRoomButton } from "@/components/ShareRoomButton/ShareRoomButton";
import { RoomChat } from "@/components/RoomChat/RoomChat";
import VideoPlayer, { type VideoPlayerHandle, type MediaSyncPayload } from "@/components/VideoPlayer/VideoPlayer";
import YouTubePlayer from "@/components/YouTubePlayer/YouTubePlayer";
import { resolveMediaPlaybackSource } from "@/lib/mediaSource";
import { extractYouTubeVideoId } from "@/lib/youtubeApi";
import { disconnectSocket, getSocket } from "@/lib/socket";
import {
  MonotonicClockEstimator,
  computeExpectedMediaTime,
  evaluateDriftCorrection,
  type RoomPlaybackAnchor,
  type SyncStatus,
} from "@/lib/syncMath";
import type { IRoom, IRoomMember } from "@/types/IRoom";
import type { IMedia } from "@/types/media";
import { toast } from "sonner";
import {
  Crown,
  ExternalLink,
  Globe,
  Link2,
  Lock,
  LogOut,
  RefreshCw,
  ShieldAlert,
  Volume2,
  Youtube,
} from "lucide-react";

export default function RoomPage() {
  const { id: roomId } = useParams();
  // const location = useLocation();
  const navigate = useNavigate();
  const { authUser } = useAuthContext();

  // Local state
  const [showControlNotice, setShowControlNotice] = useState(true);
  const [media, setMedia] = useState<IMedia | null>(null);
  const [room, setRoom] = useState<IRoom | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const isHost = Boolean(room && authUser?._id && room.host_id === authUser._id);
  const playerRef = useRef<VideoPlayerHandle>(null);

  // Clock sync + authoritative room playback anchor state
  const clockRef = useRef<MonotonicClockEstimator>(new MonotonicClockEstimator());
  const anchorRef = useRef<RoomPlaybackAnchor | null>(null);
  const wasNudgingRef = useRef(false);
  const lastReanchorTsRef = useRef(0);
  const showControlNoticeRef = useRef(showControlNotice);
  showControlNoticeRef.current = showControlNotice;
  const [rttMs, setRttMs] = useState<number>(0);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>("synced");

  // Private room joining state
  const [isPasswordRequired, setIsPasswordRequired] = useState(false);
  const [roomPassword, setRoomPassword] = useState("");
  const [joinError, setJoinError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  // YouTube Watch Party state
  const [activeYouTubeTitle, setActiveYouTubeTitle] = useState("");
  const [switchUrlInput, setSwitchUrlInput] = useState("");
  const [switchingVideo, setSwitchingVideo] = useState(false);
  const [switchError, setSwitchError] = useState<string | null>(null);

  const isYouTubeRoom = room?.source_type === "youtube";
  const catalogSource = resolveMediaPlaybackSource(media);
  const activeYouTubeId = isYouTubeRoom
    ? room?.youtube_video_id || null
    : catalogSource?.kind === "youtube"
      ? catalogSource.youtubeId
      : null;
  const isYouTubePlayback = Boolean(activeYouTubeId);

  // Reset when switching rooms or role changes
  useEffect(() => {
    setShowControlNotice(!isHost);
    if (isHost) {
      wasNudgingRef.current = false;
      setSyncStatus("synced");
      if (playerRef.current) {
        playerRef.current.setPlaybackRate(anchorRef.current?.playbackRate ?? 1);
      }
    }
  }, [isHost, roomId]);

  // Handler — this click is what "unlocks" programmatic play() for this <video> element
  const handleDismissControlNotice = async () => {
    try {
      // Prime the element with a real user-gesture play() call.
      // Browsers remember this element has been played-via-gesture for the
      // rest of the page session, so later remote play() calls (from socket
      // events) will no longer be blocked.
      await playerRef.current?.play();
      // Immediately pause again — we don't want playback to actually start
      // here, just to satisfy the gesture requirement.
      playerRef.current?.pause();
    } catch (err) {
      console.error("[RoomPage] Failed to prime playback:", err);
    } finally {
      showControlNoticeRef.current = false;
      setShowControlNotice(false);
      // Immediately snap to the live authoritative anchor if one arrived while overlay was open
      if (!isHost && anchorRef.current && playerRef.current) {
        const anchor = anchorRef.current;
        const expectedSec = computeExpectedMediaTime(anchor, clockRef.current.getServerNow());
        void playerRef.current.syncState(
          {
            type: "sync",
            currentTime: anchor.anchorTime,
            anchorTime: anchor.anchorTime,
            anchorServerTs: anchor.anchorServerTs,
            paused: anchor.paused,
            playbackRate: anchor.playbackRate,
          },
          expectedSec,
          true
        );
      }
    }
  };

  useEffect(() => {
    let isMounted = true;

    async function initRoomAndMedia() {
      try {
        setLoading(true);
        setError(null);
        setIsPasswordRequired(false);

        if (!roomId) {
          throw new Error("Room ID is required");
        }

        // Fetch room details from backend
        const roomRes = await getRoomByIdAPI(roomId);
        if (roomRes.data.status !== "success" || !roomRes.data.data?.room) {
          throw new Error(roomRes.data.message || "Failed to load watch party room.");
        }

        const roomData = roomRes.data.data.room;

        // Map participants from id (Prisma) to _id (IRoomMember format)
        const participantsMapped: IRoomMember[] = (roomData.participants || []).map((p: any) => ({
          _id: p.id,
          username: p.username,
          profilePic: p.profilePic || "",
        }));

        const roomObj: IRoom = {
          _id: roomData._id,
          room_name: roomData.room_name,
          host_id: roomData.host_id,
          is_private: roomData.is_private,
          media_id: roomData.media_id,
          source_type: roomData.source_type === "youtube" ? "youtube" : "catalog",
          youtube_video_id: roomData.youtube_video_id || "",
          youtube_title: roomData.youtube_title || "",
          participants: participantsMapped,
          playback_status: roomData.playback_status || "playing",
          created_at: roomData.created_at || new Date().toISOString(),
          updated_at: roomData.updated_at || new Date().toISOString(),
        };

        // Fetch media asset for catalog rooms; YouTube rooms don't need a MongoDB Media doc
        let mediaData: IMedia | null = null;
        if (roomObj.source_type !== "youtube") {
          try {
            const res = await getMediaById(roomData.media_id);
            mediaData = res.data.data;
          } catch (err) {
            console.error("Could not fetch media item:", err);
            // Try standard movie fallback if specific ID fails
            try {
              const resFallback = await getMediaById("679f2fe4e8be5a0459c5d140");
              mediaData = resFallback.data.data;
            } catch {
              // If all fail, we will create a placeholder media
              mediaData = {
                _id: roomData.media_id || "placeholder-media-id",
                title: "Sintel (Watch Party Edition)",
                type: "movie",
                genres: ["Fantasy", "Animation", "Adventure"],
                language: "English",
                release_date: new Date().toISOString(),
                created_at: new Date().toISOString(),
                description: "A beautiful open-source movie about a lone warrior, Sintel, who searches for her lost dragon companion. On her journey, she faces dangerous beasts and steep obstacles in an immersive fantasy world.",
                trending_score: 95,
                view_count: 852000,
                is_featured: true,
                cast: ["Halina Reijn", "Thom Hoffman"],
                director: "Colin Levy",
                search_tags: ["sintel", "fantasy", "dragon"],
                media_assets: {
                  poster: { public_id: "sintel_poster", url: "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/images/Sintel.jpg" },
                  backdrop: { public_id: "sintel_backdrop", url: "https://images.unsplash.com/photo-1536440136628-849c177e76a1?w=1600" },
                  trailer: { public_id: "sintel_trailer", url: "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/Sintel.mp4" }
                }
              };
            }
          }
        }

        if (isMounted) {
          setRoom(roomObj);
          setMedia(mediaData);
          if (roomObj.source_type === "youtube") {
            setActiveYouTubeTitle(roomObj.youtube_title || "");
          }
        }
      } catch (err: any) {
        console.error("Initialization error:", err);
        if (isMounted) {
          if (err.response?.status === 403 || err.response?.data?.message === "Password required") {
            setIsPasswordRequired(true);
          } else {
            setError(err.response?.data?.message || err.message || "Failed to initialize watch party room.");
          }
        }
      } finally {
        if (isMounted) setLoading(false);
      }
    }

    initRoomAndMedia();

    return () => {
      isMounted = false;
    };
  }, [roomId, authUser, refreshKey]);

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roomId) return;
    try {
      setJoining(true);
      setJoinError(null);
      const res = await joinRoomAPI(roomId, roomPassword);
      if (res.data.status === "success") {
        setIsPasswordRequired(false);
        setRoomPassword("");
        setRefreshKey((prev) => prev + 1);
      } else {
        setJoinError(res.data.message || "Failed to join room.");
      }
    } catch (err: any) {
      setJoinError(err.response?.data?.message || err.message || "Incorrect password. Please try again.");
    } finally {
      setJoining(false);
    }
  };

  const [closing, setClosing] = useState(false);

  const handleLeaveRoom = () => {
    // Navigate back to home dashboard
    navigate("/browse/home");
  };

  const handleCloseRoom = async () => {
    if (!roomId || closing) return;
    const confirmed = window.confirm(
      "Are you sure you want to close this watch party? This will disconnect all viewers, delete all chats, and delete the room."
    );
    if (!confirmed) return;

    try {
      setClosing(true);
      await closeRoomAPI(roomId);
      navigate("/browse/home");
    } catch (err: any) {
      console.error("Failed to close room:", err);
      alert(err.response?.data?.message || "Failed to close room. Please try again.");
    } finally {
      setClosing(false);
    }
  };

  const handleRoomClosed = () => {
    const isActualHost = room?.host_id === authUser?._id;
    if (!isActualHost) {
      alert("The watch party has been closed by the host.");
    }
    navigate("/browse/home");
  };

  const handleSwitchYouTubeVideo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roomId || !isHost || switchingVideo) return;
    setSwitchError(null);

    const nextId = extractYouTubeVideoId(switchUrlInput);
    if (!nextId) {
      setSwitchError("Enter a valid YouTube link or 11-character video ID.");
      return;
    }

    if (nextId === room?.youtube_video_id) {
      setSwitchError("This video is already playing in the room.");
      return;
    }

    try {
      setSwitchingVideo(true);
      const res = await updateRoomVideoAPI(roomId, { youtube_video_id: nextId });
      if (res.data?.status === "success") {
        anchorRef.current = null;
        wasNudgingRef.current = false;
        setSyncStatus("synced");
        setActiveYouTubeTitle("");
        setSwitchUrlInput("");
        setRoom((prev) =>
          prev
            ? {
                ...prev,
                youtube_video_id: nextId,
                youtube_title: "",
              }
            : prev
        );
        toast.success("Switched YouTube video for everyone in the room.");
      } else {
        setSwitchError(res.data?.message || "Failed to switch video.");
      }
    } catch (err: unknown) {
      const apiMessage =
        typeof err === "object" &&
        err !== null &&
        "response" in err &&
        typeof (err as { response?: { data?: { message?: unknown } } }).response?.data?.message ===
          "string"
          ? (err as { response?: { data?: { message?: string } } }).response?.data?.message
          : null;
      setSwitchError(apiMessage || "Failed to switch video.");
    } finally {
      setSwitchingVideo(false);
    }
  };

  // ── Host Action Broadcasting ──────────────────────────────────────────────
  const handleHostMediaAction = useCallback(
    (action: MediaSyncPayload) => {
      if (!isHost || !roomId || !authUser?._id) return;

      const paused =
        action.type === "pause"
          ? true
          : action.type === "play"
            ? false
            : Boolean(action.paused);
      const playbackRate = action.playbackRate ?? 1;

      // Track authoritative timeline locally so the host can detect its own stalls
      anchorRef.current = {
        anchorTime: action.currentTime,
        anchorServerTs: clockRef.current.getServerNow(),
        paused,
        playbackRate,
      };

      const socket = getSocket(authUser._id, authUser.username);
      if (socket.connected) {
        socket.emit("media_sync", {
          roomId,
          ...action,
          paused,
          playbackRate,
          hostRttMs: clockRef.current.getMinRttMs(),
        });
      }
    },
    [isHost, roomId, authUser?._id, authUser?.username]
  );

  // ── Real-time participant updates via Socket ──────────────────────────────
  const handleUserJoined = (user: { userId: string; username: string }) => {
    // If we are host, broadcast current playback state immediately so the new participant catches up!
    if (isHost && playerRef.current && authUser?._id && roomId) {
      handleHostMediaAction({
        type: "sync",
        currentTime: playerRef.current.getCurrentTime(),
        paused: playerRef.current.getPaused(),
        playbackRate: playerRef.current.getPlaybackRate(),
      });
    }

    setRoom((prev) => {
      if (!prev) return prev;
      // Avoid duplicates
      const alreadyIn = prev.participants.some((p) => p._id === user.userId);
      if (alreadyIn) return prev;
      return {
        ...prev,
        participants: [
          ...prev.participants,
          {
            _id: user.userId,
            username: user.username,
            profilePic: `https://api.dicebear.com/9.x/thumbs/svg?seed=${user.username}`,
          },
        ],
      };
    });
  };

  const handleUserLeft = (user: { userId: string }) => {
    setRoom((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        participants: prev.participants.filter((p) => p._id !== user.userId),
      };
    });
  };

  // New effect — owns the actual socket lifecycle for "in this room"
  useEffect(() => {
    if (!authUser?._id || !authUser?.username) return;
    anchorRef.current = null;
    wasNudgingRef.current = false;
    const socket = getSocket(authUser._id, authUser.username);
    if (!socket.connected) {
      socket.connect();
    }

    return () => {
      disconnectSocket();
    };
  }, [authUser?._id, authUser?.username, roomId]);

  // ── Cristian's Algorithm Clock Sync (clock:ping / clock:pong) ─────────────
  useEffect(() => {
    if (!authUser?._id || !authUser?.username || !roomId) return;
    const socket = getSocket(authUser._id, authUser.username);

    const burstTimers: number[] = [];
    let recalibrateInterval: number | null = null;

    const clearClockTimers = () => {
      for (const id of burstTimers) window.clearTimeout(id);
      burstTimers.length = 0;
      if (recalibrateInterval !== null) {
        window.clearInterval(recalibrateInterval);
        recalibrateInterval = null;
      }
    };

    const sendPing = () => {
      if (socket.connected) {
        socket.emit("clock:ping", {
          clientTs: performance.now(),
          lastRttMs: clockRef.current.getMinRttMs(),
        });
      }
    };

    const startClockSync = () => {
      clearClockTimers();
      clockRef.current.reset();
      // Burst 4 pings (150ms apart) on connect to lock min-RTT offset fast
      for (let i = 0; i < 4; i++) {
        const tid = window.setTimeout(sendPing, i * 150);
        burstTimers.push(tid);
      }
      // Steady-state recalibration every 20s to prevent oscillator drift
      recalibrateInterval = window.setInterval(sendPing, 20_000);
    };

    const handlePong = (payload: { clientTs: number; serverTs: number }) => {
      if (typeof payload?.clientTs !== "number" || typeof payload?.serverTs !== "number") {
        return;
      }
      const { minRttMs } = clockRef.current.recordPong(
        payload.clientTs,
        payload.serverTs,
        performance.now()
      );
      setRttMs(minRttMs);
    };

    socket.on("connect", startClockSync);
    socket.on("disconnect", clearClockTimers);
    socket.on("clock:pong", handlePong);

    if (socket.connected) {
      startClockSync();
    }

    return () => {
      clearClockTimers();
      socket.off("connect", startClockSync);
      socket.off("disconnect", clearClockTimers);
      socket.off("clock:pong", handlePong);
    };
  }, [authUser?._id, authUser?.username, roomId]);

  // ── Socket.IO Real-Time Video Sync ────────────────────────────────────────
  useEffect(() => {
    if (!authUser?._id || !authUser?.username || !roomId) return;
    const socket = getSocket(authUser._id, authUser.username);

    // Viewer handler: store server-stamped anchor and project exact expected time
    const handleMediaSync = (payload: MediaSyncPayload) => {
      if (isHost) return; // Host ignores incoming sync events
      const anchorTime =
        typeof payload.anchorTime === "number" ? payload.anchorTime : payload.currentTime;
      const anchorServerTs =
        typeof payload.anchorServerTs === "number"
          ? payload.anchorServerTs
          : clockRef.current.getServerNow();
      const paused =
        payload.type === "pause"
          ? true
          : payload.type === "play"
            ? false
            : Boolean(payload.paused);
      const playbackRate =
        typeof payload.playbackRate === "number" && payload.playbackRate > 0
          ? payload.playbackRate
          : 1;

      const anchor: RoomPlaybackAnchor = {
        anchorTime,
        anchorServerTs,
        paused,
        playbackRate,
      };
      anchorRef.current = anchor;
      wasNudgingRef.current = false;

      if (!playerRef.current) return;
      const expectedSec = computeExpectedMediaTime(anchor, clockRef.current.getServerNow());
      void playerRef.current.syncState(payload, expectedSec, !showControlNoticeRef.current);
    };

    // Host handler: answer sync requests from new participants
    const handleRequestMediaSync = () => {
      if (!isHost || !playerRef.current) return;
      handleHostMediaAction({
        type: "sync",
        currentTime: playerRef.current.getCurrentTime(),
        paused: playerRef.current.getPaused(),
        playbackRate: playerRef.current.getPlaybackRate(),
      });
    };

    // Live YouTube video switcher event from realtime_service
    const handleRoomVideoChanged = (payload: {
      roomId?: string;
      youtube_video_id?: string;
      youtube_title?: string;
    }) => {
      if (!payload?.youtube_video_id) return;
      anchorRef.current = null;
      wasNudgingRef.current = false;
      setSyncStatus("synced");
      setActiveYouTubeTitle(payload.youtube_title || "");
      setRoom((prev) =>
        prev
          ? {
              ...prev,
              youtube_video_id: payload.youtube_video_id,
              youtube_title: payload.youtube_title || "",
            }
          : prev
      );
      if (!isHost) {
        toast.info("The host switched to a new YouTube video.");
      }
    };

    socket.on("media_sync", handleMediaSync);
    socket.on("request_media_sync", handleRequestMediaSync);
    socket.on("room_video_changed", handleRoomVideoChanged);

    // If Viewer: request latest media state from Valkey cache / host on join/connect
    const handleConnectSyncRequest = () => {
      socket.emit("request_media_sync", { roomId });
    };

    if (!isHost) {
      if (socket.connected) {
        socket.emit("request_media_sync", { roomId });
      } else {
        socket.once("connect", handleConnectSyncRequest);
      }
    }

    return () => {
      socket.off("media_sync", handleMediaSync);
      socket.off("request_media_sync", handleRequestMediaSync);
      socket.off("room_video_changed", handleRoomVideoChanged);
      socket.off("connect", handleConnectSyncRequest);
    };
  }, [authUser?._id, authUser?.username, roomId, isHost, handleHostMediaAction]);

  // ── 250ms Continuous Proportional Drift Control & Host Stall Re-Anchor ────
  useEffect(() => {
    if (!roomId || !authUser?._id) return;

    const interval = window.setInterval(() => {
      const player = playerRef.current;
      if (!player || player.getReadyState() < 1) return;

      const serverNow = clockRef.current.getServerNow();

      if (!isHost) {
        const anchor = anchorRef.current;
        if (!anchor) return;

        const expectedSec = computeExpectedMediaTime(anchor, serverNow);
        const actualSec = player.getCurrentTime();
        const shouldPlay = !anchor.paused;
        const isBuffering = player.isBuffering();

        const decision = evaluateDriftCorrection({
          expectedSec,
          actualSec,
          shouldPlay,
          playbackRate: anchor.playbackRate,
          wasNudging: wasNudgingRef.current,
          isBuffering,
          mode: isYouTubePlayback ? "discrete" : "continuous",
        });

        wasNudgingRef.current = decision.action === "nudge";
        player.applyDriftCorrection(
          expectedSec,
          anchor.playbackRate,
          shouldPlay,
          decision,
          !showControlNoticeRef.current
        );

        setSyncStatus((prev) => (prev === decision.syncStatus ? prev : decision.syncStatus));
      } else {
        // Host self-stall & YouTube seek detection: if host's own player buffered
        // or jumped >300ms from the room anchor while playing, re-anchor everyone.
        // Large jumps (>1.5s) bypass the 2.2s stall cooldown so rapid YouTube scrubbing syncs immediately.
        const isPaused = player.getPaused();
        const isBuffering = player.isBuffering();
        if (isPaused || isBuffering) return;

        const actualSec = player.getCurrentTime();
        const playbackRate = player.getPlaybackRate();

        if (!anchorRef.current) {
          anchorRef.current = {
            anchorTime: actualSec,
            anchorServerTs: serverNow,
            paused: false,
            playbackRate,
          };
          return;
        }

        const expectedSec = computeExpectedMediaTime(anchorRef.current, serverNow);
        const drift = Math.abs(expectedSec - actualSec);
        const isLargeJump = drift > 1.5;
        const now = Date.now();
        if (drift > 0.3 && (isLargeJump || now - lastReanchorTsRef.current >= 2200)) {
          lastReanchorTsRef.current = now;
          handleHostMediaAction({
            type: isLargeJump ? "seek" : "sync",
            currentTime: actualSec,
            paused: false,
            playbackRate,
          });
        }
      }
    }, 250);

    return () => window.clearInterval(interval);
  }, [isHost, isYouTubePlayback, roomId, authUser?._id, handleHostMediaAction]);

  if (loading) {
    return (
      <div className="w-full h-[90vh] bg-black text-white flex flex-col items-center justify-center gap-4">
        <div className="relative">
          <div className="w-16 h-16 rounded-full border-t-2 border-r-2 border-purple-500 animate-spin" />
          <div className="w-10 h-10 rounded-full border-b-2 border-l-2 border-red-500 animate-spin absolute top-3 left-3" />
        </div>
        <p className="text-neutral-400 font-semibold animate-pulse tracking-wide">Syncing Room Session...</p>
      </div>
    );
  }

  if (isPasswordRequired) {
    return (
      <div className="w-full min-h-[calc(100dvh-80px)] bg-black text-white flex flex-col items-center justify-center p-4 sm:p-6">
        <div className="max-w-md w-full bg-[#0d0d0d]/90 backdrop-blur-md border border-neutral-800 p-5 sm:p-8 rounded-2xl shadow-2xl flex flex-col items-center gap-5 sm:gap-6">
          <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-red-500/10 border border-red-500/20 flex items-center justify-center text-red-500">
            <Lock size={28} />
          </div>
          <div className="text-center space-y-1">
            <h2 className="text-lg sm:text-xl font-bold tracking-tight">Private Watch Party</h2>
            <p className="text-xs text-neutral-500">This watch party is private and requires a password to join.</p>
          </div>

          <form onSubmit={handleJoinSubmit} className="w-full space-y-4">
            <div className="space-y-2">
              <label className="text-xs text-neutral-400 font-semibold uppercase tracking-wider">Password</label>
              <input
                type="password"
                required
                value={roomPassword}
                onChange={(e) => setRoomPassword(e.target.value)}
                placeholder="Enter room password"
                className="w-full px-4 py-3 rounded-xl bg-neutral-950 border border-neutral-800 text-base sm:text-sm text-white placeholder-neutral-600 focus:outline-none focus:border-purple-500 transition-colors"
              />
            </div>

            {joinError && (
              <p className="text-red-500 text-xs font-semibold bg-red-500/5 border border-red-500/15 p-3 rounded-lg text-center">
                {joinError}
              </p>
            )}

            <button
              type="submit"
              disabled={joining}
              className="w-full py-3 px-4 bg-purple-600 hover:bg-purple-700 text-white font-bold rounded-xl transition-all shadow-lg active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              {joining ? "Joining Party..." : "Enter Room"}
            </button>
          </form>

          <button
            onClick={handleLeaveRoom}
            className="text-xs text-neutral-500 hover:text-neutral-400 transition-colors cursor-pointer font-medium"
          >
            Cancel and Return
          </button>
        </div>
      </div>
    );
  }

  if (error || !room || (!media && room.source_type !== "youtube")) {
    return (
      <div className="w-full h-[90vh] bg-black text-white flex flex-col items-center justify-center gap-4 p-6 text-center">
        <ShieldAlert size={48} className="text-red-500" />
        <h2 className="text-2xl font-black text-neutral-100">Room Unavailable</h2>
        <p className="text-neutral-500 max-w-md">{error || "The watch party room does not exist or has expired."}</p>
        <button
          onClick={handleLeaveRoom}
          className="mt-4 px-6 py-2.5 bg-neutral-900 border border-neutral-800 hover:border-neutral-700 rounded-xl font-bold transition-all text-sm cursor-pointer"
        >
          Return to Dashboard
        </button>
      </div>
    );
  }

  const hostMember = room.participants.find((p) => p._id === room.host_id);
  const hostUsername = hostMember ? hostMember.username : "Host";
  const displayTitle = isYouTubeRoom
    ? activeYouTubeTitle || room.youtube_title || "YouTube Watch Party"
    : media?.title || room.room_name;

  return (
    <div className="w-full min-h-[calc(100dvh-72px)] bg-black text-white flex flex-col pb-8 pt-2 sm:pt-4">
      {/* ── Room Details Header Bar ── */}
      <div className="w-full bg-[#0a0a0a]/60 backdrop-blur-sm border border-neutral-900 rounded-2xl p-3 sm:p-5 mb-3 sm:mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4">
        <div className="flex items-center gap-3 sm:gap-4 min-w-0">
          <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl bg-purple-600/10 border border-purple-600/20 flex items-center justify-center flex-shrink-0 text-purple-400">
            <Volume2 className="w-5 h-5 sm:w-6 sm:h-6 animate-pulse" />
          </div>
          <div className="flex flex-col gap-1 min-w-0 flex-1">
            {/* Row 1: Room Name + Public/Private pill */}
            <div className="flex items-center justify-between sm:justify-start gap-2 min-w-0">
              <h1 className="text-base sm:text-xl font-bold tracking-tight text-neutral-100 truncate">
                {room.room_name}
              </h1>
              {room.is_private ? (
                <span className="flex items-center gap-1 text-[10px] font-semibold text-red-400 bg-red-500/10 border border-red-500/20 px-2 py-0.5 rounded-full shrink-0">
                  <Lock size={10} /> Private
                </span>
              ) : (
                <span className="flex items-center gap-1 text-[10px] font-semibold text-purple-400 bg-purple-500/10 border border-purple-500/20 px-2 py-0.5 rounded-full shrink-0">
                  <Globe size={10} /> Public
                </span>
              )}
            </div>

            {/* Row 2: Host + Source badge */}
            <div className="flex items-center gap-2 text-xs text-neutral-500 font-medium min-w-0">
              <span className="flex items-center gap-1 min-w-0 truncate">
                <Crown size={12} className="text-amber-500 flex-shrink-0" />
                <span className="truncate">
                  <span className="hidden sm:inline">Host: </span>
                  <strong className="text-neutral-300">{isHost ? "You" : hostUsername}</strong>
                </span>
              </span>
              {(isYouTubeRoom || catalogSource) && (
                <span className="text-neutral-700 select-none">·</span>
              )}
              {isYouTubeRoom ? (
                <span className="flex items-center gap-1 text-[10px] font-semibold text-red-400 bg-red-600/15 border border-red-500/30 px-2 py-0.5 rounded-full shrink-0">
                  <Youtube size={11} /> YouTube
                </span>
              ) : catalogSource ? (
                <span
                  className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border shrink-0 ${
                    catalogSource.isFullStream
                      ? "text-emerald-400 bg-emerald-500/10 border-emerald-500/25"
                      : "text-amber-400 bg-amber-500/10 border-amber-500/25"
                  }`}
                >
                  <span className="sm:hidden">
                    {catalogSource.isFullStream ? "Full HD" : "Trailer"}
                  </span>
                  <span className="hidden sm:inline">{catalogSource.label}</span>
                </span>
              ) : null}
            </div>
          </div>
        </div>

        {/* Member list and Actions — always a clean single row on mobile */}
        <div className="flex items-center justify-between sm:justify-end gap-2 sm:gap-3 flex-shrink-0 border-t border-neutral-900/80 pt-2.5 sm:border-t-0 sm:pt-0">
          <div className="flex items-center gap-1.5 sm:gap-2">
            <RoomMembersDialog
              room={room}
              onLeaveRoom={handleLeaveRoom}
              onCloseRoom={handleCloseRoom}
            />
            <ShareRoomButton
              roomId={room._id}
              roomName={room.room_name}
              mediaTitle={displayTitle}
              inviterName={authUser?.username || hostUsername}
              isPrivate={room.is_private}
            />
          </div>

          {isHost ? (
            <button
              onClick={handleCloseRoom}
              disabled={closing}
              className="flex items-center gap-1.5 sm:gap-2 text-[11px] sm:text-xs font-bold text-red-400 hover:text-red-300 bg-red-500/10 border border-red-500/25 px-2.5 sm:px-4 py-1.5 sm:py-2 rounded-full cursor-pointer transition-colors disabled:opacity-50 whitespace-nowrap"
            >
              <LogOut size={13} />
              <span>
                {closing ? "Closing..." : (
                  <>
                    Close<span className="hidden sm:inline"> Party</span>
                  </>
                )}
              </span>
            </button>
          ) : (
            <button
              onClick={handleLeaveRoom}
              className="flex items-center gap-1.5 sm:gap-2 text-[11px] sm:text-xs font-bold text-red-400 hover:text-red-300 bg-red-500/10 border border-red-500/25 px-2.5 sm:px-4 py-1.5 sm:py-2 rounded-full cursor-pointer transition-colors whitespace-nowrap"
            >
              <LogOut size={13} />
              <span>
                Leave<span className="hidden sm:inline"> Room</span>
              </span>
            </button>
          )}
        </div>
      </div>

      {/* ── Main Split View Grid ──
           Mobile order: Video Player → Live Chat → Media Info (so viewers can watch & chat without scrolling past synopsis).
           Desktop (lg+) order: Left column [Video Player + Media Info], Right column [Live Chat]. */}
      <div className="grid grid-cols-1 lg:grid-cols-[1.75fr_1fr] gap-4 sm:gap-6 items-start">
        {/* 1. Synchronized Video Player */}
        <div className="lg:col-start-1 lg:row-start-1 relative w-full aspect-[16/9] rounded-2xl overflow-hidden bg-neutral-950 border border-neutral-900 shadow-2xl group">
          {/* Live syncing breathe dot */}
          <div className="absolute top-2.5 left-2.5 sm:top-4 sm:left-4 z-40 bg-black/65 backdrop-blur-md px-2.5 py-1 sm:px-3.5 sm:py-1.5 rounded-full border border-white/10 flex items-center gap-1.5 sm:gap-2 text-[9px] sm:text-[10px] font-black text-neutral-300 uppercase tracking-wider sm:tracking-widest select-none">
            <span
              className={`w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full animate-ping absolute ${
                syncStatus === "buffering"
                  ? "bg-amber-500"
                  : syncStatus === "nudging" || syncStatus === "seeking"
                    ? "bg-purple-500"
                    : "bg-emerald-500"
              }`}
            />
            <span
              className={`w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full relative ${
                syncStatus === "buffering"
                  ? "bg-amber-500"
                  : syncStatus === "nudging" || syncStatus === "seeking"
                    ? "bg-purple-500"
                    : "bg-emerald-500"
              }`}
            />
            <span>
              {syncStatus === "nudging"
                ? "Syncing"
                : syncStatus === "seeking"
                  ? "Catching Up"
                  : syncStatus === "buffering"
                    ? "Buffering"
                    : "Live Sync"}
            </span>
            {rttMs > 0 && (
              <span className="text-neutral-400 font-mono normal-case tracking-normal">
                · {rttMs}ms
              </span>
            )}
          </div>

          {/* Video Player (R2 HLS / MP4 or YouTube IFrame) */}
          {activeYouTubeId ? (
            <YouTubePlayer
              ref={playerRef}
              videoId={activeYouTubeId}
              className="w-full h-full"
              isHost={isHost}
              onMediaAction={handleHostMediaAction}
              onVideoTitle={(title) => setActiveYouTubeTitle(title)}
            />
          ) : (
            <VideoPlayer
              ref={playerRef}
              src={
                catalogSource?.kind === "video"
                  ? catalogSource.url
                  : media?.media_assets.trailer.url
              }
              poster={media?.media_assets.backdrop.url}
              className="w-full h-full"
              isHost={isHost}
              onMediaAction={handleHostMediaAction}
            />
          )}

          {!isHost && showControlNotice && (
            <div className="absolute inset-0 z-50 bg-black/85 backdrop-blur-sm flex flex-col items-center justify-center gap-2 sm:gap-4 p-3 sm:p-6 text-center">
              <div className="w-9 h-9 sm:w-14 sm:h-14 rounded-xl sm:rounded-2xl bg-purple-600/10 border border-purple-600/20 flex items-center justify-center text-purple-400 flex-shrink-0">
                <Crown className="w-4 h-4 sm:w-6 sm:h-6" />
              </div>
              <div className="space-y-0.5 sm:space-y-1">
                <h3 className="text-sm sm:text-lg font-bold text-neutral-100 leading-tight">
                  {isHost ? "You" : hostUsername} is controlling playback
                </h3>
                <p className="text-[11px] sm:text-xs text-neutral-400 max-w-xs leading-snug">
                  Play, pause, and seek sync automatically from the host.
                </p>
              </div>
              <button
                onClick={handleDismissControlNotice}
                className="px-4 py-1.5 sm:px-5 sm:py-2.5 bg-purple-600 hover:bg-purple-700 text-white text-xs sm:text-sm font-bold rounded-xl transition-all active:scale-95 cursor-pointer"
              >
                Got it
              </button>
            </div>
          )}
        </div>

        {/* 2. Live Chat (right below video on mobile, right column on desktop) */}
        <div className="lg:col-start-2 lg:row-start-1 lg:row-span-2 w-full">
          <RoomChat
            roomId={room._id}
            mediaTitle={displayTitle}
            onUserJoined={handleUserJoined}
            onUserLeft={handleUserLeft}
            onRoomClosed={handleRoomClosed}
          />
        </div>

        {/* 3. Media Info Section */}
        {isYouTubeRoom ? (
          <div className="lg:col-start-1 lg:row-start-2 bg-[#070707] border border-neutral-900 rounded-2xl p-4 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-neutral-900 pb-3 sm:pb-4">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-red-400 mb-1">
                  <Youtube className="w-4 h-4" />
                  <span>YouTube Watch Party</span>
                </div>
                <h2 className="text-lg sm:text-xl font-black text-white tracking-tight truncate">
                  {displayTitle}
                </h2>
              </div>
              {activeYouTubeId && (
                <a
                  href={`https://www.youtube.com/watch?v=${activeYouTubeId}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-neutral-400 hover:text-white bg-neutral-900/80 border border-neutral-800 px-3 py-1.5 rounded-lg transition-colors w-fit shrink-0"
                >
                  <span>Open on YouTube</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>

            {isHost ? (
              <form onSubmit={handleSwitchYouTubeVideo} className="space-y-2.5">
                <label className="block text-xs font-bold uppercase tracking-widest text-neutral-400">
                  Switch YouTube Video (Live for Everyone)
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <div className="relative flex-1">
                    <Link2 className="w-4 h-4 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={switchUrlInput}
                      onChange={(e) => {
                        setSwitchUrlInput(e.target.value);
                        if (switchError) setSwitchError(null);
                      }}
                      placeholder="Paste a new YouTube link or video ID..."
                      className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-neutral-950 border border-neutral-800 text-sm text-white placeholder-neutral-500 focus:outline-none focus:border-red-500/70 transition-colors"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={switchingVideo || !switchUrlInput.trim()}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs sm:text-sm font-bold transition-all active:scale-95 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
                  >
                    <RefreshCw className={`w-4 h-4 ${switchingVideo ? "animate-spin" : ""}`} />
                    <span>{switchingVideo ? "Switching..." : "Load Video"}</span>
                  </button>
                </div>
                {switchError && (
                  <p className="text-xs text-red-400 font-medium">{switchError}</p>
                )}
              </form>
            ) : (
              <p className="text-xs sm:text-sm text-neutral-400">
                Synced with <strong className="text-neutral-200">{hostUsername}</strong>. If the host switches videos, your player will update automatically.
              </p>
            )}
          </div>
        ) : media ? (
          <div className="lg:col-start-1 lg:row-start-2 bg-[#070707] border border-neutral-900 rounded-2xl p-4 sm:p-6 space-y-4">
            <div className="flex flex-col gap-1 border-b border-neutral-900 pb-3 sm:pb-4">
              <h2 className="text-lg sm:text-2xl font-black text-white tracking-tight">{media.title}</h2>
              <div className="flex flex-wrap gap-1.5 sm:gap-2 mt-1.5 sm:mt-2">
                {media.genres.map((g) => (
                  <span
                    key={g}
                    className="text-[10px] border border-neutral-800 text-neutral-400 px-2.5 sm:px-3 py-0.5 sm:py-1 rounded-full bg-neutral-900/60 font-semibold"
                  >
                    {g}
                  </span>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-[2fr_1fr] gap-4 sm:gap-6 pt-1">
              {/* Synopsis */}
              <div className="space-y-1.5 sm:space-y-2">
                <h3 className="text-xs font-bold text-neutral-500 uppercase tracking-widest">Synopsis</h3>
                <p className="text-xs sm:text-sm leading-relaxed text-neutral-300 font-light">{media.description}</p>
              </div>

              {/* Cast & Details */}
              <div className="space-y-3 text-xs border-t md:border-t-0 md:border-l border-neutral-900 pt-3 sm:pt-4 md:pt-0 md:pl-6">
                <div>
                  <h4 className="text-[10px] font-bold text-neutral-500 uppercase tracking-widest mb-1.5">Details</h4>
                  {media.director && (
                    <div className="mb-2">
                      <span className="text-neutral-500">Director: </span>
                      <span className="text-neutral-300 font-semibold">{media.director}</span>
                    </div>
                  )}
                  {media.cast?.length > 0 && (
                    <div>
                      <span className="text-neutral-500">Cast: </span>
                      <span className="text-neutral-300 font-semibold leading-relaxed">{media.cast.slice(0, 4).join(", ")}</span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
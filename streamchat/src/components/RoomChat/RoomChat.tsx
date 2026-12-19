import { useEffect, useRef, useState, useCallback } from "react";
import { useAuthContext } from "@/contexts/authContext";
import type { IChatMessage, IChatReaction } from "@/types/IRoom";
import { getSocket } from "@/lib/socket";
import { fetchRoomMessagesAPI } from "@/api/chat";
import {
  MessageSquare,
  Plus,
  Send,
  Smile,
  SmilePlus,
  Sparkles,
  Wifi,
  WifiOff,
} from "lucide-react";
import {
  EmojiPickerPopover,
  QUICK_REACTION_EMOJIS,
} from "./EmojiPickerPopover";

interface RoomChatProps {
  roomId: string;
  mediaTitle: string;
  onUserJoined?: (user: { userId: string; username: string }) => void;
  onUserLeft?: (user: { userId: string }) => void;
  onRoomClosed?: () => void;
}

interface ReactionEventPayload {
  messageId: string;
  emoji: string;
  userId: string;
  username: string;
  action: "add" | "remove";
}

interface GroupedReaction {
  emoji: string;
  count: number;
  users: string[];
  reactedByMe: boolean;
}

/**
 * WhatsApp-style reaction reducer (idempotent for optimistic UI + socket echo):
 * - "remove": removes that user's matching emoji reaction.
 * - "add": replaces any existing reaction from that user with the new emoji.
 */
function applyWhatsAppReaction(
  reactions: IChatReaction[],
  event: Pick<ReactionEventPayload, "userId" | "username" | "emoji" | "action">
): IChatReaction[] {
  if (event.action === "remove") {
    return reactions.filter(
      (r) => !(r.userId === event.userId && r.emoji === event.emoji)
    );
  }
  const withoutUser = reactions.filter((r) => r.userId !== event.userId);
  return [
    ...withoutUser,
    { emoji: event.emoji, userId: event.userId, username: event.username },
  ];
}

function groupReactions(
  reactions: IChatReaction[],
  currentUserId?: string
): GroupedReaction[] {
  const map = new Map<string, GroupedReaction>();
  for (const r of reactions) {
    const existing = map.get(r.emoji);
    if (existing) {
      existing.count += 1;
      existing.users.push(r.username);
      if (r.userId === currentUserId) existing.reactedByMe = true;
    } else {
      map.set(r.emoji, {
        emoji: r.emoji,
        count: 1,
        users: [r.username],
        reactedByMe: r.userId === currentUserId,
      });
    }
  }
  return Array.from(map.values());
}

export function RoomChat({ roomId, mediaTitle, onUserJoined, onUserLeft, onRoomClosed }: RoomChatProps) {
  const { authUser } = useAuthContext();
  const [messages, setMessages] = useState<IChatMessage[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [isConnected, setIsConnected] = useState(false);
  const [showInputEmojiPicker, setShowInputEmojiPicker] = useState(false);
  const [activeReactionMsgId, setActiveReactionMsgId] = useState<string | null>(null);
  const [expandedPickerMsgId, setExpandedPickerMsgId] = useState<string | null>(null);

  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const socketRef = useRef<ReturnType<typeof getSocket> | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const inputEmojiBtnRef = useRef<HTMLButtonElement>(null);
  const reactionBarRef = useRef<HTMLDivElement>(null);
  const prevMessageCountRef = useRef(0);
  const messagesRef = useRef<IChatMessage[]>(messages);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  // Keep the latest mediaTitle available inside the socket effect without
  // needing it in that effect's dependency array (it changes async, mid-session,
  // and shouldn't tear down/rebuild the socket listeners when it does).
  const mediaTitleRef = useRef(mediaTitle);
  useEffect(() => {
    mediaTitleRef.current = mediaTitle;
  }, [mediaTitle]);

  // Dismiss quick-reaction pill on outside click or Escape
  useEffect(() => {
    if (!activeReactionMsgId) return;

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (reactionBarRef.current?.contains(target)) return;
      if (target?.closest?.(`[data-reaction-trigger="${activeReactionMsgId}"]`)) return;
      setActiveReactionMsgId(null);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setActiveReactionMsgId(null);
    };

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [activeReactionMsgId]);

  // ── Load chat history on mount ───────────────────────────────────────────
  useEffect(() => {
    let cancelled = false;
    async function loadHistory() {
      try {
        const res = await fetchRoomMessagesAPI(roomId);
        if (cancelled) return;
        const history: IChatMessage[] = res.data.data.messages.map((m) => ({
          _id: m._id,
          userId: m.userId,
          username: m.username,
          message: m.message,
          reactions: Array.isArray(m.reactions) ? m.reactions : [],
          timestamp: new Date(m.timestamp).toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          }),
        }));
        setMessages((prev) => [...prev, ...history]);
      } catch (err) {
        console.error("[Chat] Failed to load history:", err);
      }
    }
    loadHistory();
    return () => { cancelled = true; };
  }, [roomId]);

  // Scroll chat to bottom ONLY when new messages arrive (never when reacting to older messages)
  useEffect(() => {
    if (messages.length > prevMessageCountRef.current && messagesContainerRef.current) {
      messagesContainerRef.current.scrollTo({
        top: messagesContainerRef.current.scrollHeight,
        behavior: "smooth",
      });
    }
    prevMessageCountRef.current = messages.length;
  }, [messages.length]);

  // Socket.IO setup — joins the room and attaches chat listeners.
  // NOTE: This effect does NOT connect or disconnect the socket itself.
  // RoomPage owns the connect/disconnect lifecycle (connects on mount,
  // disconnects on unmount/roomId change) since that maps to "user is in this room."
  // This effect only attaches/detaches its own listeners and joins/leaves the room,
  // so it can safely re-run without killing the shared connection for other consumers
  // (e.g. RoomPage's video-sync listeners).
  useEffect(() => {
    if (!authUser?._id || !authUser?.username) return;

    const socket = getSocket(authUser._id, authUser.username);
    socketRef.current = socket;

    // ── Event handlers ──────────────────────────────────────────────────────

    const handleConnect = () => {
      setIsConnected(true);
      // Join the room immediately after connecting
      socket.emit("join_room", { roomId });
      // Welcome system message appended after history
      setMessages((prev) => [
        ...prev,
        {
          _id: `system-${Date.now()}`,
          userId: "system",
          username: "System",
          message: `Welcome to the watch party for "${mediaTitleRef.current || "Movie"}"! 🍿`,
          reactions: [],
          timestamp: new Date().toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          }),
        },
      ]);
    };

    const handleDisconnect = () => {
      setIsConnected(false);
    };

    const handleNewMessage = (msg: {
      _id: string;
      userId: string;
      username: string;
      message: string;
      reactions?: IChatReaction[];
      timestamp: string;
    }) => {
      const chatMsg: IChatMessage = {
        _id: msg._id,
        userId: msg.userId,
        username: msg.username,
        message: msg.message,
        reactions: Array.isArray(msg.reactions) ? msg.reactions : [],
        timestamp: new Date(msg.timestamp).toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        }),
      };
      setMessages((prev) => [...prev, chatMsg]);
    };

    const handleMessageReaction = (event: ReactionEventPayload) => {
      if (!event?.messageId || !event?.emoji || !event?.userId) return;
      setMessages((prev) =>
        prev.map((m) =>
          m._id === event.messageId
            ? { ...m, reactions: applyWhatsAppReaction(m.reactions, event) }
            : m
        )
      );
    };

    const handleError = (err: { message: string }) => {
      console.error("[Socket] Error:", err.message);
    };

    const handleUserJoined = (data: { userId: string; username: string }) => {
      // System announcement in chat
      setMessages((prev) => [
        ...prev,
        {
          _id: `system-join-${data.userId}-${Date.now()}`,
          userId: "system",
          username: "System",
          message: `${data.username} joined the watch party 🎉`,
          reactions: [],
          timestamp: new Date().toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          }),
        },
      ]);
      // Notify parent to update the participants list
      onUserJoined?.(data);
    };

    const handleUserLeft = (data: { userId: string; username?: string }) => {
      // System announcement in chat
      const displayName = data.username || "A participant";
      setMessages((prev) => [
        ...prev,
        {
          _id: `system-leave-${data.userId}-${Date.now()}`,
          userId: "system",
          username: "System",
          message: `${displayName} left the watch party 👋`,
          reactions: [],
          timestamp: new Date().toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          }),
        },
      ]);
      // Notify parent to remove them from the participants list
      onUserLeft?.(data);
    };

    const handleRoomClosed = () => {
      onRoomClosed?.();
    };

    socket.on("connect", handleConnect);
    socket.on("disconnect", handleDisconnect);
    socket.on("new_message", handleNewMessage);
    socket.on("message_reaction", handleMessageReaction);
    socket.on("error", handleError);
    socket.on("user_joined", handleUserJoined);
    socket.on("user_left", handleUserLeft);
    socket.on("room_closed", handleRoomClosed);

    // RoomPage guarantees the socket is connected (or connecting) by the time
    // this mounts. If it's already connected, join immediately; otherwise
    // handleConnect will join once the connection completes.
    if (socket.connected) {
      socket.emit("join_room", { roomId });
      queueMicrotask(() => setIsConnected(true));
    }

    return () => {
      socket.emit("leave_room", { roomId });
      socket.off("connect", handleConnect);
      socket.off("disconnect", handleDisconnect);
      socket.off("new_message", handleNewMessage);
      socket.off("message_reaction", handleMessageReaction);
      socket.off("error", handleError);
      socket.off("user_joined", handleUserJoined);
      socket.off("user_left", handleUserLeft);
      socket.off("room_closed", handleRoomClosed);
      // Intentionally no disconnectSocket() here — the shared socket's
      // connect/disconnect lifecycle belongs to RoomPage, not this component.
    };
  }, [authUser?._id, authUser?.username, roomId]);

  const handleInsertEmoji = useCallback((emoji: string) => {
    const input = inputRef.current;
    if (!input) {
      setChatInput((prev) => prev + emoji);
      return;
    }

    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? input.value.length;
    setChatInput((prev) => prev.slice(0, start) + emoji + prev.slice(end));

    requestAnimationFrame(() => {
      const nextPos = start + emoji.length;
      input.focus();
      input.setSelectionRange(nextPos, nextPos);
    });
  }, []);

  const handleReactToMessage = useCallback(
    (messageId: string, emoji: string) => {
      if (!authUser?._id || !authUser?.username || !socketRef.current?.connected) return;

      const targetMsg = messagesRef.current.find((m) => m._id === messageId);
      if (!targetMsg || targetMsg.userId === "system") return;

      const existingMine = targetMsg.reactions.find((r) => r.userId === authUser._id);
      const action: "add" | "remove" = existingMine?.emoji === emoji ? "remove" : "add";

      const eventPayload = {
        userId: authUser._id,
        username: authUser.username,
        emoji,
        action,
      };

      // Optimistic local update (idempotent when server echoes message_reaction)
      setMessages((prev) =>
        prev.map((m) =>
          m._id === messageId
            ? { ...m, reactions: applyWhatsAppReaction(m.reactions, eventPayload) }
            : m
        )
      );

      socketRef.current.emit("react_message", {
        roomId,
        messageId,
        emoji,
        action,
      });

      setActiveReactionMsgId(null);
      setExpandedPickerMsgId(null);
    },
    [authUser, roomId]
  );

  const handleSendMessage = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      const trimmed = chatInput.trim();
      if (!trimmed || !socketRef.current?.connected) return;

      socketRef.current.emit("send_message", {
        roomId,
        message: trimmed,
      });

      setChatInput("");
      setShowInputEmojiPicker(false);
    },
    [chatInput, roomId]
  );

  const expandedTargetMsg = expandedPickerMsgId
    ? messages.find((m) => m._id === expandedPickerMsgId) ?? null
    : null;
  const expandedActiveEmoji =
    expandedTargetMsg?.reactions.find((r) => r.userId === authUser?._id)?.emoji ?? null;

  return (
    <div className="bg-[#070707] border border-neutral-900 rounded-2xl h-[380px] sm:h-[460px] lg:h-[calc(100vh-200px)] lg:min-h-[500px] flex flex-col overflow-hidden shadow-2xl relative">
      {/* Chat Header */}
      <div className="px-3.5 py-3 sm:px-5 sm:py-4 border-b border-neutral-900 bg-neutral-950 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <MessageSquare className="text-purple-500 flex-shrink-0" size={17} />
          <span className="font-bold text-xs sm:text-sm text-neutral-200 tracking-tight truncate">
            Live Discussion
          </span>
        </div>
        <div className="flex items-center gap-2 sm:gap-3 flex-shrink-0">
          {/* Connection status badge */}
          <div
            className={`flex items-center gap-1.5 text-[11px] sm:text-xs font-semibold px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full border transition-all duration-300 ${
              isConnected
                ? "text-emerald-400 bg-emerald-500/10 border-emerald-500/20"
                : "text-neutral-500 bg-neutral-900/60 border-neutral-800/60"
            }`}
          >
            {isConnected ? (
              <>
                <Wifi size={11} />
                <span>Live</span>
              </>
            ) : (
              <>
                <WifiOff size={11} />
                <span>Connecting…</span>
              </>
            )}
          </div>
          <div className="hidden sm:flex items-center gap-1.5 text-xs text-neutral-500">
            <span className="w-1.5 h-1.5 rounded-full bg-purple-500 animate-pulse" />
            <span>{messages.filter((m) => m.userId !== "system").length} messages</span>
          </div>
        </div>
      </div>

      {/* Chat Feed */}
      <div
        ref={messagesContainerRef}
        className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-3 sm:space-y-3.5 scrollbar-thin scrollbar-thumb-neutral-800 scrollbar-track-transparent"
      >
        {messages.map((msg, idx) => {
          const isMe = msg.userId === authUser?._id;
          const isSystem = msg.userId === "system";

          if (isSystem) {
            return (
              <div key={msg._id} className="flex justify-center my-2 select-none">
                <div className="bg-neutral-900/60 border border-neutral-800/80 px-3 py-1.5 rounded-xl text-center max-w-[90%]">
                  <span className="text-[11px] text-neutral-400 font-medium leading-normal flex items-center gap-1.5 justify-center">
                    <Sparkles size={11} className="text-purple-400" />
                    {msg.message}
                  </span>
                </div>
              </div>
            );
          }

          const grouped = groupReactions(msg.reactions, authUser?._id);
          const myReactionEmoji =
            msg.reactions.find((r) => r.userId === authUser?._id)?.emoji ?? null;
          const isBarOpen = activeReactionMsgId === msg._id;

          return (
            <div
              key={msg._id}
              className={`group flex flex-col max-w-[85%] gap-1 ${
                isMe ? "ml-auto items-end" : "mr-auto items-start"
              }`}
            >
              {/* Sender Name */}
              <span
                className={`text-[10px] font-bold tracking-wide ${
                  isMe ? "text-purple-400" : "text-neutral-400"
                }`}
              >
                {msg.username}
              </span>

              {/* Bubble + Reaction Trigger Row */}
              <div
                className={`relative flex items-center gap-1.5 ${
                  isMe ? "flex-row-reverse" : "flex-row"
                }`}
              >
                {/* WhatsApp-style Floating Quick-React Pill */}
                {isBarOpen && (
                  <div
                    ref={reactionBarRef}
                    className={`absolute z-30 flex items-center gap-0.5 rounded-full bg-[#0d0d0d]/95 backdrop-blur-md border border-neutral-800 px-1.5 py-1 shadow-2xl shadow-black/80 ${
                      idx === 0 ? "top-full mt-1.5" : "bottom-full mb-1.5"
                    } ${isMe ? "right-0" : "left-0"}`}
                  >
                    {QUICK_REACTION_EMOJIS.map((emoji) => {
                      const isMine = myReactionEmoji === emoji;
                      return (
                        <button
                          key={emoji}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleReactToMessage(msg._id, emoji);
                          }}
                          aria-label={`React with ${emoji}`}
                          className={`h-7 w-7 flex items-center justify-center rounded-full text-base leading-none transition-transform duration-100 hover:scale-125 active:scale-95 cursor-pointer ${
                            isMine
                              ? "bg-purple-600/35 ring-1 ring-purple-400/60"
                              : "hover:bg-white/10"
                          }`}
                        >
                          {emoji}
                        </button>
                      );
                    })}
                    <span className="h-4 w-px bg-neutral-800 mx-0.5" aria-hidden="true" />
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setActiveReactionMsgId(null);
                        setShowInputEmojiPicker(false);
                        setExpandedPickerMsgId(msg._id);
                      }}
                      title="More reactions"
                      aria-label="More reactions"
                      className="h-7 w-7 flex items-center justify-center rounded-full text-neutral-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                    >
                      <Plus size={14} />
                    </button>
                  </div>
                )}

                {/* Message Bubble */}
                <div
                  data-reaction-trigger={msg._id}
                  onClick={() => {
                    if (!isConnected) return;
                    if (window.getSelection()?.toString()) return;
                    setExpandedPickerMsgId(null);
                    setActiveReactionMsgId((prev) => (prev === msg._id ? null : msg._id));
                  }}
                  className={`p-3 rounded-2xl text-xs sm:text-sm leading-relaxed tracking-wide shadow-md cursor-pointer transition-colors ${
                    isMe
                      ? "bg-purple-600 text-white rounded-tr-none shadow-purple-950/10"
                      : "bg-neutral-900 border border-neutral-800/80 text-neutral-200 rounded-tl-none shadow-black/10"
                  }`}
                >
                  <p className="m-0 break-words font-normal whitespace-pre-wrap">
                    {msg.message}
                  </p>
                </div>

                {/* Hover/Focus Quick-React Button (Desktop + Accessible Trigger) */}
                {isConnected && (
                  <button
                    type="button"
                    data-reaction-trigger={msg._id}
                    onClick={(e) => {
                      e.stopPropagation();
                      setExpandedPickerMsgId(null);
                      setActiveReactionMsgId((prev) => (prev === msg._id ? null : msg._id));
                    }}
                    title="React to message"
                    aria-label="React to message"
                    className={`h-7 w-7 flex-shrink-0 flex items-center justify-center rounded-full bg-neutral-900/90 border border-neutral-800 text-neutral-400 hover:text-purple-300 hover:border-purple-500/40 transition-all cursor-pointer ${
                      isBarOpen
                        ? "opacity-100 text-purple-300 border-purple-500/40"
                        : "opacity-0 group-hover:opacity-100 focus:opacity-100"
                    }`}
                  >
                    <SmilePlus size={14} />
                  </button>
                )}
              </div>

              {/* Reaction Pills */}
              {grouped.length > 0 && (
                <div
                  className={`flex flex-wrap items-center gap-1 -mt-0.5 ${
                    isMe ? "justify-end" : "justify-start"
                  }`}
                >
                  {grouped.map((group) => (
                    <button
                      key={group.emoji}
                      type="button"
                      disabled={!isConnected}
                      onClick={() => handleReactToMessage(msg._id, group.emoji)}
                      title={group.users.join(", ")}
                      aria-label={`${group.emoji} ${group.count} (${group.users.join(", ")})`}
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border transition-all cursor-pointer active:scale-95 disabled:cursor-default ${
                        group.reactedByMe
                          ? "bg-purple-500/20 border-purple-500/50 text-purple-200"
                          : "bg-neutral-900/95 border-neutral-800 text-neutral-300 hover:border-neutral-700"
                      }`}
                    >
                      <span className="text-xs leading-none">{group.emoji}</span>
                      {group.count > 1 && <span>{group.count}</span>}
                    </button>
                  ))}
                </div>
              )}

              {/* Time Badge */}
              <span className="text-[9px] text-neutral-500 tracking-wider px-1">
                {msg.timestamp}
              </span>
            </div>
          );
        })}
        {/* End of messages anchor */}
      </div>

      {/* Expanded Full Emoji Picker for Message Reactions (+ button) */}
      {expandedPickerMsgId && (
        <div className="absolute bottom-[66px] sm:bottom-[74px] left-1/2 -translate-x-1/2 z-50">
          <EmojiPickerPopover
            activeEmoji={expandedActiveEmoji}
            closeOnSelect
            onSelect={(emoji) => handleReactToMessage(expandedPickerMsgId, emoji)}
            onClose={() => setExpandedPickerMsgId(null)}
          />
        </div>
      )}

      {/* Input Emoji Picker Popover */}
      {showInputEmojiPicker && (
        <div className="absolute bottom-[66px] sm:bottom-[74px] left-2.5 sm:left-3.5 z-50">
          <EmojiPickerPopover
            ignoreRef={inputEmojiBtnRef}
            onSelect={handleInsertEmoji}
            onClose={() => setShowInputEmojiPicker(false)}
          />
        </div>
      )}

      {/* Chat Input Bar */}
      <form
        onSubmit={handleSendMessage}
        className="p-2.5 sm:p-3.5 bg-neutral-950 border-t border-neutral-900/80 flex items-center gap-2"
      >
        <button
          ref={inputEmojiBtnRef}
          type="button"
          disabled={!isConnected}
          onClick={() => {
            setActiveReactionMsgId(null);
            setExpandedPickerMsgId(null);
            setShowInputEmojiPicker((prev) => !prev);
          }}
          title="Add emoji"
          aria-label="Add emoji"
          className={`h-10 w-10 flex-shrink-0 flex items-center justify-center rounded-xl border transition-all duration-200 cursor-pointer active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed ${
            showInputEmojiPicker
              ? "bg-purple-600/20 border-purple-500/40 text-purple-300"
              : "bg-neutral-900/60 hover:bg-neutral-900 border-neutral-800/80 text-neutral-400 hover:text-neutral-200"
          }`}
        >
          <Smile size={18} />
        </button>
        <input
          ref={inputRef}
          type="text"
          value={chatInput}
          onChange={(e) => setChatInput(e.target.value)}
          placeholder={isConnected ? "React to the movie…" : "Connecting to chat…"}
          disabled={!isConnected}
          className="flex-1 min-w-0 bg-neutral-900/60 hover:bg-neutral-900/90 focus:bg-neutral-900 border border-neutral-800/80 focus:border-purple-600/50 rounded-xl px-3.5 sm:px-4 py-2.5 sm:py-3 text-base sm:text-sm text-neutral-100 placeholder-neutral-500 focus:outline-none transition-all duration-200 disabled:opacity-40 disabled:cursor-not-allowed"
        />
        <button
          type="submit"
          disabled={!chatInput.trim() || !isConnected}
          className="h-10 w-10 flex-shrink-0 flex items-center justify-center bg-purple-600 hover:bg-purple-700 disabled:bg-neutral-900 text-white disabled:text-neutral-600 rounded-xl transition-all duration-200 cursor-pointer active:scale-95 shadow-lg shadow-purple-900/10 disabled:cursor-not-allowed"
        >
          <Send size={15} />
        </button>
      </form>
    </div>
  );
}
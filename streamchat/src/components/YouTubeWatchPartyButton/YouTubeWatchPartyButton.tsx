import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { CheckCircle2, Globe, Link2, Lock, Youtube } from "lucide-react";
import useCreateRoom from "@/hooks/room/useCreateRoom";
import { extractYouTubeVideoId, getYouTubeThumbnailUrl } from "@/lib/youtubeApi";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

type YouTubeWatchPartyButtonProps = {
  variant?: "navbar" | "drawer";
  onOpen?: () => void;
  onSuccess?: () => void;
};

export function YouTubeWatchPartyButton({
  variant = "navbar",
  onOpen,
  onSuccess,
}: YouTubeWatchPartyButtonProps) {
  const navigate = useNavigate();
  const { createRoom, loading, error } = useCreateRoom();

  const [open, setOpen] = useState(false);
  const [youtubeInput, setYoutubeInput] = useState("");
  const [roomName, setRoomName] = useState("");
  const [isPrivate, setIsPrivate] = useState(false);
  const [password, setPassword] = useState("");
  const [urlError, setUrlError] = useState<string | null>(null);

  const extractedId = extractYouTubeVideoId(youtubeInput);

  const handleCreateRoom = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    setUrlError(null);

    if (!extractedId) {
      setUrlError("Please paste a valid YouTube link or 11-character video ID.");
      return;
    }
    if (!roomName.trim()) return;
    if (isPrivate && !password.trim()) return;

    const roomId = await createRoom({
      source_type: "youtube",
      youtube_video_id: extractedId,
      room_name: roomName.trim(),
      is_private: isPrivate,
      password: isPrivate ? password : undefined,
    });

    if (roomId) {
      setOpen(false);
      setYoutubeInput("");
      setRoomName("");
      setPassword("");
      setIsPrivate(false);
      onSuccess?.();
      navigate(`/browse/rooms/${roomId}`);
    }
  };

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (nextOpen) {
      onOpen?.();
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange} modal={false}>
      <DialogTrigger
        className={
          variant === "drawer"
            ? "flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-semibold text-red-400 bg-red-600/10 hover:bg-red-600/20 border border-red-500/20 transition-colors text-left cursor-pointer w-full"
            : "flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-bold text-white bg-red-600/90 hover:bg-red-600 border border-red-500/40 shadow-md shadow-red-600/20 transition-all active:scale-95 cursor-pointer"
        }
      >
        <Youtube className="h-4 w-4 shrink-0" />
        <span>YouTube Party</span>
      </DialogTrigger>

      <DialogContent
        initialFocus={false}
        className="max-w-md max-h-[85dvh] overflow-y-auto p-5 sm:p-8 bg-black/95 backdrop-blur-md border border-gray-600 text-white rounded-2xl shadow-2xl"
      >
        <DialogTitle className="text-xl sm:text-2xl font-bold mb-1 flex items-center gap-2">
          <Youtube className="h-6 w-6 text-red-500" />
          YouTube Watch Party
        </DialogTitle>
        <p className="text-xs sm:text-sm text-gray-400 mb-5 sm:mb-6">
          Paste any YouTube video, movie, or documentary link and watch it in sync with friends.
        </p>

        <form onSubmit={handleCreateRoom} className="space-y-4 sm:space-y-5">
          {/* YouTube URL Field */}
          <div>
            <label htmlFor="yt-party-url" className="block text-sm text-gray-300 font-medium mb-2">
              YouTube Video Link
            </label>
            <div className="relative">
              <Link2 className="h-4 w-4 text-gray-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="yt-party-url"
                type="text"
                inputMode="url"
                autoComplete="off"
                required
                value={youtubeInput}
                onChange={(e) => {
                  setYoutubeInput(e.target.value);
                  if (urlError) setUrlError(null);
                }}
                onPointerDown={(e) => e.stopPropagation()}
                placeholder="https://www.youtube.com/watch?v=..."
                className="w-full pl-10 pr-4 py-3 rounded-lg bg-transparent border border-gray-500 text-base sm:text-sm text-white placeholder-gray-500 select-text focus:outline-none focus:border-red-500 focus:ring-1 focus:ring-red-500 transition-colors"
              />
            </div>

            {extractedId && (
              <div className="mt-3 rounded-xl overflow-hidden border border-white/10 bg-neutral-950">
                <div className="relative aspect-video w-full bg-black">
                  <img
                    src={getYouTubeThumbnailUrl(extractedId)}
                    alt="YouTube video preview"
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute bottom-2 left-2 flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/80 border border-emerald-500/30 text-[11px] font-semibold text-emerald-400">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Ready · {extractedId}
                  </div>
                </div>
              </div>
            )}

            {youtubeInput.trim() !== "" && !extractedId && (
              <p className="text-xs text-amber-400 mt-1.5">
                Supports youtube.com/watch?v=..., youtu.be/..., shorts, live, or 11-char video ID.
              </p>
            )}
            {urlError && <p className="text-red-500 text-xs font-medium mt-1.5">{urlError}</p>}
          </div>

          {/* Room Name Field */}
          <div>
            <label htmlFor="yt-party-room-name" className="block text-sm text-gray-300 font-medium mb-2">
              Room Name
            </label>
            <input
              id="yt-party-room-name"
              type="text"
              inputMode="text"
              autoComplete="off"
              required
              value={roomName}
              onChange={(e) => setRoomName(e.target.value)}
              onPointerDown={(e) => e.stopPropagation()}
              placeholder="e.g. Late Night YouTube Session"
              className="w-full px-4 py-3 rounded-lg bg-transparent border border-gray-500 text-base sm:text-sm text-white placeholder-gray-500 select-text focus:outline-none focus:border-purple-500 focus:ring-1 focus:ring-purple-500 transition-colors"
            />
          </div>

          {/* Room Privacy */}
          <div>
            <label className="block text-sm text-gray-300 font-medium mb-2">Privacy Setup</label>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setIsPrivate(false)}
                className={`p-3 rounded-xl border-2 transition-all duration-200 flex flex-col items-center gap-2 ${
                  !isPrivate
                    ? "border-purple-500 bg-purple-500/10 text-purple-400"
                    : "border-gray-600 bg-transparent text-gray-400 hover:border-gray-400 cursor-pointer"
                }`}
              >
                <Globe size={22} className={!isPrivate ? "text-purple-400" : "text-gray-400"} />
                <span className="text-sm font-semibold">Public Room</span>
              </button>
              <button
                type="button"
                onClick={() => setIsPrivate(true)}
                className={`p-3 rounded-xl border-2 transition-all duration-200 flex flex-col items-center gap-2 ${
                  isPrivate
                    ? "border-red-500 bg-red-500/10 text-red-400"
                    : "border-gray-600 bg-transparent text-gray-400 hover:border-gray-400 cursor-pointer"
                }`}
              >
                <Lock size={22} className={isPrivate ? "text-red-400" : "text-gray-400"} />
                <span className="text-sm font-semibold">Private Room</span>
              </button>
            </div>
          </div>

          {isPrivate && (
            <div className="animate-in fade-in slide-in-from-top-2 duration-300">
              <label htmlFor="yt-party-room-password" className="block text-sm text-gray-300 font-medium mb-2">
                Room Password
              </label>
              <input
                id="yt-party-room-password"
                type="password"
                autoComplete="new-password"
                required={isPrivate}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onPointerDown={(e) => e.stopPropagation()}
                placeholder="Set a secret password"
                className="w-full px-4 py-3 rounded-lg bg-transparent border border-gray-500 text-base sm:text-sm text-white placeholder-gray-500 select-text focus:outline-none focus:border-red-500 focus:ring-1 focus:ring-red-500 transition-colors"
              />
            </div>
          )}

          {error && <p className="text-red-500 text-sm font-medium mt-1">{error}</p>}

          <button
            type="submit"
            disabled={loading || !extractedId}
            className={`w-full py-3 px-4 rounded-lg font-bold text-white transition-all duration-200 mt-4 shadow-lg ${
              loading || !extractedId
                ? "opacity-50 cursor-not-allowed bg-red-600"
                : "bg-gradient-to-r from-red-600 to-purple-600 hover:from-red-700 hover:to-purple-700 active:scale-[0.98] cursor-pointer shadow-red-600/25"
            }`}
          >
            {loading ? "Creating YouTube Party..." : "Launch YouTube Party"}
          </button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default YouTubeWatchPartyButton;

import { useEffect, useRef, useState } from "react";

export const QUICK_REACTION_EMOJIS = ["👍", "❤️", "😂", "🔥", "😮", "🍿"] as const;

interface EmojiCategory {
  id: string;
  label: string;
  icon: string;
  emojis: readonly string[];
}

const EMOJI_CATEGORIES: readonly EmojiCategory[] = [
  {
    id: "popular",
    label: "Popular",
    icon: "🔥",
    emojis: [
      "😂", "❤️", "🔥", "🍿", "😮", "😢", "👏", "🤯",
      "💀", "😭", "🎬", "🎉", "🙌", "💯", "👀", "🫡",
      "👍", "👎", "🫶", "✨", "😅", "🤩", "😱", "🥳",
    ],
  },
  {
    id: "smileys",
    label: "Smileys",
    icon: "😀",
    emojis: [
      "😀", "😄", "😁", "😆", "😅", "🤣", "😊", "😍",
      "🥰", "😘", "😎", "🤓", "🤔", "🤨", "😏", "🙄",
      "😬", "😳", "🥺", "😤", "😡", "🤬", "😴", "🤤",
    ],
  },
  {
    id: "gestures",
    label: "Gestures",
    icon: "👍",
    emojis: [
      "👍", "👎", "✌️", "🤞", "🤙", "👌", "🫶", "💪",
      "🙏", "🤝", "👋", "✋", "👊", "✊", "🫰", "🫵",
      "💃", "🕺", "👑", "🧠", "🫂", "🗣️", "🫡", "🤫",
    ],
  },
  {
    id: "vibes",
    label: "Vibes",
    icon: "✨",
    emojis: [
      "❤️", "🧡", "💛", "💚", "💙", "💜", "🖤", "🤍",
      "💔", "💖", "💥", "⚡", "🌟", "🏆", "🎯", "🎵",
      "🎧", "🍕", "🍔", "🥤", "☕", "🍺", "🌹", "🚀",
    ],
  },
];

interface EmojiPickerPopoverProps {
  onSelect: (emoji: string) => void;
  onClose: () => void;
  activeEmoji?: string | null;
  closeOnSelect?: boolean;
  ignoreRef?: React.RefObject<HTMLElement | null>;
  className?: string;
}

export function EmojiPickerPopover({
  onSelect,
  onClose,
  activeEmoji = null,
  closeOnSelect = false,
  ignoreRef,
  className = "",
}: EmojiPickerPopoverProps) {
  const [activeCategoryId, setActiveCategoryId] = useState(EMOJI_CATEGORIES[0].id);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (popoverRef.current?.contains(target)) return;
      if (ignoreRef?.current?.contains(target)) return;
      onClose();
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose, ignoreRef]);

  const currentCategory =
    EMOJI_CATEGORIES.find((cat) => cat.id === activeCategoryId) ?? EMOJI_CATEGORIES[0];

  return (
    <div
      ref={popoverRef}
      role="dialog"
      aria-label="Emoji picker"
      className={`w-[264px] sm:w-[280px] rounded-2xl bg-[#0d0d0d]/95 backdrop-blur-md border border-neutral-800 shadow-2xl shadow-black/80 overflow-hidden select-none z-50 ${className}`}
    >
      {/* Category tabs */}
      <div className="flex items-center justify-between px-2 py-1.5 border-b border-neutral-800/80 bg-neutral-950/80">
        <div className="flex items-center gap-1">
          {EMOJI_CATEGORIES.map((category) => {
            const isActive = category.id === currentCategory.id;
            return (
              <button
                key={category.id}
                type="button"
                onClick={() => setActiveCategoryId(category.id)}
                title={category.label}
                aria-label={category.label}
                className={`h-7 w-8 flex items-center justify-center rounded-lg text-sm transition-colors cursor-pointer ${
                  isActive
                    ? "bg-purple-600/25 ring-1 ring-purple-500/40"
                    : "hover:bg-white/5 opacity-70 hover:opacity-100"
                }`}
              >
                {category.icon}
              </button>
            );
          })}
        </div>
        <span className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500 pr-1">
          {currentCategory.label}
        </span>
      </div>

      {/* Curated emoji grid */}
      <div className="grid grid-cols-8 gap-0.5 p-2">
        {currentCategory.emojis.map((emoji) => {
          const isSelected = activeEmoji === emoji;
          return (
            <button
              key={`${currentCategory.id}-${emoji}`}
              type="button"
              onClick={() => {
                onSelect(emoji);
                if (closeOnSelect) onClose();
              }}
              aria-label={`Select ${emoji}`}
              className={`h-8 w-8 flex items-center justify-center rounded-lg text-lg leading-none transition-transform duration-100 hover:scale-125 active:scale-95 cursor-pointer ${
                isSelected
                  ? "bg-purple-600/30 ring-1 ring-purple-400/60"
                  : "hover:bg-white/10"
              }`}
            >
              {emoji}
            </button>
          );
        })}
      </div>
    </div>
  );
}

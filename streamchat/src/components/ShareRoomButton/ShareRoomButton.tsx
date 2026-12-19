import { useEffect, useRef, useState } from "react";
import { Check, Copy, Share2 } from "lucide-react";
import { FaWhatsapp } from "react-icons/fa6";
import { toast } from "sonner";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

interface ShareRoomButtonProps {
  roomId: string;
  roomName: string;
  mediaTitle: string;
  inviterName: string;
  isPrivate?: boolean;
}

async function copyToClipboard(text: string): Promise<boolean> {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to legacy textarea copy
    }
  }

  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.top = "-9999px";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function ShareRoomButton({
  roomId,
  roomName,
  mediaTitle,
  inviterName,
  isPrivate = false,
}: ShareRoomButtonProps) {
  const [copied, setCopied] = useState(false);
  const resetTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (resetTimerRef.current !== null) {
        window.clearTimeout(resetTimerRef.current);
      }
    };
  }, []);

  const getInviteUrl = () => `${window.location.origin}/browse/rooms/${roomId}`;

  const getShareMessage = () => {
    const inviteUrl = getInviteUrl();
    const privateNote = isPrivate ? " (Private room — ask host for password)" : "";
    return `Join ${roomName} watch party with ${inviterName} on StreamChat — watching ${mediaTitle}${privateNote}\n${inviteUrl}`;
  };

  const handleCopyLink = async () => {
    const ok = await copyToClipboard(getShareMessage());
    if (ok) {
      setCopied(true);
      if (resetTimerRef.current !== null) {
        window.clearTimeout(resetTimerRef.current);
      }
      resetTimerRef.current = window.setTimeout(() => {
        setCopied(false);
        resetTimerRef.current = null;
      }, 2000);
    } else {
      toast.error("Couldn't copy invite link. Please copy it from the address bar.");
    }
  };

  const handleWhatsAppShare = () => {
    const waUrl = `https://api.whatsapp.com/send?text=${encodeURIComponent(getShareMessage())}`;
    window.open(waUrl, "_blank", "noopener,noreferrer");
  };

  return (
    <DropdownMenu
      onOpenChange={(open) => {
        if (!open) {
          setCopied(false);
          if (resetTimerRef.current !== null) {
            window.clearTimeout(resetTimerRef.current);
            resetTimerRef.current = null;
          }
        }
      }}
    >
      <DropdownMenuTrigger
        className="flex items-center gap-1.5 text-[11px] sm:text-xs font-semibold text-emerald-400 hover:text-emerald-300 bg-emerald-500/10 hover:bg-emerald-500/15 border border-emerald-500/25 px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-full cursor-pointer transition-colors outline-none whitespace-nowrap"
        aria-label="Share room invite link"
      >
        <Share2 size={13} />
        <span>Share</span>
      </DropdownMenuTrigger>

      <DropdownMenuContent
        align="center"
        sideOffset={8}
        className="w-auto min-w-0 rounded-full bg-[#0d0d0d]/95 border border-neutral-800 p-1 shadow-2xl shadow-black/70 ring-0"
      >
        <div className="flex items-center gap-1">
          <DropdownMenuItem
            closeOnClick={false}
            onClick={handleCopyLink}
            title={copied ? "Copied!" : "Copy invite link"}
            aria-label="Copy invite link"
            className="flex h-8 w-8 items-center justify-center rounded-full p-0 text-neutral-200 hover:bg-white/10 focus:bg-white/10 focus:text-white cursor-pointer transition-colors"
          >
            {copied ? (
              <Check size={16} className="text-emerald-400" />
            ) : (
              <Copy size={16} className="text-neutral-300" />
            )}
          </DropdownMenuItem>

          <span className="h-4 w-px bg-neutral-800" aria-hidden="true" />

          <DropdownMenuItem
            onClick={handleWhatsAppShare}
            title="Share on WhatsApp"
            aria-label="Share invite link on WhatsApp"
            className="flex h-8 w-8 items-center justify-center rounded-full p-0 hover:bg-emerald-500/15 focus:bg-emerald-500/15 cursor-pointer transition-colors"
          >
            <FaWhatsapp className="size-[17px] text-[#25D366]" />
          </DropdownMenuItem>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

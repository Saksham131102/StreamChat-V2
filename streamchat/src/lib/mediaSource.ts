import type { IMedia, IEpisode } from "@/types/media";

export type ResolvedPlaybackSource =
  | {
      kind: "video";
      url: string;
      isFullStream: boolean;
      label: string;
    }
  | {
      kind: "youtube";
      youtubeId: string;
      isFullStream: boolean;
      label: string;
    };

/**
 * Resolves the highest-priority playable stream for a catalog Media or Episode item:
 *   1. Cloudflare R2 / HLS full stream (stream.hls_url)
 *   2. Curated YouTube stream (stream.youtube_id)
 *   3. Trailer preview fallback (trailer.url)
 */
export function resolveMediaPlaybackSource(
  media: IMedia | null | undefined,
  episode?: IEpisode | null
): ResolvedPlaybackSource | null {
  const episodeStream = episode?.media_assets?.stream;
  if (episodeStream?.hls_url?.trim()) {
    return {
      kind: "video",
      url: episodeStream.hls_url.trim(),
      isFullStream: true,
      label: "Full Stream (HLS)",
    };
  }
  if (episodeStream?.youtube_id?.trim()) {
    return {
      kind: "youtube",
      youtubeId: episodeStream.youtube_id.trim(),
      isFullStream: true,
      label: "YouTube Stream",
    };
  }

  const stream = media?.media_assets?.stream;
  if (stream?.hls_url?.trim()) {
    return {
      kind: "video",
      url: stream.hls_url.trim(),
      isFullStream: true,
      label: "Full Stream (HLS)",
    };
  }
  if (stream?.youtube_id?.trim()) {
    return {
      kind: "youtube",
      youtubeId: stream.youtube_id.trim(),
      isFullStream: true,
      label: "YouTube Stream",
    };
  }

  const trailerUrl = media?.media_assets?.trailer?.url?.trim();
  if (trailerUrl) {
    return {
      kind: "video",
      url: trailerUrl,
      isFullStream: false,
      label: "Trailer Preview",
    };
  }

  return null;
}

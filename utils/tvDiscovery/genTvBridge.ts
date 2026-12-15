import type { Api } from "@jellyfin/sdk";
import { requireOptionalNativeModule } from "expo-modules-core";
import { Platform } from "react-native";
import {
  GEN_TV_COVER_DOWNLOAD_CONCURRENCY,
  GEN_TV_COVER_DOWNLOAD_TIMEOUT_MS,
  GEN_TV_MAX_COVER_DOWNLOAD_BYTES,
} from "@/constants/TVDiscovery";
import { getJellyfinHeadersForUrl } from "@/utils/customHeaders";
import { getItemImageUrl } from "@/utils/jellyfin/image/getItemImageUrl";
import type { ImageKind } from "@/utils/jellyfin/image/resolveItemImage";
import { genTvLayouts, type selectGenTvMedia } from "./genTvPayload";

type NativeGenTv = {
  isAvailable(): boolean;
  beginUpdate(): number;
  publish(update: number, json: string): boolean;
  clear(): void;
  needsCover(update: number, key: string): boolean;
  cacheCover(update: number, key: string, uri: string): Promise<boolean>;
  artworkReady(update: number): void;
  consumeLaunch(ticket: string): string | null;
};

// Some Android boxes report phone UI mode even with the TV manifest installed.
// The native module checks for the GenTV provider that only that manifest adds.
const native =
  Platform.OS === "android"
    ? requireOptionalNativeModule<NativeGenTv>("GenTvHomeContent")
    : null;

export function hasGenTvHomeContent(): boolean {
  return native?.isAvailable?.() === true;
}

export function clearGenTvHomeContent(): void {
  if (hasGenTvHomeContent()) native?.clear();
}

export function consumeGenTvLaunch(ticket: string): string | null {
  return hasGenTvHomeContent() ? (native?.consumeLaunch(ticket) ?? null) : null;
}

async function cacheCover(
  api: Api,
  update: number,
  key: string,
  url: string,
  signal: AbortSignal,
) {
  if (!native || signal.aborted) return false;
  const controller = new AbortController();
  const abort = () => controller.abort();
  const deadline = setTimeout(abort, GEN_TV_COVER_DOWNLOAD_TIMEOUT_MS);
  signal.addEventListener("abort", abort, { once: true });
  let file: import("expo-file-system").File | undefined;
  try {
    const {
      File,
      Paths,
    }: typeof import("expo-file-system") = require("expo-file-system");
    const { randomUUID }: typeof import("expo-crypto") = require("expo-crypto");
    const { fetch }: typeof import("expo/fetch") = require("expo/fetch");
    const response = await fetch(url, {
      signal: controller.signal,
      redirect: "error",
      headers: {
        Authorization: api.authorizationHeader,
        ...getJellyfinHeadersForUrl(url, api.basePath),
      },
    });
    if (
      !response.ok ||
      !response.body ||
      Number(response.headers.get("content-length")) >
        GEN_TV_MAX_COVER_DOWNLOAD_BYTES
    ) {
      abort();
      return false;
    }
    const reader = response.body.getReader();
    let size = 0;
    const chunks: Uint8Array[] = [];
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > GEN_TV_MAX_COVER_DOWNLOAD_BYTES) {
          abort();
          return false;
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    if (
      signal.aborted ||
      controller.signal.aborted ||
      !native.needsCover(update, key)
    )
      return false;
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    file = new File(Paths.cache, `gentv-cover-${randomUUID()}`);
    file.create();
    file.write(bytes);
    return await native.cacheCover(update, key, file.uri);
  } catch {
    return false;
  } finally {
    signal.removeEventListener("abort", abort);
    clearTimeout(deadline);
    try {
      if (file?.exists) file.delete();
    } catch {
      // A cache-directory cleanup failure must not hide a cover already saved by native.
    }
  }
}

export async function publishGenTvHomeContent({
  api,
  userId,
  media,
  labels,
  useEpisodeImages,
  signal,
}: {
  api: Api;
  userId: string;
  media: ReturnType<typeof selectGenTvMedia>;
  labels: Parameters<typeof genTvLayouts>[1];
  useEpisodeImages: boolean;
  signal: AbortSignal;
}): Promise<void> {
  if (!native || !hasGenTvHomeContent() || signal.aborted) return;
  const update = native.beginUpdate();
  const jobs = new Map<string, string[]>();
  const coverKeys = new Map<string, string>();
  await Promise.all(
    media.map(async ({ item }, index) => {
      const shapes =
        index === 0 ? (["portrait", "wide"] as const) : (["wide"] as const);
      // A failed cover lookup must still leave the tile's text and click action.
      await Promise.allSettled(
        shapes.map(async (shape) => {
          const kinds: readonly ImageKind[] =
            shape === "portrait"
              ? ["seasonPoster", "primary", "wide", "parentThumb", "backdrop"]
              : ["wide", "seasonPoster", "primary", "parentThumb", "backdrop"];
          const urls = [
            ...new Set(
              kinds.flatMap((kind) => {
                const url = getItemImageUrl(api, item, kind, {
                  width: 480,
                  height: shape === "portrait" ? 600 : 300,
                  pixels: true,
                  preferEpisodeImage: useEpisodeImages,
                });
                return url ? [url] : [];
              }),
            ),
          ];
          if (!urls.length) return;
          const {
            CryptoDigestAlgorithm,
            digestStringAsync,
          }: typeof import("expo-crypto") = require("expo-crypto");
          const digest = await digestStringAsync(
            CryptoDigestAlgorithm.SHA256,
            [userId, ...urls].join("\n"),
          );
          const key = `${digest}-${shape}`;
          coverKeys.set(`${item.Id}:${shape}`, key);
          jobs.set(key, urls);
        }),
      );
    }),
  );
  if (signal.aborted) return;
  const layouts = genTvLayouts(media, labels, (item, shape) =>
    coverKeys.get(`${item.Id}:${shape}`),
  );
  if (!native.publish(update, JSON.stringify({ userId, ...layouts }))) return;

  // Prioritize the visible grid cards, then download anything only the row uses.
  const pending = new Set(
    [...layouts.grid, ...layouts.row].map(({ coverKey }) => coverKey),
  ).values();
  let artworkChanged = false;
  await Promise.all(
    Array.from({ length: GEN_TV_COVER_DOWNLOAD_CONCURRENCY }, async () => {
      for (const key of pending) {
        if (signal.aborted) break;
        if (!key) continue;
        for (const url of jobs.get(key) ?? []) {
          if (signal.aborted || !native.needsCover(update, key)) break;
          if (await cacheCover(api, update, key, url, signal)) {
            artworkChanged = true;
            break;
          }
        }
      }
    }),
  );
  // Native ignores obsolete revisions, even if a refresh cancelled this batch.
  if (artworkChanged) native.artworkReady(update);
}

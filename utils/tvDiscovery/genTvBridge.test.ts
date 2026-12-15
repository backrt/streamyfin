import type { Api } from "@jellyfin/sdk";
import type { BaseItemDto } from "@jellyfin/sdk/lib/generated-client/models";
import { waitFor } from "@testing-library/react-native";
import { GEN_TV_COVER_DOWNLOAD_TIMEOUT_MS } from "@/constants/TVDiscovery";
import { requireOnPlatform } from "@/test-utils/reactNative";
import { selectGenTvMedia } from "./genTvPayload";

const mockNative = {
  isAvailable: jest.fn(),
  beginUpdate: jest.fn(() => 1),
  publish: jest.fn(() => true),
  clear: jest.fn(),
  consumeLaunch: jest.fn(() => "saved-target"),
  needsCover: jest.fn(() => true),
  cacheCover: jest.fn(async () => true),
  artworkReady: jest.fn(),
};
const mockDigestStringAsync = jest.fn();
const mockFetch = jest.fn();
let mockFileId = 0;

jest.mock("expo-modules-core", () => ({
  ...jest.requireActual("expo-modules-core"),
  requireOptionalNativeModule: (name: string) =>
    name === "GenTvHomeContent" ? mockNative : null,
}));
jest.mock("expo-crypto", () => ({
  CryptoDigestAlgorithm: { SHA256: "SHA-256" },
  digestStringAsync: mockDigestStringAsync,
  randomUUID: () => String(++mockFileId),
}));
jest.mock("expo/fetch", () => ({ fetch: mockFetch }));
jest.mock("expo-file-system", () => ({
  Paths: { cache: "file:///cache" },
  File: class {
    readonly uri: string;
    exists = false;
    constructor(cache: string, name: string) {
      this.uri = `${cache}/${name}`;
    }
    create() {
      this.exists = true;
    }
    write() {}
    delete() {
      this.exists = false;
    }
  },
}));

const load = () =>
  requireOnPlatform<typeof import("./genTvBridge")>(
    { OS: "android", isTV: false },
    () => require("./genTvBridge"),
  );

const film = { id: "movie-1", title: "Sahara", type: "Movie" };
const publishAfterLogin = (
  bridge: ReturnType<typeof load>,
  latest: BaseItemDto[] = [{ Id: film.id, Name: film.title, Type: "Movie" }],
) =>
  bridge.publishGenTvHomeContent({
    api: {
      basePath: "https://jellyfin.example",
      accessToken: "session",
    } as Api,
    userId: "signed-in-user",
    media: selectGenTvMedia({
      resume: [],
      next: [],
      latest,
    }),
    labels: {
      resume: "Resume",
      next: "Next",
      latest: "Latest",
      mixed: "Mixed",
    },
    useEpisodeImages: false,
    signal: new AbortController().signal,
  });

test("publishes the signed-in media grid on Android when runtime isTV is false", async () => {
  mockNative.isAvailable.mockReturnValue(true);
  const bridge = load();

  expect(bridge.hasGenTvHomeContent()).toBe(true);
  await publishAfterLogin(bridge);

  expect(mockNative.publish).toHaveBeenCalledTimes(1);
  expect(mockNative.publish).toHaveBeenCalledWith(
    1,
    JSON.stringify({
      userId: "signed-in-user",
      grid: [film],
      row: [film],
    }),
  );
  expect(bridge.consumeGenTvLaunch("ticket")).toBe("saved-target");
  bridge.clearGenTvHomeContent();
  expect(mockNative.clear).toHaveBeenCalledTimes(1);
});

test("waits for the installed GenTV provider before publishing or clearing", async () => {
  mockNative.isAvailable.mockReturnValue(false);
  const bridge = load();

  await publishAfterLogin(bridge);
  bridge.clearGenTvHomeContent();
  expect(mockNative.publish).not.toHaveBeenCalled();
  expect(mockNative.clear).not.toHaveBeenCalled();

  mockNative.isAvailable.mockReturnValue(true);
  await publishAfterLogin(bridge);
  expect(mockNative.publish).toHaveBeenCalledTimes(1);
});

test("publishes a usable media card when cover preparation fails", async () => {
  mockNative.isAvailable.mockReturnValue(true);
  mockDigestStringAsync.mockRejectedValue(new Error("artwork not ready"));

  await publishAfterLogin(load(), [
    {
      Id: film.id,
      Name: film.title,
      Type: "Movie",
      ImageTags: { Primary: "poster-tag" },
    },
  ]);

  expect(mockDigestStringAsync).toHaveBeenCalled();
  expect(mockNative.publish).toHaveBeenCalledWith(
    1,
    JSON.stringify({ userId: "signed-in-user", grid: [film], row: [film] }),
  );
});

const response = () => ({
  ok: true,
  headers: { get: () => null },
  body: {
    getReader: () => ({
      read: jest
        .fn()
        .mockResolvedValueOnce({ done: false, value: Uint8Array.of(1) })
        .mockResolvedValueOnce({ done: true }),
      releaseLock: jest.fn(),
    }),
  },
});

test("uses the parent Thumb for a portrait and Primary art for two wide cards, notifying once after concurrent downloads", async () => {
  mockNative.isAvailable.mockReturnValue(true);
  mockDigestStringAsync.mockImplementation(async (_algorithm, source) =>
    String(source),
  );
  const pending = new Map<string, () => void>();
  mockFetch.mockImplementation(
    (url: string) =>
      new Promise((resolve) => {
        pending.set(url, () => resolve(response()));
      }),
  );

  const publishing = publishAfterLogin(load(), [
    {
      Id: "triangle",
      Name: "Triangular Diplomacy",
      Type: "Movie",
      ParentThumbItemId: "owner",
      ParentThumbImageTag: "tag",
    },
    {
      Id: "sahara",
      Name: "Sahara",
      Type: "Movie",
      ImageTags: { Primary: "sahara-primary" },
    },
    {
      Id: "lear",
      Name: "King Lear",
      Type: "Episode",
      SeriesId: "lear-series",
      SeriesPrimaryImageTag: "lear-primary",
    },
  ]);

  await waitFor(() => expect(pending.size).toBe(2));
  expect([...pending.keys()].map((url) => new URL(url).pathname)).toEqual([
    "/Items/owner/Images/Thumb",
    "/Items/sahara/Images/Primary",
  ]);
  for (const finish of pending.values()) finish();
  await waitFor(() => expect(pending.size).toBe(4));
  expect([...pending.keys()].map((url) => new URL(url).pathname)).toContain(
    "/Items/lear-series/Images/Primary",
  );
  expect(mockNative.artworkReady).not.toHaveBeenCalled();
  for (const finish of pending.values()) finish();
  await publishing;
  expect(mockNative.cacheCover).toHaveBeenCalledTimes(4);
  expect(mockNative.artworkReady).toHaveBeenCalledTimes(1);
  expect(mockNative.artworkReady).toHaveBeenCalledWith(1);
});

test.each(["404", "timeout"])(
  "tries Primary when a tagged landscape URL fails with %s",
  async (failure) => {
    jest.useFakeTimers();
    try {
      mockNative.isAvailable.mockReturnValue(true);
      mockDigestStringAsync.mockImplementation(async (_algorithm, source) =>
        String(source),
      );
      mockFetch.mockImplementation(
        async (url: string, { signal }: { signal: AbortSignal }) => {
          if (!url.includes("/Images/Thumb")) return response();
          if (failure === "404") return { ok: false, status: 404 };
          return new Promise((_, reject) => {
            signal.addEventListener("abort", () => reject(new Error("abort")));
          });
        },
      );

      const publishing = publishAfterLogin(load(), [
        { Id: "lead", Name: "Lead", Type: "Movie" },
        {
          Id: "sahara",
          Name: "Sahara",
          Type: "Movie",
          ImageTags: { Thumb: "stale", Primary: "primary" },
        },
      ]);
      await waitFor(() => expect(mockFetch).toHaveBeenCalled());
      await jest.advanceTimersByTimeAsync(GEN_TV_COVER_DOWNLOAD_TIMEOUT_MS);
      await publishing;

      expect(
        mockFetch.mock.calls.map(([url]) => new URL(url).pathname),
      ).toEqual(["/Items/sahara/Images/Thumb", "/Items/sahara/Images/Primary"]);
      expect(mockNative.artworkReady).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  },
);

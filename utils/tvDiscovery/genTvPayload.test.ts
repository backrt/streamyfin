import type { BaseItemDto } from "@jellyfin/sdk/lib/generated-client/models";
import {
  cleanGenTvText,
  genTvLayouts,
  readGenTvLaunch,
  selectGenTvMedia,
} from "./genTvPayload";
import { getTopShelfItemPath } from "./itemPath";

const labels = {
  resume: "Continue watching",
  next: "Next up",
  latest: "Recently added",
  mixed: "Streamyfin",
};
const movie = (id: string): BaseItemDto => ({
  Id: id,
  Name: id,
  Type: "Movie",
});

test("deduplicates in resume, next-up, latest order and puts progress only on resumable cards", () => {
  const resume = {
    ...movie("resume"),
    RunTimeTicks: 100,
    UserData: { PlaybackPositionTicks: 34 },
  };
  const next: BaseItemDto = {
    Id: "episode",
    Name: "Next",
    Type: "Episode",
    SeriesName: "Show",
    ParentIndexNumber: 2,
    IndexNumber: 3,
  };
  const media = selectGenTvMedia({
    resume: [resume],
    next: [movie("resume"), next],
    latest: [movie("episode"), movie("latest")],
  });
  expect(media.map(({ tile }) => tile.id)).toEqual([
    "resume",
    "episode",
    "latest",
  ]);
  expect(media.map(({ tile }) => tile.progress)).toEqual([
    0.34,
    undefined,
    undefined,
  ]);
  expect(media[1].tile.subtitle).toBe("Show · S2 E3");
});

test("maps nine grid positions and six row positions with the correct cover shapes", () => {
  const media = selectGenTvMedia({
    resume: [movie("lead")],
    next: [movie("next-1"), movie("next-2"), movie("next-3")],
    latest: Array.from({ length: 9 }, (_, index) => movie(`latest-${index}`)),
  });
  const { grid, row } = genTvLayouts(
    media,
    { ...labels, latest: "L".repeat(30) },
    (item, shape) => `${item.Id}-${shape}`,
  );
  expect(grid).toHaveLength(9);
  expect(row).toHaveLength(6);
  expect(grid.map((tile) => tile.showCaption)).toEqual([
    undefined,
    true,
    true,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
  ]);
  expect(grid.slice(3).map((tile) => tile.group)).toEqual([
    "Streamyfin",
    "Streamyfin",
    "Streamyfin",
    "L".repeat(24),
    "L".repeat(24),
    "L".repeat(24),
  ]);
  expect(grid[0].coverKey).toBe("lead-portrait");
  expect(row[0].coverKey).toBe("lead-wide");
  expect(
    row.every((tile) => !("group" in tile) && !("showCaption" in tile)),
  ).toBe(true);
});

test("omits invalid media and leaves empty layouts for the native onboarding card", () => {
  const media = selectGenTvMedia({
    resume: [{ ...movie("bad/id") }, { ...movie("empty"), Name: "\u202e\n" }],
    next: [{ Id: "folder", Name: "Folder", Type: "Folder" }],
    latest: [],
  });
  expect(genTvLayouts(media, labels, () => undefined)).toEqual({
    grid: [],
    row: [],
  });
  expect(cleanGenTvText("abc😀", 4)).toBe("abc");
});

test("validates the account and routes movie, series and season detail links", () => {
  const resolve = (target: Record<string, unknown>) => {
    const launch = readGenTvLaunch(
      JSON.stringify({ userId: "user", id: "item", ...target }),
      "user",
    );
    return (
      launch &&
      getTopShelfItemPath({
        ...launch,
        seasonIndex: launch.seasonIndex?.toString(),
      })
    );
  };
  expect(resolve({ type: "Movie" })).toBe(
    "/(auth)/(tabs)/(home)/items/page?id=item",
  );
  expect(resolve({ type: "Series" })).toBe("/(auth)/(tabs)/(home)/series/item");
  expect(resolve({ type: "Season", seriesId: "show", seasonIndex: 0 })).toBe(
    "/(auth)/(tabs)/(home)/series/show?seasonIndex=0",
  );
  expect(resolve({ type: "Movie", userId: "other" })).toBeUndefined();
  expect(resolve({ type: "Movie", id: null })).toBeUndefined();
  expect(
    resolve({ type: "Season", seriesId: "show?offline=true" }),
  ).toBeUndefined();
  expect(readGenTvLaunch("{", "user")).toBeUndefined();
  expect(
    readGenTvLaunch('{"userId":"user","type":"Movie","id":"item"}', undefined),
  ).toBeUndefined();
});

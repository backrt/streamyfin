import type { BaseItemDto } from "@jellyfin/sdk/lib/generated-client/models";
import { GEN_TV_GRID_LIMIT, GEN_TV_ROW_LIMIT } from "@/constants/TVDiscovery";

const CARD_COLUMNS = 3;
const LIST_LENGTH = 3;
const ITEM_ID = /^[a-zA-Z0-9_-]{1,80}$/;
const MEDIA_TYPES = new Set(["Movie", "Episode", "Series", "Season", "Video"]);
const UNSAFE_TEXT = /[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu;

type Source = "resume" | "next" | "latest";
type Labels = Record<Source | "mixed", string>;
type Cover = "portrait" | "wide";

export type GenTvItem = {
  id: string;
  title: string;
  type: string;
  subtitle?: string;
  progress?: number;
  seriesId?: string;
  seasonIndex?: number;
  group?: string;
  showCaption?: true;
  coverKey?: string;
};

export type GenTvLaunch = {
  userId: string;
  id: string;
  type: string;
  seriesId?: string;
  seasonIndex?: number;
};

export function cleanGenTvText(value: string, limit: number): string {
  return value
    .replace(UNSAFE_TEXT, " ")
    .trim()
    .slice(0, limit)
    .replace(/[\uD800-\uDBFF]$/u, "")
    .trimEnd();
}

export function selectGenTvMedia(sources: Record<Source, BaseItemDto[]>) {
  const selected: { item: BaseItemDto; tile: GenTvItem; source: Source }[] = [];
  const seen = new Set<string>();

  for (const source of ["resume", "next", "latest"] as const) {
    for (const item of sources[source]) {
      const { Id: id, Type: type } = item;
      if (
        !id ||
        !ITEM_ID.test(id) ||
        !type ||
        !MEDIA_TYPES.has(type) ||
        seen.has(id)
      )
        continue;
      const title = cleanGenTvText(item.Name ?? "", 80);
      if (!title) continue;
      const tile: GenTvItem = { id, title, type };
      if (type === "Episode" && item.SeriesName) {
        const details = [item.SeriesName];
        if (item.ParentIndexNumber != null && item.IndexNumber != null) {
          details.push(`S${item.ParentIndexNumber} E${item.IndexNumber}`);
        }
        tile.subtitle = cleanGenTvText(details.join(" · "), 160);
      }
      if (type === "Season" && item.SeriesId && ITEM_ID.test(item.SeriesId)) {
        tile.seriesId = item.SeriesId;
        if (
          item.IndexNumber != null &&
          Number.isInteger(item.IndexNumber) &&
          item.IndexNumber >= 0
        ) {
          tile.seasonIndex = item.IndexNumber;
        }
      }
      if (source === "resume") {
        const position = item.UserData?.PlaybackPositionTicks;
        const duration = item.RunTimeTicks;
        const fraction =
          position != null && duration && duration > 0
            ? position / duration
            : (item.UserData?.PlayedPercentage ?? Number.NaN) / 100;
        if (Number.isFinite(fraction))
          tile.progress = Math.max(0, Math.min(1, fraction));
      }
      seen.add(id);
      selected.push({ item, tile, source });
      if (selected.length === GEN_TV_GRID_LIMIT) return selected;
    }
  }
  return selected;
}

export function genTvLayouts(
  media: ReturnType<typeof selectGenTvMedia>,
  labels: Labels,
  cover: (item: BaseItemDto, shape: Cover) => string | undefined,
) {
  const grid = media.map(({ item, tile }, index): GenTvItem => {
    const coverKey = cover(item, index === 0 ? "portrait" : "wide");
    if (index < CARD_COLUMNS) {
      return { ...tile, coverKey, showCaption: index > 0 ? true : undefined };
    }
    // GenTV only has two list columns. Keep each three-item block together
    // even when two source categories meet inside the same block.
    const start =
      CARD_COLUMNS +
      Math.floor((index - CARD_COLUMNS) / LIST_LENGTH) * LIST_LENGTH;
    const column = media.slice(start, start + LIST_LENGTH);
    const group = cleanGenTvText(
      labels[
        column.every((entry) => entry.source === column[0].source)
          ? column[0].source
          : "mixed"
      ],
      24,
    );
    return { ...tile, coverKey, group };
  });
  const row = media.slice(0, GEN_TV_ROW_LIMIT).map(({ item, tile }) => ({
    ...tile,
    coverKey: cover(item, "wide"),
  }));
  return { grid, row };
}

export function readGenTvLaunch(
  json: string | null | undefined,
  userId: string | undefined,
): GenTvLaunch | undefined {
  if (!json || !userId) return undefined;
  try {
    const launch = JSON.parse(json) as GenTvLaunch | null;
    if (
      launch?.userId === userId &&
      typeof launch.id === "string" &&
      ITEM_ID.test(launch.id) &&
      MEDIA_TYPES.has(launch.type) &&
      (launch.seriesId === undefined ||
        (typeof launch.seriesId === "string" &&
          ITEM_ID.test(launch.seriesId))) &&
      (launch.seasonIndex === undefined ||
        (Number.isInteger(launch.seasonIndex) && launch.seasonIndex >= 0))
    ) {
      return launch;
    }
  } catch {
    return undefined;
  }
}

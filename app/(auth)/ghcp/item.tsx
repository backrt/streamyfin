import {
  type Href,
  useLocalSearchParams,
  useRootNavigationState,
} from "expo-router";
import { useAtomValue } from "jotai";
import { useEffect, useRef } from "react";
import { View } from "react-native";
import useRouter from "@/hooks/useAppRouter";
import { apiAtom, userAtom } from "@/utils/atoms/api";
import { consumeGenTvLaunch } from "@/utils/tvDiscovery/genTvBridge";
import { readGenTvLaunch } from "@/utils/tvDiscovery/genTvPayload";
import { getTopShelfItemPath } from "@/utils/tvDiscovery/itemPath";

export default function GenTvItemRedirect() {
  const router = useRouter();
  const navigation = useRootNavigationState();
  const { ticket } = useLocalSearchParams<{ ticket?: string }>();
  const api = useAtomValue(apiAtom);
  const user = useAtomValue(userAtom);
  const handled = useRef<{ ticket?: string } | null>(null);

  useEffect(() => {
    if (
      !navigation?.key ||
      (handled.current && handled.current.ticket === ticket)
    )
      return;
    handled.current = { ticket };
    if (!api?.accessToken || !user?.Id) {
      router.replace("/login");
      return;
    }
    const target =
      typeof ticket === "string"
        ? readGenTvLaunch(consumeGenTvLaunch(ticket), user.Id)
        : undefined;
    if (!target) {
      router.replace("/(auth)/(tabs)/(home)");
      return;
    }
    const { seasonIndex, ...item } = target;
    router.replace(
      getTopShelfItemPath({
        ...item,
        seasonIndex:
          seasonIndex === undefined ? undefined : String(seasonIndex),
      }) as Href,
      { withAnchor: true },
    );
  }, [api, user?.Id, ticket, navigation?.key, router]);

  return <View style={{ flex: 1, backgroundColor: "#000" }} />;
}

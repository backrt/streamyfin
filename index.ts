import "expo-router/entry";
import { loadTrackPlayerModule } from "@/services/trackPlayerModule";

loadTrackPlayerModule()?.default.registerPlaybackService(
  () => require("./services/PlaybackService").PlaybackService,
);

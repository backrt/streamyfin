import { Platform, TurboModuleRegistry } from "react-native";

export function isTrackPlayerAvailable(): boolean {
  // Android's UI mode can differ from the build flag used for autolinking.
  // The package calls getEnforcing as soon as it is loaded.
  return !Platform.isTV && TurboModuleRegistry?.get("TrackPlayer") != null;
}

export function loadTrackPlayerModule() {
  return isTrackPlayerAvailable() ? require("react-native-track-player") : null;
}

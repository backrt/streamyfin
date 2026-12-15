import { requireOnPlatform } from "@/test-utils/reactNative";

// TV builds leave this native module out (react-native.config.js), and loading
// it there fails as the app starts. Android can report a non-TV UI mode even
// when the build leaves the native module out.
jest.mock(
  "react-native-track-player",
  () => {
    throw new Error("react-native-track-player is left out of TV builds");
  },
  { virtual: true },
);

test.each([
  { isTV: true, registered: true },
  { isTV: false, registered: false },
])(
  "Play leaves the package unloaded with isTV=$isTV and TrackPlayer registered=$registered",
  async ({ isTV, registered }) => {
    const { playNative } = requireOnPlatform<typeof import("./nativePlay")>(
      { OS: "android", isTV },
      () => {
        const { NativeModules } = require("react-native");
        const previous = NativeModules.TrackPlayer;
        NativeModules.TrackPlayer = registered ? {} : undefined;
        try {
          return require("./nativePlay");
        } finally {
          NativeModules.TrackPlayer = previous;
        }
      },
    );

    await expect(playNative()).resolves.toBe("cancelled");
  },
);

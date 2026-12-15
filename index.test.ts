import { requireOnPlatform } from "@/test-utils/reactNative";

const mockRegisterPlaybackService = jest.fn();
const mockLoadTrackPlayer = jest.fn(() => ({
  default: { registerPlaybackService: mockRegisterPlaybackService },
}));

jest.mock("expo-router/entry", () => ({}));
jest.mock("react-native-track-player", () => mockLoadTrackPlayer(), {
  virtual: true,
});

test.each([
  { isTV: false, registered: false, loadsPlayer: false },
  { isTV: true, registered: true, loadsPlayer: false },
  { isTV: false, registered: true, loadsPlayer: true },
])(
  "starts Android with isTV=$isTV and TrackPlayer registered=$registered",
  ({ isTV, registered, loadsPlayer }) => {
    requireOnPlatform({ OS: "android", isTV }, () => {
      const { NativeModules } = require("react-native");
      const previous = NativeModules.TrackPlayer;
      NativeModules.TrackPlayer = registered ? {} : undefined;
      try {
        require("./index");
      } finally {
        NativeModules.TrackPlayer = previous;
      }
    });

    const expectedCalls = loadsPlayer ? 1 : 0;
    expect(mockLoadTrackPlayer).toHaveBeenCalledTimes(expectedCalls);
    expect(mockRegisterPlaybackService).toHaveBeenCalledTimes(expectedCalls);
  },
);

import { requireOnPlatform } from "@/test-utils/reactNative";

const mockProbeNativeOrientation = jest.fn();
const mockLock = jest.fn(async () => {});
const mockLoadScreenOrientation = jest.fn(() => ({
  ...jest.requireActual("./expo-screen-orientation.tv"),
  lockAsync: mockLock,
}));

jest.mock("expo", () => ({
  requireOptionalNativeModule: (name: string) =>
    mockProbeNativeOrientation(name),
}));
jest.mock("expo-screen-orientation", () => mockLoadScreenOrientation());

const load = () =>
  requireOnPlatform<typeof import("./expo-screen-orientation")>(
    { OS: "android", isTV: false },
    () => require("./expo-screen-orientation"),
  );

test.each([null, {}])(
  "uses a callable orientation fallback when the native module is missing or incomplete (%p)",
  async (native) => {
    mockProbeNativeOrientation.mockReturnValue(native);
    const orientation = load();

    expect(orientation.isScreenOrientationAvailable).toBe(false);
    expect(mockLoadScreenOrientation).not.toHaveBeenCalled();
    expect(() =>
      orientation.addOrientationChangeListener(jest.fn()).remove(),
    ).not.toThrow();
    await expect(
      orientation.lockAsync(orientation.OrientationLock.LANDSCAPE),
    ).resolves.toBeUndefined();
  },
);

test("uses the SDK orientation lock on a phone with the native API installed", async () => {
  mockProbeNativeOrientation.mockReturnValue({
    addListener: jest.fn(),
    getOrientationAsync: jest.fn(),
    lockAsync: jest.fn(),
  });
  const orientation = load();

  expect(orientation.isScreenOrientationAvailable).toBe(true);
  await orientation.lockAsync(orientation.OrientationLock.LANDSCAPE);
  expect(mockLock).toHaveBeenCalledWith(orientation.OrientationLock.LANDSCAPE);
});

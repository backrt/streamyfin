import {
  addNativePlayerListener,
  cancelNativePlayerSyncPlayCommands,
  isNativePlayerModuleAvailable,
  isNativePlayerSyncPlayAvailable,
} from "./NativePlayerPresentation";

let mockModule: Record<string, unknown> | null;
jest.mock("./NativePlayerModule", () => ({
  get NativePlayerNativeModule() {
    return mockModule;
  },
}));

test.each([null, { presentPlayer: jest.fn() }])(
  "leaves the coordinator disabled without a complete native bridge (%p)",
  (native) => {
    mockModule = native;
    expect(isNativePlayerModuleAvailable()).toBe(false);
    expect(addNativePlayerListener("onDismiss", jest.fn())).toBeNull();
  },
);

test("keeps video playback available when the native SyncPlay API is incomplete", async () => {
  mockModule = {
    presentPlayer: jest.fn(),
    load: jest.fn(),
    dismiss: jest.fn(),
    isPresented: jest.fn(),
    addListener: jest.fn(),
    applySyncPlayCommand: jest.fn(),
  };
  expect(isNativePlayerModuleAvailable()).toBe(true);
  expect(isNativePlayerSyncPlayAvailable()).toBe(false);
  await expect(cancelNativePlayerSyncPlayCommands()).resolves.toBeUndefined();
});

import { requireOptionalNativeModule } from "expo";
import { Platform } from "react-native";
import * as fallback from "./expo-screen-orientation.tv";

type NativeOrientation = {
  addListener?: unknown;
  getOrientationAsync?: unknown;
  lockAsync?: unknown;
};

const native =
  Platform.isTV || Platform.OS === "web"
    ? null
    : requireOptionalNativeModule<NativeOrientation>("ExpoScreenOrientation");

export const isScreenOrientationAvailable =
  !Platform.isTV &&
  (Platform.OS === "web" ||
    (typeof native?.addListener === "function" &&
      typeof native.getOrientationAsync === "function" &&
      typeof native.lockAsync === "function"));

// The SDK's entry throws as it loads if the native module was left out.
const ScreenOrientation: typeof import("expo-screen-orientation") | null =
  isScreenOrientationAvailable ? require("expo-screen-orientation") : null;

export const OrientationLock: typeof fallback.OrientationLock =
  ScreenOrientation?.OrientationLock ?? fallback.OrientationLock;
export const Orientation: typeof fallback.Orientation =
  ScreenOrientation?.Orientation ?? fallback.Orientation;
export type OrientationLockType = typeof OrientationLock;
export type OrientationType = typeof Orientation;
export const lockAsync = ScreenOrientation?.lockAsync ?? fallback.lockAsync;
export const unlockAsync =
  ScreenOrientation?.unlockAsync ?? fallback.unlockAsync;
export const getOrientationAsync =
  ScreenOrientation?.getOrientationAsync ?? fallback.getOrientationAsync;
export const getOrientationLockAsync =
  ScreenOrientation?.getOrientationLockAsync ??
  fallback.getOrientationLockAsync;
export const supportsOrientationLockAsync =
  ScreenOrientation?.supportsOrientationLockAsync ??
  fallback.supportsOrientationLockAsync;
export const lockPlatformAsync =
  ScreenOrientation?.lockPlatformAsync ?? fallback.lockPlatformAsync;
export const getPlatformLockAsync =
  ScreenOrientation?.getPlatformOrientationLockAsync ??
  fallback.getPlatformLockAsync;
export const addOrientationChangeListener =
  ScreenOrientation?.addOrientationChangeListener ??
  fallback.addOrientationChangeListener;
export const removeOrientationChangeListener =
  ScreenOrientation?.removeOrientationChangeListener ??
  fallback.removeOrientationChangeListener;
export const removeOrientationChangeListeners =
  ScreenOrientation?.removeOrientationChangeListeners ??
  fallback.removeOrientationChangeListeners;

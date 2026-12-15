import type { OrientationChangeEvent } from "expo-screen-orientation";
import { useCallback, useEffect, useState } from "react";
import { Dimensions, Platform } from "react-native";
import {
  addOrientationChangeListener,
  getOrientationAsync,
  isScreenOrientationAvailable,
  lockAsync,
  Orientation,
  OrientationLock,
  unlockAsync,
} from "@/packages/expo-screen-orientation";

/**
 * The orientation the window is laid out in. The native module has nothing to
 * report until it has seen an orientation, and a simulator that is never
 * rotated never shows it one, but the window always has a shape.
 */
const windowOrientationLock =
  (): (typeof OrientationLock)[keyof typeof OrientationLock] => {
    // biome-ignore lint/plugin/no-dimensions-window-in-ui: read once, for the first orientation; the module's events keep it current
    const { width, height } = Dimensions.get("window");
    return width > height
      ? OrientationLock.LANDSCAPE
      : OrientationLock.PORTRAIT_UP;
  };

const orientationToOrientationLock = (
  orientation: (typeof Orientation)[keyof typeof Orientation],
): (typeof OrientationLock)[keyof typeof OrientationLock] => {
  switch (orientation) {
    case Orientation.LANDSCAPE_LEFT:
      return OrientationLock.LANDSCAPE_LEFT;
    case Orientation.LANDSCAPE_RIGHT:
      return OrientationLock.LANDSCAPE_RIGHT;
    case Orientation.PORTRAIT_UP:
      return OrientationLock.PORTRAIT_UP;
    case Orientation.UNKNOWN:
      return windowOrientationLock();
    default:
      return OrientationLock.PORTRAIT_UP;
  }
};

export const useOrientation = () => {
  // The module answers a render after mount: start from the window, so a page
  // sized by the orientation does not open in the wrong layout meanwhile.
  const [orientation, setOrientation] = useState(() =>
    Platform.isTV ? OrientationLock.LANDSCAPE : windowOrientationLock(),
  );

  useEffect(() => {
    if (Platform.isTV || !isScreenOrientationAvailable) return;

    const orientationSubscription = addOrientationChangeListener(
      (event: OrientationChangeEvent) => {
        setOrientation(
          orientationToOrientationLock(event.orientationInfo.orientation),
        );
      },
    );

    void getOrientationAsync().then(
      (orientation) => {
        setOrientation(orientationToOrientationLock(orientation));
      },
      () => {},
    );

    return () => {
      orientationSubscription.remove();
    };
  }, []);

  const lockOrientation = useCallback(
    async (lock: (typeof OrientationLock)[keyof typeof OrientationLock]) => {
      if (Platform.isTV || !isScreenOrientationAvailable) return;

      if (lock === OrientationLock.DEFAULT) {
        await unlockAsync();
      } else {
        await lockAsync(lock);
      }
    },
    [],
  );

  const unlockOrientation = useCallback(async () => {
    if (Platform.isTV || !isScreenOrientationAvailable) return;
    await unlockAsync();
  }, []);

  return {
    orientation,
    setOrientation,
    lockOrientation,
    unlockOrientation,
  };
};

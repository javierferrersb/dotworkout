import type { Device } from "./device.js";

/** What the shared-workout screen shows on one kind of device. */
export interface HandoffLayout {
  /**
   * A computer can't put the workout on the Watch, so Scan to phone comes
   * first there and Save drops to a secondary button.
   */
  scan: boolean;
  /** On a phone it is a quiet link, so Save stays the one obvious action. */
  mine: "ghost" | "link";
  /** The line above the guide, when this device is not the one that saves it. */
  note: "handoff.toPhone" | "handoff.toIphone" | undefined;
  /** The guide's sections, as SaveGuide takes them. */
  guide: readonly ("safari" | "watch")[];
}

export function handoffLayout(
  device: Pick<Device, "isDesktop" | "isIos" | "isIosSafari">,
): HandoffLayout {
  return {
    scan: device.isDesktop,
    mine: device.isDesktop ? "ghost" : "link",
    // Only an iPhone puts a workout on the Watch. A computer has the QR code;
    // an Android phone has no Share menu here, so its way on is the same link,
    // opened on the iPhone.
    note: device.isDesktop ? "handoff.toPhone" : device.isIos ? undefined : "handoff.toIphone",
    guide: device.isIosSafari ? ["safari", "watch"] : ["watch"],
  };
}

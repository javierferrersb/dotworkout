import { detectDevice } from "./device.js";

export type { Device } from "./device.js";

const device = detectDevice(typeof navigator === "undefined" ? undefined : navigator);

export const { isApple, isIphone, isIos, isIosSafari, isDesktop } = device;

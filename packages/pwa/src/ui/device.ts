/** What the browser tells us about the device, as `navigator` gives it. */
export interface DeviceSignals {
  platform: string;
  userAgent: string;
  maxTouchPoints: number;
}

export interface Device {
  isApple: boolean;
  /** The iPhone itself: the phone an Apple Watch pairs with, so the workout is already where it needs to go. */
  isIphone: boolean;
  isIos: boolean;
  /**
   * Safari itself on an iPhone or iPad. Chrome, Firefox, Edge and the in-app
   * browsers run on the same engine and report iOS too, but they keep downloads
   * elsewhere, so Safari's steps would send their users looking for the wrong
   * thing.
   */
  isIosSafari: boolean;
  /**
   * A computer rather than a phone or tablet: the one place where a QR code
   * moves a shared workout over to the iPhone that puts it on the Watch.
   */
  isDesktop: boolean;
}

const IOS_OTHER_BROWSERS =
  /CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|GSA\/|DuckDuckGo|YaBrowser|FBAN|FBAV|Instagram|Line\/|Snapchat/i;

/** Pure, so the tests can hand it any device; `signals` is undefined outside a browser. */
export function detectDevice(signals: DeviceSignals | undefined): Device {
  const signature = signals === undefined ? "" : signals.platform || signals.userAgent;
  const isIos =
    /iphone|ipad|ipod/i.test(signature) ||
    (/mac/i.test(signature) && signals !== undefined && signals.maxTouchPoints > 1);
  return {
    isApple: /mac|iphone|ipad|ipod/i.test(signature),
    isIphone: /iphone|ipod/i.test(signature),
    isIos,
    isIosSafari: isIos && signals !== undefined && !IOS_OTHER_BROWSERS.test(signals.userAgent),
    isDesktop: !isIos && signals !== undefined && !/android|mobile/i.test(signals.userAgent),
  };
}

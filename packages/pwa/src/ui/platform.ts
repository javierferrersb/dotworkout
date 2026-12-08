const signature = typeof navigator === "undefined" ? "" : navigator.platform || navigator.userAgent;

export const isApple = /mac|iphone|ipad|ipod/i.test(signature);

/** The iPhone itself: the phone an Apple Watch pairs with, so the workout is already where it needs to go. */
export const isIphone = /iphone|ipod/i.test(signature);

export const isIos =
  /iphone|ipad|ipod/i.test(signature) ||
  (/mac/i.test(signature) && typeof navigator !== "undefined" && navigator.maxTouchPoints > 1);

/**
 * Safari itself on an iPhone or iPad. Chrome, Firefox, Edge and the in-app
 * browsers run on the same engine and report iOS too, but they keep downloads
 * elsewhere, so Safari's steps would send their users looking for the wrong
 * thing.
 */
export const isIosSafari =
  isIos &&
  typeof navigator !== "undefined" &&
  !/CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|GSA\/|DuckDuckGo|YaBrowser|FBAN|FBAV|Instagram|Line\/|Snapchat/i.test(
    navigator.userAgent,
  );

/**
 * A computer rather than a phone or tablet: the one place where a QR code
 * moves a shared workout over to the iPhone that puts it on the Watch.
 */
export const isDesktop =
  !isIos &&
  typeof navigator !== "undefined" &&
  !/android|mobile/i.test(navigator.userAgent);

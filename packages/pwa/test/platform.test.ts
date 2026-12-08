import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { describe, it } from "node:test";
import { detectDevice, type DeviceSignals } from "../src/ui/device.js";
import { handoffLayout } from "../src/ui/handoffLayout.js";

const DEVICES = {
  mac: {
    platform: "MacIntel",
    userAgent:
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
    maxTouchPoints: 0,
  },
  windows: {
    platform: "Win32",
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    maxTouchPoints: 0,
  },
  linux: {
    platform: "Linux x86_64",
    userAgent: "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0",
    maxTouchPoints: 0,
  },
  iphoneSafari: {
    platform: "iPhone",
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
    maxTouchPoints: 5,
  },
  iphoneChrome: {
    platform: "iPhone",
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1",
    maxTouchPoints: 5,
  },
  // iPadOS asks for the desktop site by default, so it reports a Mac with touch.
  ipad: {
    platform: "MacIntel",
    userAgent:
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
    maxTouchPoints: 5,
  },
  androidPhone: {
    platform: "Linux armv81",
    userAgent:
      "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
    maxTouchPoints: 5,
  },
  androidTablet: {
    platform: "Linux armv81",
    userAgent:
      "Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    maxTouchPoints: 5,
  },
} satisfies Record<string, DeviceSignals>;

describe("isDesktop", () => {
  for (const name of ["mac", "windows", "linux"] as const) {
    it(`is true on ${name}`, () => {
      strictEqual(detectDevice(DEVICES[name]).isDesktop, true);
    });
  }

  for (const name of [
    "iphoneSafari",
    "iphoneChrome",
    "ipad",
    "androidPhone",
    "androidTablet",
  ] as const) {
    it(`is false on ${name}`, () => {
      strictEqual(detectDevice(DEVICES[name]).isDesktop, false);
    });
  }

  it("is false outside a browser", () => {
    strictEqual(detectDevice(undefined).isDesktop, false);
  });
});

describe("the other device flags", () => {
  it("tells Safari on an iPhone from the other iOS browsers", () => {
    strictEqual(detectDevice(DEVICES.iphoneSafari).isIosSafari, true);
    strictEqual(detectDevice(DEVICES.iphoneChrome).isIosSafari, false);
  });

  it("counts an iPad as iOS but not as an iPhone", () => {
    const ipad = detectDevice(DEVICES.ipad);
    strictEqual(ipad.isIos, true);
    strictEqual(ipad.isIphone, false);
  });
});

describe("the shared-workout screen layout", () => {
  it("puts Scan to phone first on a computer", () => {
    deepStrictEqual(handoffLayout(detectDevice(DEVICES.mac)), {
      scan: true,
      mine: "ghost",
      note: "handoff.toPhone",
      guide: ["watch"],
    });
  });

  it("sends an Android phone to the iPhone with the same link", () => {
    deepStrictEqual(handoffLayout(detectDevice(DEVICES.androidPhone)), {
      scan: false,
      mine: "link",
      note: "handoff.toIphone",
      guide: ["watch"],
    });
  });

  it("keeps Save as the one action on an iPhone, with Safari's steps in Safari", () => {
    deepStrictEqual(handoffLayout(detectDevice(DEVICES.iphoneSafari)), {
      scan: false,
      mine: "link",
      note: undefined,
      guide: ["safari", "watch"],
    });
    deepStrictEqual(handoffLayout(detectDevice(DEVICES.iphoneChrome)).guide, ["watch"]);
  });
});

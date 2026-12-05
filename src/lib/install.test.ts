import { describe, expect, it } from "vitest";
import { detectInstallMode } from "./install";

const IPHONE_SAFARI = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const IPHONE_CHROME = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1";
const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15";

describe("bouton Installer l'app", () => {
  it("déjà installée : rien à proposer", () => {
    expect(detectInstallMode({ ua: ANDROID, standalone: true, hasPrompt: true })).toBe("installed");
    expect(detectInstallMode({ ua: IPHONE_SAFARI, standalone: true, hasPrompt: false })).toBe("installed");
  });
  it("Android avec boîte d'installation disponible", () => {
    expect(detectInstallMode({ ua: ANDROID, standalone: false, hasPrompt: true })).toBe("prompt");
  });
  it("iPhone : Safari → instructions ; autre navigateur → passer par Safari", () => {
    expect(detectInstallMode({ ua: IPHONE_SAFARI, standalone: false, hasPrompt: false })).toBe("ios-safari");
    expect(detectInstallMode({ ua: IPHONE_CHROME, standalone: false, hasPrompt: false })).toBe("ios-other");
  });
  it("iPad (se présente comme un Mac, mais tactile)", () => {
    expect(detectInstallMode({ ua: MAC, standalone: false, hasPrompt: false, platform: "MacIntel", maxTouchPoints: 5 })).toBe("ios-safari");
    expect(detectInstallMode({ ua: MAC, standalone: false, hasPrompt: false, platform: "MacIntel", maxTouchPoints: 0 })).toBe("unavailable");
  });
  it("navigateur sans installation possible : carte masquée", () => {
    expect(detectInstallMode({ ua: ANDROID, standalone: false, hasPrompt: false })).toBe("unavailable");
  });
});

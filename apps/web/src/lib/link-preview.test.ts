import { describe, expect, it } from "vitest";
import { isLinkPreview } from "./link-preview";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)";

describe("isLinkPreview", () => {
  it.each([
    ["iMessage", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_11_1) AppleWebKit/601.2.4 (KHTML, like Gecko) Version/9.0.1 Safari/601.2.4 facebookexternalhit/1.1 Facebot Twitterbot/1.0"],
    ["WhatsApp", "WhatsApp/2.23.20.0 A"],
    ["Slack", "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)"],
    ["Discord", "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)"],
    ["Google", "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"],
    ["Google's page checker", "Mozilla/5.0 (compatible; Google-InspectionTool/1.0;)"],
    ["nothing", null],
  ])("knows %s", (_, ua) => expect(isLinkPreview(ua)).toBe(true));

  it.each([
    ["Safari", `${IPHONE} Version/18.7 Mobile/15E148 Safari/604.1`],
    ["Chrome on Android", "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36"],
    ["Instagram's own browser", `${IPHONE} Mobile/15E148 Instagram 400.0.0.0 (iPhone15,2; iOS 18_7)`],
  ])("counts a person in %s", (_, ua) => expect(isLinkPreview(ua)).toBe(false));
});

import { defineConfig } from "vitest/config";
import pkg from "./package.json" with { type: "json" };

/** The full address of the published site, with a slash at the end. Link previews need it. Set when publishing. */
const site = process.env.SITE_URL;
const title = "Rural Lot Planner";
const about = "Plan a house, well and septic system on a rural lot. It says what is clear, what is too close, and what is too close to call.";

export default defineConfig({
  // Relative links, so the built page works from any folder on any static host.
  base: "./",
  define: { __REPOSITORY__: JSON.stringify(pkg.repository.url) },
  plugins: [{
    name: "link-preview",
    transformIndexHtml: () => (site ? Object.entries({
      "og:type": "website", "og:url": site, "og:title": title, "og:description": about, "og:image": new URL("preview.jpg", site).href,
      "og:image:alt": "A lot drawn over an aerial photo, with counts of what is too close, too close to call and clear", "twitter:card": "summary_large_image",
    }).map(([property, content]) => ({ tag: "meta", attrs: { [property.startsWith("og:") ? "property" : "name"]: property, content }, injectTo: "head" as const })) : []),
  }],
  build: { target: "es2022" },
  test: { include: ["tests/unit/**/*.test.ts"] },
});

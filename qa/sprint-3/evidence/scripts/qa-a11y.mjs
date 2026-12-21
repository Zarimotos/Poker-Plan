import { chromium } from "@playwright/test";
import { writeFile } from "node:fs/promises";

const browser = await chromium.launch({ channel: "msedge", headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
await page.goto("http://localhost:5175/");
await page.getByRole("heading", { level: 1 }).waitFor();

const steps = [];
for (let i = 0; i < 8; i++) {
  await page.keyboard.press("Tab");
  await page.waitForTimeout(250);
  steps.push(
    await page.evaluate(() => {
      const el = document.activeElement;
      if (!el) return null;
      const style = getComputedStyle(el);
      return {
        tag: el.tagName.toLowerCase(),
        text: (el.textContent || el.getAttribute("aria-label") || el.getAttribute("placeholder") || "").trim().replace(/\s+/g, " ").slice(0, 50),
        className: String(el.className).slice(0, 60),
        outlineStyle: style.outlineStyle,
        outlineWidth: style.outlineWidth,
        borderColor: style.borderColor,
        boxShadow: style.boxShadow,
      };
    }),
  );
}
const visible = steps.filter(
  (s) =>
    s &&
    ((s.outlineStyle !== "none" && s.outlineWidth !== "0px" && !s.outlineColor?.endsWith(", 0)")) ||
      (s.boxShadow &&
        s.boxShadow !== "none" &&
        !s.boxShadow.startsWith("rgba(0, 0, 0, 0)"))),
);
const result = {
  date: new Date().toISOString(),
  commit: "5982a6233823f037603a388a4ca4c58c819710be",
  url: "http://localhost:5175/",
  note: "Computed styles captured 250ms after Tab so CSS transitions have finished.",
  tabSteps: steps,
  stepsWithVisibleIndicator: visible.length,
  totalSteps: steps.length,
  pass: visible.length === steps.length,
};
console.log(JSON.stringify(result, null, 2));
await writeFile("../qa/sprint-3/evidence/a11y-checks.json", JSON.stringify(result, null, 2));
await browser.close();
process.exit(result.pass ? 0 : 1);

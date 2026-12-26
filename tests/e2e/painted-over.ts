import type { Page } from "@playwright/test";

/**
 * What stands over an open panel of the waterfront game: the parts of the screen painted above it that show something
 * of their own (a background, a picture, words), looked for at a grid of points. A player wants an empty list.
 */
export const paintedOver = (page: Page, panel: string): Promise<string[]> => page.evaluate((selector) => {
  const node = document.querySelector(selector)!;
  // The game's layers let a press through, and so a point: for this look they do not.
  const solid = document.createElement("style");
  solid.textContent = "*{pointer-events:auto!important}";
  document.head.append(solid);
  const shows = (e: Element) => {
    if (!e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false;
    const { backgroundColor, backgroundImage } = getComputedStyle(e);
    const [, , , alpha = "1"] = backgroundColor.match(/[\d.]+/g) ?? [];
    return Number(alpha) > 0 || backgroundImage !== "none" || ["CANVAS", "IMG", "svg"].includes(e.tagName)
      || [...e.childNodes].some((child) => child.nodeType === Node.TEXT_NODE && child.textContent!.trim());
  };
  const box = node.getBoundingClientRect(), over = new Set<string>();
  // (inside its round corners)
  const left = Math.max(0, box.left) + 12, right = Math.min(innerWidth, box.right) - 12;
  const top = Math.max(0, box.top) + 12, bottom = Math.min(innerHeight, box.bottom) - 12;
  for (let i = 0; i <= 14; i++) for (let j = 0; j <= 14; j++) {
    for (const e of document.elementsFromPoint(left + (right - left) * i / 14, top + (bottom - top) * j / 14)) {
      if (node.contains(e)) break;
      if (shows(e)) over.add("#" + (e.closest("[id]")?.id ?? e.tagName));
    }
  }
  solid.remove();
  return [...over];
}, panel);

import { expect, test } from "@playwright/test";

type TrapPage = {
  __fogPlayground: {
    list(): { id: string; gate: { x: number; z: number }; start: { heading: number } }[];
    start(id: string): boolean;
    phase(): string;
  };
  __stand: { car: { x: number; z: number; speed: number } };
};

// The score rounds to the same value. Only the second crossing earned gold.
for (const [mph, medal, shown] of [[109.99, "silver", 109], [110, "gold", 110]] as const) {
  test(`Embarcadero speed trap shows ${shown} mph and ${medal} for ${mph} mph`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", message => {
      if (message.type() === "error" && message.text().startsWith("playground")) errors.push(message.text());
    });
    await page.route("**/waterfront/main.js*", route => route.fulfill({ contentType: "text/javascript", body: "" }));
    await page.goto("/waterfront/");
    const id = "trap-embarcadero";
    await page.evaluate(async id => {
      await (await import(new URL("/tests/e2e/waterfront-playground.scene.js", location.href).href)).openPlayground();
      if (!(window as unknown as TrapPage).__fogPlayground.start(id)) throw Error("Missing speed trap");
    }, id);
    await page.waitForFunction(() => (window as unknown as TrapPage).__fogPlayground.phase() === "run");
    await page.evaluate(async ({ id, mph }) => {
      const { __fogPlayground: pg, __stand: { car } } = window as unknown as TrapPage;
      const { gate, start } = pg.list().find(c => c.id === id)!;
      for (const along of [-1, 1]) {
        car.x = gate.x + along * Math.sin(start.heading);
        car.z = gate.z - along * Math.cos(start.heading);
        car.speed = mph / 2.23694;
        await new Promise<number>(resolve => requestAnimationFrame(resolve));
      }
    }, { id, mph });
    const card = page.locator(".pg-result");
    await expect(card).toBeVisible();
    await expect(card.locator(".medal")).toHaveText(medal);
    await expect(card.locator(".score")).toHaveText("1,100");
    const detail = shown + " mph through the gate";
    await expect(card.locator(".detail")).toHaveText(detail);
    await page.reload();
    const best = await page.evaluate(id => JSON.parse(localStorage.getItem("fog-city-playground.v1") ?? "{}").bests?.[id], id);
    expect(best).toMatchObject({ medal, score: 1100, detail, tries: 1 });
    expect(errors).toEqual([]);
  });
}


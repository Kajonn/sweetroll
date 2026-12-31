import { expect, it, vi } from "vitest";
import { createInstall } from "./install.ts";

const offered = () => Object.assign(new Event("beforeinstallprompt"), { prompt: vi.fn(async () => {}) });

it("asks once for each offer of the browser", async () => {
  const target = new EventTarget();
  const install = createInstall(target);
  const listener = vi.fn();
  install.listen();
  install.subscribe(listener);
  expect(install.possible()).toBe(false);
  const offer = offered();
  target.dispatchEvent(offer);
  expect(install.possible()).toBe(true);
  await install.ask();
  expect(offer.prompt).toHaveBeenCalledOnce();
  expect(install.possible()).toBe(false);
  await install.ask();
  expect(offer.prompt).toHaveBeenCalledOnce();
  expect(listener).toHaveBeenCalled();
});

it("offers nothing once the app is installed", () => {
  const target = new EventTarget();
  const install = createInstall(target);
  install.listen();
  target.dispatchEvent(offered());
  target.dispatchEvent(new Event("appinstalled"));
  expect(install.possible()).toBe(false);
});

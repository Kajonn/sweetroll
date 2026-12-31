import { beforeEach, expect, it, vi } from "vitest";
import { createUpdates, type Updates } from "./updates.ts";

class FakeWorkers extends EventTarget {
  controller: object | null = {};
  registration = {
    waiting: null as { postMessage(message: string): void } | null,
    update: vi.fn(async () => {}),
  };
  register = vi.fn(async () => this.registration);
  takeOver() {
    this.controller = {};
    this.dispatchEvent(new Event("controllerchange"));
  }
}

let workers: FakeWorkers;
const reload = vi.fn();
const asked = vi.fn();
const started = async (): Promise<Updates> => {
  const updates = createUpdates({ workers: workers as unknown as ServiceWorkerContainer, reload });
  await updates.install();
  return updates;
};

beforeEach(() => {
  vi.useFakeTimers();
  asked.mockClear();
  reload.mockClear();
  workers = new FakeWorkers();
});

it("does nothing between screens without a new version", async () => {
  (await started()).between();
  expect(reload).not.toHaveBeenCalled();
});

it("starts again between two screens when the new version takes over at once", async () => {
  const updates = await started();
  workers.registration.waiting = { postMessage: asked };
  updates.between();
  expect(asked).toHaveBeenCalledWith("activate");
  workers.takeOver();
  expect(reload).toHaveBeenCalledOnce();
});

it("waits for the next screen when the takeover comes late", async () => {
  const updates = await started();
  workers.registration.waiting = { postMessage: asked };
  updates.between();
  vi.advanceTimersByTime(30_000);
  workers.takeOver();
  expect(reload).not.toHaveBeenCalled();
  updates.between();
  expect(reload).toHaveBeenCalledOnce();
});

it("waits for the next screen when another tab let the new version in", async () => {
  const updates = await started();
  workers.takeOver();
  expect(reload).not.toHaveBeenCalled();
  updates.between();
  expect(reload).toHaveBeenCalledOnce();
});

it("does not start again for the first worker of a device", async () => {
  workers.controller = null;
  const updates = await started();
  updates.between();
  workers.takeOver();
  updates.between();
  expect(reload).not.toHaveBeenCalled();
});

it("looks for a new version when it is shown again after an hour", async () => {
  await started();
  const shown = () => document.dispatchEvent(new Event("visibilitychange"));
  shown();
  expect(workers.registration.update).not.toHaveBeenCalled();
  vi.advanceTimersByTime(3_600_000);
  shown();
  shown();
  expect(workers.registration.update).toHaveBeenCalledOnce();
});

it("leaves an app alone that cannot be kept", async () => {
  const none = createUpdates({ workers: undefined, reload });
  await none.install();
  none.between();
  workers.register.mockRejectedValue(new Error("refused"));
  (await started()).between();
  expect(reload).not.toHaveBeenCalled();
});

it("leaves a page alone that has something unsaved", async () => {
  const updates = await started();
  let busy = true;
  const release = updates.hold(() => busy);
  workers.registration.waiting = { postMessage: asked };
  updates.between();
  workers.takeOver();
  expect(asked).not.toHaveBeenCalled();
  expect(reload).not.toHaveBeenCalled();
  busy = false;
  updates.between();
  expect(reload).toHaveBeenCalledOnce();
  busy = true;
  release();
  updates.between();
  expect(reload).toHaveBeenCalledTimes(2);
});

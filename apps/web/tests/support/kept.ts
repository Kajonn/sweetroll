import type { Page } from "@playwright/test";

/** Everything that the app keeps on the device, as one text. */
export function keptBy(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const all: string[] = [JSON.stringify({ ...localStorage })];
    for (const { name = "" } of await indexedDB.databases()) {
      const database = await new Promise<IDBDatabase>((resolve) => {
        const open = indexedDB.open(name);
        open.onsuccess = () => resolve(open.result);
      });
      for (const store of database.objectStoreNames)
        all.push(
          await new Promise<string>((resolve) => {
            const read = database.transaction(store).objectStore(store).getAll();
            read.onsuccess = () => resolve(JSON.stringify(read.result));
          }),
        );
      database.close();
    }
    return all.join();
  });
}

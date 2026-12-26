import { mkdirSync, rmSync } from "node:fs";
import { createClient } from "@libsql/client";
import { expect, it, vi } from "vitest";
import { InMemoryCache } from "../src/infrastructure/cache/InMemoryCache";
import { CoinRepository } from "../src/core/repositories/CoinRepository";
import { CoinService } from "../src/core/services/CoinService";

const FILE = "node_modules/.cache/coinfinder-test-migration.db";

// Margen amplio: crear la base en disco tarda varios segundos en Windows
it("migra una base antigua sin perder monedas, aunque arranquen dos instancias a la vez", async () => {
  mkdirSync("node_modules/.cache", { recursive: true });
  for (const suffix of ["", "-shm", "-wal"]) rmSync(FILE + suffix, { force: true });

  const old = createClient({ url: `file:${FILE}` });
  await old.executeMultiple(`
    CREATE TABLE coins (
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, description TEXT DEFAULT '',
      image_data BLOB NOT NULL, hash TEXT UNIQUE NOT NULL, year TEXT, coin_type TEXT, mint TEXT,
      approximate_value TEXT, rarity INTEGER DEFAULT 1 CHECK(rarity >= 1 AND rarity <= 5),
      country TEXT, denomination TEXT, date_added DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX idx_coins_hash ON coins(hash);
    INSERT INTO coins (id, name, image_data, hash, year, date_added)
    VALUES (7, 'Antigua', x'0102', 'aaaaaaaaaaaaaaaa', '1980', '2025-01-02 03:04:05');
  `);

  vi.stubEnv("TURSO_DATABASE_URL", `file:${FILE}`);
  vi.resetModules();
  const { LibsqlDatabase } = await import("../src/infrastructure/database/LibsqlDatabase");
  const start = () =>
    new CoinService(new CoinRepository(new LibsqlDatabase(), new InMemoryCache(60_000)));
  const service = start();

  // Nadie es dueño de la moneda antigua, así que nadie la ve
  expect(await Promise.all([service.getCount("ana"), start().getCount("ana")])).toEqual([0, 0]);
  const legacy = { id: 7, name: "Antigua", year: "1980", date_added: "2025-01-02 03:04:05" };
  const { rows } = await old.execute("SELECT *, user_id AS owner FROM coins");
  expect(rows.map((row) => ({ ...row }))).toMatchObject([{ ...legacy, owner: null }]);

  // Una vez asignada, un arranque posterior no le quita el dueño
  await old.execute("UPDATE coins SET user_id = 'ana' WHERE user_id IS NULL");
  expect((await start().getCoinById("ana", 7)).name).toBe("Antigua");
}, 30_000);

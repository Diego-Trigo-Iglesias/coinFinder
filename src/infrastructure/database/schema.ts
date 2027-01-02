import type { Client } from "@libsql/client";

const COLUMNS =
  "id, name, description, image_data, hash, year, coin_type, mint, approximate_value, rarity, country, denomination, date_added";

// user_id nulo: moneda guardada antes de separar por usuario; no la ve nadie.
// Va al final para que un SELECT * de una conexión abierta antes de migrar no se desplace.
const createCoinsTable = (table: string) => `
  CREATE TABLE IF NOT EXISTS ${table} (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    description TEXT DEFAULT '',
    image_data BLOB NOT NULL,
    hash TEXT NOT NULL,
    year TEXT,
    coin_type TEXT,
    mint TEXT,
    approximate_value TEXT,
    rarity INTEGER DEFAULT 1 CHECK(rarity >= 1 AND rarity <= 5),
    country TEXT,
    denomination TEXT,
    date_added DATETIME DEFAULT CURRENT_TIMESTAMP,
    user_id TEXT,
    UNIQUE(user_id, hash)
  )`;

async function hasOwnerColumn(client: Client): Promise<boolean> {
  const { rows } = await client.execute(
    "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'coins'",
  );
  return String(rows[0]?.sql).includes("user_id");
}

/**
 * Añade el dueño y cambia UNIQUE(hash) por UNIQUE(user_id, hash). SQLite no
 * permite modificar un UNIQUE, así que se copia la tabla. batch() es una
 * transacción: o se aplica entera o no cambia nada.
 */
async function addOwnerColumn(client: Client): Promise<void> {
  try {
    await client.batch(
      [
        // Falla si otra instancia ya migró; sin esto se perderían los dueños.
        "ALTER TABLE coins ADD COLUMN user_id TEXT",
        createCoinsTable("coins_new"),
        `INSERT INTO coins_new (${COLUMNS}) SELECT ${COLUMNS} FROM coins`,
        "DROP TABLE coins",
        "ALTER TABLE coins_new RENAME TO coins",
      ],
      "write",
    );
  } catch (error) {
    if (!(await hasOwnerColumn(client))) throw error;
  }
}

export async function initializeSchema(client: Client): Promise<void> {
  await client.execute(createCoinsTable("coins"));
  if (!(await hasOwnerColumn(client))) await addOwnerColumn(client);

  await client.batch(
    [
      `CREATE TABLE IF NOT EXISTS uploads (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        images TEXT NOT NULL,
        results TEXT NOT NULL,
        date_uploaded DATETIME DEFAULT CURRENT_TIMESTAMP
      )`,
      `CREATE TABLE IF NOT EXISTS ai_usage (
        user_id TEXT NOT NULL,
        day TEXT NOT NULL,
        images INTEGER NOT NULL,
        PRIMARY KEY (user_id, day)
      )`,
      "CREATE INDEX IF NOT EXISTS idx_coins_year ON coins(year)",
      "CREATE INDEX IF NOT EXISTS idx_coins_coin_type ON coins(coin_type)",
      "CREATE INDEX IF NOT EXISTS idx_coins_country ON coins(country)",
      "CREATE INDEX IF NOT EXISTS idx_uploads_date ON uploads(date_uploaded DESC)",
    ],
    "write",
  );
}

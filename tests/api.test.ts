import { mkdirSync, rmSync } from "node:fs";
import sharp from "sharp";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { container } from "../src/config/container";
import { DATABASE_CONFIG } from "../src/config/constants";
import { GET as getImage } from "../src/pages/api/coin-image/[id]";
import { DELETE, GET, PUT } from "../src/pages/api/coins/[id]";
import { GET as list } from "../src/pages/api/coins-paginated";
import { POST as saveCoin } from "../src/pages/api/save-coin";
import { POST as upload } from "../src/pages/api/upload";

const json = (body: unknown, method = "POST") =>
  new Request("http://localhost/api", {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
const call = (route: any, context: object): Promise<Response> =>
  route({ params: {}, locals: { auth: () => ({ userId: "test" }) }, ...context });

// Cada semilla produce una imagen de ruido distinta, con un hash distinto
const photo = async (seed: number, size = 300) => {
  const pixels = Buffer.alloc(9 * 8 * 3);
  let value = seed;
  for (let i = 0; i < pixels.length; i += 3) {
    value = (value * 1103515245 + 12345) % 2147483648;
    pixels.fill(value >> 16, i, i + 3);
  }
  return sharp(pixels, { raw: { width: 9, height: 8, channels: 3 } })
    .resize(size, size, { fit: "fill" })
    .jpeg()
    .toBuffer();
};
const save = async (seed: number, aiInfo: object = {}, extra: object = {}, context: object = {}) =>
  call(saveCoin, {
    ...context,
    request: json({
      imageData: (await photo(seed)).toString("base64"),
      title: `Moneda ${seed}`,
      aiInfo,
      ...extra,
    }),
  });

beforeAll(() => {
  expect(DATABASE_CONFIG.DB_PATH).toContain("coinfinder-test");
  mkdirSync("node_modules/.cache", { recursive: true });
  for (const suffix of ["", "-shm", "-wal"]) {
    rmSync(DATABASE_CONFIG.DB_PATH + suffix, { force: true });
  }
});

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("guardar y editar monedas", () => {
  it("devuelve el id y responde 409 si la foto ya existe", async () => {
    const first = await save(1);
    expect(first.status).toBe(200);
    expect((await first.json()).coinId).toBeTypeOf("number");

    const second = await save(1);
    expect(second.status).toBe(409);
  });

  it("ignora el hash del cliente y rechaza lo que no es una imagen", async () => {
    const { coinId } = await (await save(2, {}, { hash: "falso" })).json();
    const coin = await container.coinService.getCoinById("test", coinId);
    expect(coin.hash).toMatch(/^[0-9a-f]{16}$/);

    const imageData = Buffer.from("<svg/>").toString("base64");
    expect((await call(saveCoin, { request: json({ imageData }) })).status).toBe(400);
  });

  it("un PUT parcial conserva el resto de campos", async () => {
    const { coinId } = await (await save(3, { year: "1998", mint: "Madrid" })).json();
    const params = { id: String(coinId) };

    const response = await call(PUT, { params, request: json({ name: "Peseta" }, "PUT") });
    expect(response.status).toBe(200);
    expect((await response.json()).coin).toMatchObject({
      name: "Peseta",
      year: "1998",
      mint: "Madrid",
    });

    await call(PUT, { params, request: json({ year: "" }, "PUT") });
    expect(await container.coinService.getCoinById("test", coinId)).toMatchObject({
      year: null,
      mint: "Madrid",
    });
    expect((await call(PUT, { params, request: json({}, "PUT") })).status).toBe(400);
  });

  it.each(["abc", "0", "-1", "1.5", "1abc"])("responde 400 al id %s", async (id) => {
    expect((await call(GET, { params: { id } })).status).toBe(400);
    expect((await call(getImage, { params: { id } })).status).toBe(400);
  });

  it("no permite cachés compartidas", async () => {
    const { coinId } = await (await save(4)).json();
    const params = { id: String(coinId) };
    const responses = [
      await call(GET, { params }),
      await call(getImage, { params }),
      await call(list, { url: new URL("http://localhost/api/coins-paginated") }),
    ];

    for (const response of responses) {
      expect(response.status).toBe(200);
      expect(response.headers.get("Cache-Control")).toMatch(/^private/);
    }
  });
});

describe("cada usuario tiene su colección", () => {
  const as = (userId: string | null) => ({ locals: { auth: () => ({ userId }) } });

  it("no deja ver, editar ni borrar monedas de otro", async () => {
    const { coinId } = await (await save(20, {}, {}, as("ana"))).json();
    const params = { id: String(coinId) };
    const luis = { params, ...as("luis") };

    expect((await call(GET, luis)).status).toBe(404);
    expect((await call(getImage, luis)).status).toBe(404);
    expect((await call(PUT, { ...luis, request: json({ name: "Robada" }, "PUT") })).status).toBe(404);
    expect((await call(DELETE, luis)).status).toBe(404);

    const url = new URL("http://localhost/api/coins-paginated");
    expect(await (await call(list, { url, ...as("luis") })).json()).toMatchObject({ coins: [], total: 0 });

    // Ana llena la caché de comparación antes de que Luis la use
    expect(await container.coinService.getAllCoinsForComparison("ana")).toHaveLength(1);
    expect(await container.coinService.getAllCoinsForComparison("luis")).toHaveLength(0);

    expect((await (await call(GET, { params, ...as("ana") })).json()).name).toBe("Moneda 20");
    expect((await call(DELETE, { params, ...as("ana") })).status).toBe(200);
  });

  it("dos usuarios pueden guardar la misma foto", async () => {
    expect((await save(21, {}, {}, as("ana"))).status).toBe(200);
    expect((await save(21, {}, {}, as("luis"))).status).toBe(200);
    expect((await save(21, {}, {}, as("ana"))).status).toBe(409);
  });

  it("responde 401 sin usuario", async () => {
    expect((await call(GET, { params: { id: "1" }, ...as(null) })).status).toBe(401);
    expect((await save(22, {}, {}, as(null))).status).toBe(401);
  });
});

describe("subir imágenes", () => {
  const body = (images: Buffer[]) =>
    json({ images: images.map((data) => ({ data: data.toString("base64") })) });

  it("rechaza entradas no válidas sin llamar a la IA", async () => {
    const analyze = vi.spyOn(container.analysisService, "analyzeCoinImage");
    const image = await photo(5);

    expect((await call(upload, { request: body([]) })).status).toBe(400);
    expect((await call(upload, { request: body([image, Buffer.from("no")]) })).status).toBe(400);
    expect((await call(upload, { request: body(Array(11).fill(image)) })).status).toBe(413);
    expect(analyze).not.toHaveBeenCalled();
  });

  it("analiza una imagen con detalle, no la miniatura guardada", async () => {
    const analyze = vi
      .spyOn(container.analysisService, "analyzeCoinImage")
      .mockResolvedValue({ description: "", text: "", rarity: 1 });
    const image = await photo(6, 2000);

    const response = await call(upload, { request: body([image, image]) });
    const { analysisResults, duplicatesInBatch } = await response.json();

    expect(analysisResults).toHaveLength(1);
    expect(duplicatesInBatch[0].image).toMatch(/^data:image\/jpeg/);
    const [sent, originalSize] = analyze.mock.calls[0];
    expect((await sharp(sent).metadata()).width).toBe(1024);
    expect(originalSize).toBe(image.length);

    // El hash calculado al guardar es el mismo que se mostró al analizar
    const [{ imageData, hash }] = analysisResults;
    const saved = await call(saveCoin, { request: json({ imageData }) });
    const { coinId } = await saved.json();
    expect((await container.coinService.getCoinById("test", coinId)).hash).toBe(hash);
  });

  it("permite guardar dos fotos parecidas del mismo envío", async () => {
    vi.spyOn(container.analysisService, "analyzeCoinImage").mockResolvedValue({
      description: "",
      text: "",
      rarity: 1,
    });
    vi.spyOn(container.imageService, "computeHash")
      .mockResolvedValueOnce("0000000000000000")
      .mockResolvedValueOnce("0000000000000001");
    const images = [await photo(8), await photo(9)];

    const { analysisResults, duplicatesInBatch } = await (await call(upload, { request: body(images) })).json();
    expect(analysisResults).toHaveLength(2);
    expect(duplicatesInBatch).toHaveLength(1);
  });

  it("limita las imágenes analizadas por usuario", async () => {
    vi.spyOn(container.analysisService, "analyzeCoinImage").mockResolvedValue({
      description: "",
      text: "",
      rarity: 1,
    });
    const locals = { auth: () => ({ userId: "otro" }) };
    const batch = Array(10).fill(await photo(7));

    for (let i = 0; i < 3; i++) {
      expect((await call(upload, { locals, request: body(batch) })).status).toBe(200);
    }
    expect((await call(upload, { locals, request: body(batch) })).status).toBe(429);
  });

  it("aplica un tope diario por usuario que sobrevive a la instancia", async () => {
    for (let i = 0; i < 5; i++) await container.dailyQuota.consume("diario", 10);
    await expect(container.dailyQuota.consume("diario", 1)).rejects.toMatchObject({ statusCode: 429 });
    await container.dailyQuota.consume("vecino", 10);
  });

  it("no guarda más monedas que el máximo por usuario", async () => {
    vi.spyOn(container.coinRepository, "count").mockResolvedValue(500);
    const response = await save(10);
    expect(response.status).toBe(409);
    expect((await response.json()).error).toMatch(/máximo de 500/);
  });
});

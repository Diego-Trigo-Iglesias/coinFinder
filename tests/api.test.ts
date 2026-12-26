import { mkdirSync, rmSync } from "node:fs";
import sharp from "sharp";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { container } from "../src/config/container";
import { DATABASE_CONFIG } from "../src/config/constants";
import { GET as getImage } from "../src/pages/api/coin-image/[id]";
import { GET, PUT } from "../src/pages/api/coins/[id]";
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
const save = async (seed: number, aiInfo: object = {}, extra: object = {}) =>
  call(saveCoin, {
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
    const coin = await container.coinService.getCoinById(coinId);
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
    expect(await container.coinService.getCoinById(coinId)).toMatchObject({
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
    expect((await container.coinService.getCoinById(coinId)).hash).toBe(hash);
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
});

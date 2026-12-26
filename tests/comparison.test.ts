import { describe, expect, it } from "vitest";
import { ComparisonService } from "../src/core/services/ComparisonService";
import type { Coin } from "../src/core/domain/models/Coin";
import type { AnalysisResult } from "../src/core/domain/models/Analysis";

const service = new ComparisonService();
const ZERO = "0000000000000000";
const FAR = "ffffffff00000000"; // a 32 bits de ZERO
const SIMILAR = "00000000000fffff"; // a 20 bits de ZERO

const unidentified: AnalysisResult = {
  description: "Moneda",
  text: "Moneda no identificada",
  coinType: "Moneda",
  rarity: 2,
};
const coin = (data: Partial<Coin>): Coin => ({
  id: 1,
  name: "Moneda",
  description: "",
  hash: ZERO,
  rarity: 1,
  dateAdded: new Date(0),
  ...data,
});

describe("calculateHammingDistance", () => {
  it("cuenta bits, no caracteres hexadecimales", () => {
    expect(service.calculateHammingDistance(ZERO, ZERO)).toBe(0);
    expect(service.calculateHammingDistance(ZERO, "000000000000000f")).toBe(4);
    expect(service.calculateHammingDistance(ZERO, "ffffffffffffffff")).toBe(64);
  });

  it("trata como distintos los hashes SHA-256 antiguos", () => {
    expect(service.calculateHammingDistance(ZERO, "0".repeat(64))).toBe(64);
  });
});

describe("findBestMatch", () => {
  it("no empareja monedas sin identificar por no tener datos", () => {
    const saved = coin({ hash: FAR, coinType: "Moneda", year: null as any });

    expect(service.findBestMatch(ZERO, unidentified, [saved])).toBeNull();
    expect(
      service.findBestMatch(ZERO, unidentified, [{ ...saved, hash: SIMILAR }]),
    ).toBeNull();
  });

  it("empareja una foto casi idéntica aunque no haya datos", () => {
    const saved = coin({ id: 7, hash: "0000000000000007" });

    expect(service.findBestMatch(ZERO, unidentified, [saved])?.id).toBe(7);
  });

  it("empareja una foto parecida solo si coinciden los datos", () => {
    const info = { ...unidentified, year: "1998", coinType: "1 Peseta" };
    const same = coin({ id: 2, hash: SIMILAR, year: "1998", coinType: "1 peseta" });
    const other = coin({ id: 3, hash: SIMILAR, year: "2001", coinType: "2 Euro" });

    expect(service.findBestMatch(ZERO, info, [other, same])?.id).toBe(2);
    expect(service.findBestMatch(ZERO, info, [other])).toBeNull();
  });
});

describe("findBatchDuplicates", () => {
  it("descarta la foto repetida y conserva las distintas", () => {
    const duplicates = service.findBatchDuplicates([
      { index: 0, hash: ZERO },
      { index: 1, hash: "0000000000000001" },
      { index: 2, hash: "00000000ffff0000" },
    ]);

    expect(duplicates).toEqual([
      { primaryIndex: 0, duplicateIndex: 1, distance: 1 },
    ]);
  });
});

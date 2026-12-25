import { describe, expect, it } from "vitest";
import { convert, ConvertInput, HashInput, jsonFormat, JsonInput, sha256, textStats, TextInput } from "../../src/services/api-functions.js";

describe("text analytics", () => {
  it("counts words, characters and lines", () => {
    expect(textStats({ text: "one two\nthree" })).toEqual({ words: 3, characters: 13, charactersNoSpaces: 11, lines: 2 });
  });
  it("handles Unicode, Windows line ends and blank text", () => {
    expect(textStats({ text: "Tiếng Việt 🚀" })).toMatchObject({ words: 3, characters: 12 });
    expect(textStats({ text: "a\r\nb\r\n" })).toMatchObject({ words: 2, lines: 3 });
    expect(textStats({ text: "   " })).toMatchObject({ words: 0, charactersNoSpaces: 0 });
  });
  it("rejects empty, missing, too long and unknown fields", () => {
    for (const bad of [{ text: "" }, {}, { text: "x".repeat(20_001) }, { text: "a", b: 1 }]) expect(TextInput.safeParse(bad).success).toBe(false);
  });
});

describe("JSON formatter", () => {
  it("formats valid JSON with the requested indentation", () => {
    expect(jsonFormat({ json: '{"a":[1]}', indent: 2 })).toMatchObject({ valid: true, formatted: '{\n  "a": [\n    1\n  ]\n}' });
  });
  it("reports invalid JSON as a result", () => {
    expect(jsonFormat({ json: "{a:1}", indent: 2 })).toMatchObject({ valid: false, error: expect.any(String) });
  });
  it("defaults the indentation and limits it", () => {
    expect(JsonInput.parse({ json: "1" }).indent).toBe(2);
    expect(JsonInput.safeParse({ json: "1", indent: 9 }).success).toBe(false);
  });
});

describe("SHA-256", () => {
  it("matches the published test vectors", () => {
    expect(sha256({ data: "" }).hash).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    expect(sha256({ data: "abc" }).hash).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(sha256({ data: "é" }).bytes).toBe(2);
  });
  it("only accepts text", () => expect(HashInput.safeParse({ data: 1 }).success).toBe(false));
});

describe("unit converter", () => {
  it.each([[1, "km", "m", 1000], [100, "C", "F", 212], [-40, "F", "C", -40], [1, "lb", "g", 453.59237], [1, "GiB", "MiB", 1024], [0, "C", "K", 273.15]])(
    "converts %d %s to %s", (value, from, to, result) => {
      expect(convert({ value, from, to }).result).toBe(result);
    });
  it("rejects unknown units, mixed categories and impossible temperatures", () => {
    for (const bad of [{ value: 1, from: "km", to: "parsec" }, { value: 1, from: "km", to: "kg" }, { value: -300, from: "C", to: "K" }, { value: "1", from: "m", to: "km" }]) {
      expect(ConvertInput.safeParse(bad).success).toBe(false);
    }
  });
});

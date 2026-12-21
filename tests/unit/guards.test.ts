import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import zh from "@/messages/zh.json";
import en from "@/messages/en.json";

const ROOT = path.resolve(__dirname, "../..");
const walk = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(path.join(dir, d.name)) : [path.join(dir, d.name)]));
const flat = (o: Record<string, unknown>, p = ""): string[] =>
  Object.entries(o).flatMap(([k, v]) => (v && typeof v === "object" ? flat(v as Record<string, unknown>, `${p}${k}.`) : [`${p}${k}`]));

describe("F19 interface translations (AC-F19.3)", () => {
  it("zh and en have identical keys", () => {
    expect(flat(en).sort()).toEqual(flat(zh).sort());
  });
});

describe("Design tokens only (AC-11.2)", () => {
  it("no raw hex colors in components or pages", () => {
    const files = [...walk(path.join(ROOT, "app")), ...walk(path.join(ROOT, "components"))].filter((f) => /\.tsx?$/.test(f) && !f.endsWith("layout.tsx"));
    const offenders = files.filter((f) => /#[0-9a-fA-F]{3,8}\b/.test(fs.readFileSync(f, "utf8").replace(/&#\d+;/g, "")));
    expect(offenders).toEqual([]);
  });
});

describe("Owner taste: no emoji", () => {
  it("no emoji in pages, components, library code or interface text", () => {
    const files = ["app", "components", "lib", "messages"].flatMap((dir) => walk(path.join(ROOT, dir))).filter((f) => /\.(tsx?|json)$/.test(f));
    const emoji = /\p{Extended_Pictographic}|\uFE0F/u;
    const offenders = files.filter((f) => emoji.test(fs.readFileSync(f, "utf8")));
    expect(offenders).toEqual([]);
  });
});

describe("Language packs stay out of core (AC-F16.1)", () => {
  it("lib/core does not import language content", () => {
    const files = walk(path.join(ROOT, "lib/core"));
    const offenders = files.filter((f) => /from ["'](\.\.\/content|@\/lib\/content)/.test(fs.readFileSync(f, "utf8")));
    expect(offenders).toEqual([]);
  });
});

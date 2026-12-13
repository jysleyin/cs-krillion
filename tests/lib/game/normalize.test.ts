import { describe, expect, it } from "vitest";
import { normalize } from "@/lib/game/normalize";

describe("normalize", () => {
  it.each([
    ["JavaScript", "javascript"],
    ["JAVASCRIPT", "javascript"],
    ["jAvAsCrIpT", "javascript"],
  ])("lowercases %j", (input, expected) => {
    expect(normalize(input)).toBe(expected);
  });

  it.each([
    ["  JavaScript  ", "javascript"],
    ["Java Script", "javascript"],
    ["java script", "javascript"], // non-breaking space
    ["java\tscript\n", "javascript"],
    ["Visual   Studio   Code", "visualstudiocode"],
  ])("strips whitespace from %j", (input, expected) => {
    expect(normalize(input)).toBe(expected);
  });

  it.each([
    ["JAVA-SCRIPT!!!", "javascript"],
    ["Node.js", "nodejs"],
    ["Objective-C", "objectivec"],
    ["Yahoo!", "yahoo"],
    ["(Python)", "python"],
    ["O'Reilly", "oreilly"],
    ["“Hello” — world’s", "helloworlds"], // smart quotes and em dash
    ["Web 3.0", "web30"],
    ["IPv6", "ipv6"],
    ["x86_64", "x8664"],
  ])("strips punctuation from %j", (input, expected) => {
    expect(normalize(input)).toBe(expected);
  });

  describe("symbols that carry meaning", () => {
    it("keeps C, C++, C# and F# distinct", () => {
      const forms = ["C", "C++", "C#", "F#"].map(normalize);
      expect(forms).toEqual(["c", "cplusplus", "csharp", "fsharp"]);
      expect(new Set(forms).size).toBe(4);
    });

    it.each([
      ["C ++", "cplusplus"],
      ["c sharp", "csharp"],
      ["C Sharp", "csharp"],
      ["Notepad++", "notepadplusplus"],
    ])("spelled-out and spaced forms agree: %j", (input, expected) => {
      expect(normalize(input)).toBe(expected);
    });

    it.each([
      [".NET", "dotnet"],
      [".net framework", "dotnetframework"],
      ["the .NET runtime", "thedotnetruntime"],
      ["ASP.NET", "aspnet"], // dot inside a word is ordinary punctuation
    ])("spells out a leading dot: %j", (input, expected) => {
      expect(normalize(input)).toBe(expected);
    });

    it.each([
      ["AT&T", "atandt"],
      ["AT and T", "atandt"],
      ["Procter & Gamble", "procterandgamble"],
    ])("treats & as 'and': %j", (input, expected) => {
      expect(normalize(input)).toBe(expected);
    });
  });

  it.each([
    ["Erdős", "erdos"],
    ["Gödel", "godel"],
    ["Ångström", "angstrom"],
    ["naïve Bayes", "naivebayes"],
    ["Café", "cafe"],
    ["Dvořák", "dvorak"],
  ])("removes accents from %j", (input, expected) => {
    expect(normalize(input)).toBe(expected);
  });

  it.each([
    ["ＪＳ", "js"], // full-width letters
    ["ﬁle", "file"], // ligature
  ])("folds compatibility characters in %j", (input, expected) => {
    expect(normalize(input)).toBe(expected);
  });

  it("keeps letters from other scripts", () => {
    expect(normalize("日本語")).toBe("日本語");
    expect(normalize("Λάμδα")).toBe("λαμδα");
  });

  it("drops emoji", () => {
    expect(normalize("🚀 Rust 🦀")).toBe("rust");
  });

  it.each(["", "   ", "!!!", "...", "\n\t", "🙂"])(
    "returns an empty string for %j",
    (input) => {
      expect(normalize(input)).toBe("");
    },
  );

  it.each(["C++", ".NET", "AT&T", "Erdős", "Node.js", "c sharp", "ＪＳ"])(
    "is idempotent for %j",
    (input) => {
      const once = normalize(input);
      expect(normalize(once)).toBe(once);
    },
  );
});

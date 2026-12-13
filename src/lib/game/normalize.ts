// Answer normalization (CLAUDE.md → Answer checking, step 1).
//
// Lowercase, remove accents, strip punctuation and whitespace. Symbols that
// carry meaning in tech names are spelled out first, so that C, C++ and C#
// (or F#, .NET, AT&T) don't all collapse to the same string:
//   "C++" → "cplusplus", "C#" → "csharp", ".NET" → "dotnet", "AT&T" → "atandt"
// Canonical names and aliases go through the same function, so both sides
// of every comparison agree.

const COMBINING_MARKS = /\p{M}/gu;
const NOT_LETTER_OR_DIGIT = /[^\p{L}\p{N}]/gu;
// A dot at the start of a word, followed by a letter: ".NET", "the .net framework".
const LEADING_DOT = /(^|\s)\.(?=\p{L})/gu;

export function normalize(input: string): string {
  return (
    input
      // Compatibility forms (full-width letters, ligatures) → plain, then
      // split accented letters into letter + combining mark.
      .normalize("NFKD")
      .replace(COMBINING_MARKS, "")
      .toLowerCase()
      .replace(LEADING_DOT, "$1dot")
      .replaceAll("+", "plus")
      .replaceAll("#", "sharp")
      .replaceAll("&", "and")
      .replace(NOT_LETTER_OR_DIGIT, "")
  );
}

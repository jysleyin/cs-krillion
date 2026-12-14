// Everyday English words (4+ letters, normalized). An alias that is one of
// these would accept a lazy guess ("Father" for Charles Babbage, "Grand Old
// Man"…), so the Wikidata importer drops it. Not exhaustive; review the draft.

export const COMMON_WORDS: ReadonlySet<string> = new Set(
  `
  about above after again against also always another answer around away back
  because been before being below best better between both bring build called
  came come could computer data each early even every father first from future
  give good great hand have here high home house into just keep kind king know
  large last left life like line little long look made make many master mother
  most much must name never next night number only open other over own part
  people place point program queen right same science second should show side
  since small some something sound still such system take than that their them
  then there these they thing think this those three through time together
  under until very want water well were what when where which while white
  will with without word work world would write year young your
  alpha beta gamma delta omega admin user root guru wizard hacker genius doctor
  professor father mother sister brother uncle saint lord lady baron count duke
  prince princess emperor `
    .split(/\s+/)
    .filter(Boolean),
);

import assert from "node:assert/strict";
import test from "node:test";

import { annotatedGallery, depictionUrl, pathwaysOf } from "../docs/dashboard-data.js";

const row = (overrides) => ({
  pathway: "http://example.org/pathway/tropane",
  pathwayTitle: "tropane alkaloids biosynthesis",
  name: "scopolamine",
  firstBlock: "STECJAGHUSJQJN",
  smiles: "CN1C2CC(CC1C1OC21)OC(=O)C(CO)c1ccccc1",
  features: 6,
  ...overrides,
});

test("depictionUrl encodes the SMILES for the naturalproducts depiction endpoint", () => {
  const url = new URL(depictionUrl("C(/O)=C\\C#N", 200));
  assert.equal(url.origin + url.pathname, "https://api.naturalproducts.net/latest/depict/2D");
  assert.equal(url.searchParams.get("smiles"), "C(/O)=C\\C#N");
  assert.equal(url.searchParams.get("width"), "200");
  assert.equal(url.searchParams.get("height"), "200");
});

test("pathwaysOf lists a structure once per pathway and merges stereoisomer names", () => {
  const pathways = pathwaysOf([
    row({ name: "(3S)-linalool", firstBlock: "CDOSHBSSFJOMGT", features: 1 }),
    row({ name: "(3R)-linalool", firstBlock: "CDOSHBSSFJOMGT", features: 1 }),
    row({ name: "(3R)-linalool", firstBlock: "CDOSHBSSFJOMGT", features: 1 }),
  ]);
  assert.equal(pathways.length, 1);
  assert.deepEqual(
    pathways[0].structures.map((structure) => [structure.firstBlock, structure.names, structure.features]),
    [["CDOSHBSSFJOMGT", ["(3R)-linalool", "(3S)-linalool"], 1]],
  );
});

test("pathwaysOf puts annotated structures first and keeps unannotated ones at zero", () => {
  const pathways = pathwaysOf([
    row({ name: "atropine", firstBlock: "RKUNBYITZUJHSG", features: 4 }),
    row({ name: "H₂O", firstBlock: "XLYOFNOQVPJJNP", smiles: undefined, features: undefined }),
    row({}),
  ]);
  assert.deepEqual(
    pathways[0].structures.map((structure) => [structure.names[0], structure.features, structure.smiles ?? null]),
    [
      ["scopolamine", 6, "CN1C2CC(CC1C1OC21)OC(=O)C(CO)c1ccccc1"],
      ["atropine", 4, "CN1C2CC(CC1C1OC21)OC(=O)C(CO)c1ccccc1"],
      ["H₂O", 0, null],
    ],
  );
});

test("pathwaysOf sorts pathways by title and keeps a metabolite in each of its pathways", () => {
  const pathways = pathwaysOf([
    row({ pathway: "http://example.org/pathway/b", pathwayTitle: "scopolamine superpathway" }),
    row({ pathway: "http://example.org/pathway/a", pathwayTitle: "hyoscyamine biosynthesis" }),
  ]);
  assert.deepEqual(
    pathways.map((pathway) => [pathway.title, pathway.structures.length]),
    [
      ["hyoscyamine biosynthesis", 1],
      ["scopolamine superpathway", 1],
    ],
  );
});

test("annotatedGallery groups the taxa of each structure, most features first", () => {
  const gallery = annotatedGallery([
    { firstBlock: "RKUNBYITZUJHSG", name: "(S)-atropine", smiles: "C", taxon: "t/atropa", taxonName: "Atropa belladonna", features: 1 },
    { firstBlock: "RKUNBYITZUJHSG", name: "(S)-atropine", smiles: "C", taxon: "t/datura", taxonName: "Datura stramonium", features: 4 },
    { firstBlock: "STECJAGHUSJQJN", name: "scopolamine", smiles: "CC", taxon: "t/datura", taxonName: "Datura stramonium", features: 6 },
    { firstBlock: "STECJAGHUSJQJN", name: "scopolamine", smiles: "CC", taxon: "t/datura", taxonName: "Datura stramonium", features: 6 },
  ]);
  assert.deepEqual(
    gallery.map((structure) => [structure.names, structure.taxa.map((taxon) => [taxon.name, taxon.features])]),
    [
      [["scopolamine"], [["Datura stramonium", 6]]],
      [["(S)-atropine"], [["Datura stramonium", 4], ["Atropa belladonna", 1]]],
    ],
  );
});

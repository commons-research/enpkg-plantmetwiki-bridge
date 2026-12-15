import assert from "node:assert/strict";
import test from "node:test";

import {
  annotatedGallery,
  depictionUrl,
  descriptionParts,
  featuresOf,
  lcmsDashboardUrl,
  matchesOf,
  spectrumImageUrl,
  spectrumPageUrl,
  taxaOf,
} from "../docs/dashboard-data.js";

const USI = "mzspec:MSV000087728:VGF151_E05_features_ms2_pos.mgf:scan:4";

const row = (overrides) => ({
  match: "m/datura/4076",
  level: "species",
  plantmetwikiName: "Datura stramonium",
  plantmetwikiTaxon: "http://purl.obolibrary.org/obo/NCBITaxon_4076",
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
});

test("spectrum links carry the USI to the GNPS2 spectrum resolver", () => {
  const image = new URL(spectrumImageUrl(USI));
  assert.equal(image.origin + image.pathname, "https://metabolomics-usi.gnps2.org/svg/");
  assert.equal(image.searchParams.get("usi1"), USI);
  const page = new URL(spectrumPageUrl(USI));
  assert.equal(page.origin + page.pathname, "https://metabolomics-usi.gnps2.org/dashinterface/");
  assert.equal(page.searchParams.get("usi1"), USI);
});

test("lcmsDashboardUrl opens the file on the ion of the feature", () => {
  const url = new URL(
    lcmsDashboardUrl({ fileUsi: "mzspec:MSV000087728:VGF151_E05_pos.mzXML", precursorMz: 304.1539001464844, retentionTime: 1.01405 }),
  );
  assert.equal(url.origin + url.pathname, "https://dashboard.gnps2.org/");
  assert.equal(url.searchParams.get("usi"), "mzspec:MSV000087728:VGF151_E05_pos.mzXML");
  assert.equal(url.searchParams.get("xic_mz"), "304.1539");
  assert.equal(url.searchParams.get("xic_tolerance_unit"), "ppm");
  assert.equal(url.searchParams.get("xic_rt_window"), "1.01");
});

test("taxaOf counts genus-level structures only where no same-species pathway holds them", () => {
  const count = (overrides) => ({ taxon: "t/a", name: "Aaa", wikidata: "wd:1", annotatedFeatures: 10, level: "species", pathways: 1, structures: 5, ...overrides });
  const observed = (taxon, level, firstBlock) => ({ taxon, level, firstBlock });
  const taxa = taxaOf(
    [
      count({ taxon: "t/genus-only", name: "Bbb genus", level: "genus" }),
      count({}),
      count({ level: "genus", structures: 40 }),
      count({ taxon: "t/c", name: "Ccc" }),
    ],
    [
      observed("t/genus-only", "genus", "X"),
      observed("t/genus-only", "genus", "Y"),
      observed("t/a", "species", "X"),
      observed("t/a", "genus", "X"),
      observed("t/a", "genus", "Y"),
      observed("t/a", "genus", "Y"),
      observed("t/c", "species", "X"),
      observed("t/c", "species", "Z"),
    ],
  );
  assert.deepEqual(
    taxa.map((taxon) => [taxon.name, taxon.species?.annotatedStructures ?? null, taxon.genus?.annotatedStructures ?? null, taxon.genus?.structures ?? null]),
    [
      ["Ccc", 2, null, null],
      ["Aaa", 1, 1, 40],
      ["Bbb genus", null, 2, 5],
    ],
  );
});

test("matchesOf lists a structure once per pathway and merges stereoisomers with their Wikidata items", () => {
  const matches = matchesOf([
    row({ name: "(3S)-linalool", firstBlock: "CDOSHBSSFJOMGT", features: 1, wikidata: "wd:S" }),
    row({ name: "(3R)-linalool", firstBlock: "CDOSHBSSFJOMGT", features: 1, wikidata: "wd:R", wikidataMatch: "neutral form" }),
    row({ name: "(3R)-linalool", firstBlock: "CDOSHBSSFJOMGT", features: 1, wikidata: "wd:R", wikidataMatch: "neutral form" }),
  ]);
  assert.equal(matches.length, 1);
  assert.deepEqual(matches[0].pathways[0].structures, [
    {
      firstBlock: "CDOSHBSSFJOMGT",
      smiles: "CN1C2CC(CC1C1OC21)OC(=O)C(CO)c1ccccc1",
      features: 1,
      metabolites: [
        { name: "(3R)-linalool", wikidata: "wd:R", wikidataMatch: "neutral form" },
        { name: "(3S)-linalool", wikidata: "wd:S", wikidataMatch: undefined },
      ],
    },
  ]);
});

test("matchesOf puts the same-species match first, then genus matches by name, annotated structures first", () => {
  const matches = matchesOf([
    row({ match: "m/z", level: "genus", plantmetwikiName: "Datura metel", name: "atropine", firstBlock: "RKUNBYITZUJHSG", features: 4 }),
    row({ match: "m/z", level: "genus", plantmetwikiName: "Datura metel", name: "water", firstBlock: "XLYOFNOQVPJJNP", smiles: undefined, features: undefined }),
    row({ match: "m/z", level: "genus", plantmetwikiName: "Datura metel" }),
    row({ match: "m/b", level: "genus", plantmetwikiName: "Datura arborea" }),
    row({}),
  ]);
  assert.deepEqual(
    matches.map((match) => [match.level, match.plantmetwikiName]),
    [
      ["species", "Datura stramonium"],
      ["genus", "Datura arborea"],
      ["genus", "Datura metel"],
    ],
  );
  assert.deepEqual(
    matches[2].pathways[0].structures.map((structure) => [structure.metabolites[0].name, structure.features, structure.smiles ?? null]),
    [
      ["scopolamine", 6, "CN1C2CC(CC1C1OC21)OC(=O)C(CO)c1ccccc1"],
      ["atropine", 4, "CN1C2CC(CC1C1OC21)OC(=O)C(CO)c1ccccc1"],
      ["water", 0, null],
    ],
  );
});

test("annotatedGallery marks a structure as hypothesis only where no same-species pathway holds it", () => {
  const observed = (overrides) => ({ firstBlock: "RKUNBYITZUJHSG", name: "(S)-atropine", smiles: "C", taxon: "t/datura", taxonName: "Datura stramonium", features: 4, level: "species", ...overrides });
  const gallery = annotatedGallery([
    observed({ taxon: "t/atropa", taxonName: "Atropa belladonna", features: 7, level: "genus" }),
    observed({}),
    observed({ level: "genus" }),
    observed({ firstBlock: "STECJAGHUSJQJN", name: "scopolamine", smiles: "CC", taxon: "t/brugmansia", taxonName: "Brugmansia arborea", features: 9, level: "genus" }),
  ]);
  assert.deepEqual(
    gallery.map((structure) => [structure.metabolites[0].name, structure.level, structure.features, structure.taxa.map((taxon) => [taxon.name, taxon.features, taxon.level])]),
    [
      ["(S)-atropine", "species", 11, [["Datura stramonium", 4, "species"], ["Atropa belladonna", 7, "genus"]]],
      ["scopolamine", "genus", 9, [["Brugmansia arborea", 9, "genus"]]],
    ],
  );
});

test("featuresOf merges the tools that annotated a feature and sorts by sample then mass", () => {
  const feature = (overrides) => ({ feature: "f/1", usi: USI, fileUsi: "mzspec:X:file", ionization: "pos", precursorMz: 304.15, retentionTime: 1.01, annotatedBy: "SIRIUS", sample: "VGF151_E05", organ: "leaves", ...overrides });
  const features = featuresOf([
    feature({ feature: "f/2", sample: "VGF151_E05", precursorMz: 326.13, annotatedBy: "ISDB", organ: undefined }),
    feature({}),
    feature({ annotatedBy: "ISDB" }),
    feature({ feature: "f/3", sample: "VGF100_A01" }),
  ]);
  assert.deepEqual(
    features.map((item) => [item.iri, item.sample, item.annotatedBy, item.organ ?? null]),
    [
      ["f/3", "VGF100_A01", ["SIRIUS"], "leaves"],
      ["f/1", "VGF151_E05", ["ISDB", "SIRIUS"], "leaves"],
      ["f/2", "VGF151_E05", ["ISDB"], null],
    ],
  );
});

test("descriptionParts turns PubMed numbers into links and leaves the rest as text", () => {
  assert.deepEqual(descriptionParts("Tropanes (PMID 123) are alkaloids (PMID 45)."), [
    { text: "Tropanes (" },
    { text: "PMID 123", href: "https://pubmed.ncbi.nlm.nih.gov/123/" },
    { text: ") are alkaloids (" },
    { text: "PMID 45", href: "https://pubmed.ncbi.nlm.nih.gov/45/" },
    { text: ")." },
  ]);
  assert.deepEqual(descriptionParts("No citation."), [{ text: "No citation." }]);
});

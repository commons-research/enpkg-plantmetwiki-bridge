import assert from "node:assert/strict";
import test from "node:test";

import {
  annotatedGallery,
  compoundOf,
  curationList,
  curationOf,
  depictionUrl,
  descriptionParts,
  enpkgStructureUrl,
  enpkgTaxonUrl,
  evidenceOf,
  featuresOf,
  foundInTaxonUrl,
  galleryView,
  issueUrl,
  lcmsDashboardUrl,
  lotusCurationUrl,
  matchesOf,
  massbankPeaks,
  massbankRecordUrl,
  mirrorPageUrl,
  SPREAD_POSITIONS,
  pageOf,
  plantmetwikiMetaboliteUrl,
  plantmetwikiTaxonUrl,
  spectrumDrawing,
  spectrumPageUrl,
  spreadCaption,
  spreadCeiling,
  stereoisomersOf,
  taxaOf,
  wikidataSkeletonUrl,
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
      level: "species",
      reported: false,
      annotatedInTaxa: 0,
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

test("matchesOf tells for each structure whether the species holds it, whether it is reported, and in how many taxa it is annotated", () => {
  const matches = matchesOf([
    row({ report: "r/datura/scopolamine", annotatedInTaxa: 3 }),
    row({ match: "m/z", level: "genus", plantmetwikiName: "Datura metel", report: "r/datura/scopolamine", annotatedInTaxa: 3 }),
    row({ match: "m/z", level: "genus", plantmetwikiName: "Datura metel", name: "atropine", firstBlock: "RKUNBYITZUJHSG", features: undefined, annotatedInTaxa: 12 }),
  ]);
  assert.deepEqual(
    matches.map((match) => match.pathways[0].structures.map((structure) => [structure.firstBlock, structure.level, structure.reported, structure.annotatedInTaxa])),
    [
      [["STECJAGHUSJQJN", "species", true, 3]],
      [
        ["STECJAGHUSJQJN", "species", true, 3],
        ["RKUNBYITZUJHSG", "genus", false, 12],
      ],
    ],
  );
});

test("evidenceOf gives one line per source and counts those that are met", () => {
  const full = evidenceOf({ level: "species", reported: true, features: 6 });
  assert.equal(full.stars, 3);
  assert.deepEqual(full.lines.map((line) => line.met), [true, true, true]);
  const hypothesis = evidenceOf({ level: "genus", reported: false, features: 2 });
  assert.equal(hypothesis.stars, 1);
  assert.deepEqual(hypothesis.lines.map((line) => line.met), [false, false, true]);
  assert.match(hypothesis.lines[0].text, /another species of the genus/);
  assert.match(hypothesis.lines[1].text, /^No report/);
  const unseen = evidenceOf({ level: "species", reported: true, features: 0 });
  assert.equal(unseen.stars, 2);
  assert.match(unseen.lines[2].text, /^Not annotated/);
});

test("galleryView hides hypotheses and widespread structures, and ranks by the best supported plant", () => {
  const observed = (overrides) => ({ firstBlock: "RKUNBYITZUJHSG", name: "(S)-atropine", smiles: "C", taxon: "t/datura", taxonName: "Datura stramonium", features: 4, level: "species", annotatedInTaxa: 9, ...overrides });
  const gallery = annotatedGallery([
    observed({}),
    observed({ taxon: "t/atropa", taxonName: "Atropa belladonna", features: 7, level: "genus", report: "r/atropa/atropine" }),
    observed({ firstBlock: "STECJAGHUSJQJN", name: "scopolamine", features: 1, annotatedInTaxa: 3, report: "r/datura/scopolamine" }),
    observed({ firstBlock: "DTOSIQBPPRVQHS", name: "α-linolenate", features: 72, annotatedInTaxa: 793 }),
    observed({ firstBlock: "KWVISVAMQJWJSZ", name: "solasodine", taxon: "t/solanum", taxonName: "Solanum sakhanii", features: 3, level: "genus", annotatedInTaxa: 12 }),
  ]);
  const summary = (view) => view.map((structure) => [structure.metabolites[0].name, structure.best.taxon.name, structure.best.evidence.stars, structure.taxa.map((taxon) => taxon.name)]);
  assert.deepEqual(summary(galleryView(gallery, { hypotheses: true, mostTaxa: Infinity })), [
    ["scopolamine", "Datura stramonium", 3, ["Datura stramonium"]],
    ["α-linolenate", "Datura stramonium", 2, ["Datura stramonium"]],
    ["(S)-atropine", "Datura stramonium", 2, ["Datura stramonium", "Atropa belladonna"]],
    ["solasodine", "Solanum sakhanii", 1, ["Solanum sakhanii"]],
  ]);
  assert.deepEqual(summary(galleryView(gallery, { hypotheses: false, mostTaxa: 10 })), [
    ["scopolamine", "Datura stramonium", 3, ["Datura stramonium"]],
    ["(S)-atropine", "Datura stramonium", 2, ["Datura stramonium"]],
  ]);
});

test("spreadCeiling hides nothing at the first slider position and tightens with each step", () => {
  assert.equal(spreadCeiling(0), Infinity);
  const ceilings = Array.from({ length: SPREAD_POSITIONS }, (_, position) => spreadCeiling(position));
  assert.ok(ceilings.every((ceiling, position) => position === 0 || ceiling < ceilings[position - 1]));
  assert.equal(ceilings.at(-1), 1);
  assert.ok(ceilings.includes(10));
});

test("spreadCaption says in plain words what the slider keeps", () => {
  assert.equal(spreadCaption(Infinity, 1023), "All structures are shown, however many of the 1,023 ENPKG plants they are annotated in.");
  assert.equal(spreadCaption(10, 1023), "Only structures annotated in 10 or fewer of the 1,023 ENPKG plants are shown.");
  assert.equal(spreadCaption(1, 1023), "Only structures annotated in a single one of the 1,023 ENPKG plants are shown.");
});

test("ENPKG links open the GraphDB workbench on the ENPKG repository", () => {
  const structure = new URL(enpkgStructureUrl("STECJAGHUSJQJN"));
  assert.equal(structure.origin + structure.pathname, "https://enpkg.commons-lab.org/graphdb/resource");
  assert.equal(structure.searchParams.get("repositoryId"), "ENPKG");
  assert.equal(structure.searchParams.get("uri"), "https://enpkg.commons-lab.org/kg/STECJAGHUSJQJN");
  const taxon = new URL(enpkgTaxonUrl("http://www.wikidata.org/entity/Q30959"));
  assert.equal(taxon.origin + taxon.pathname, "https://enpkg.commons-lab.org/graphdb/resource");
  assert.equal(taxon.searchParams.get("repositoryId"), "ENPKG");
  assert.equal(taxon.searchParams.get("uri"), "http://www.wikidata.org/entity/Q30959");
  assert.equal(taxon.searchParams.get("role"), "object");
});

test("PlantMetWiki links ask its endpoint for the pathways of a metabolite or of a taxon, as a web page", () => {
  const metabolite = new URL(plantmetwikiMetaboliteUrl("STECJAGHUSJQJN-USLFZFAMSA-N"));
  assert.equal(metabolite.origin + metabolite.pathname, "https://plantmetwiki.bioinformatics.nl/sparql");
  assert.equal(metabolite.searchParams.get("format"), "text/html");
  assert.match(metabolite.searchParams.get("query"), /<https:\/\/identifiers\.org\/inchikey\/STECJAGHUSJQJN-USLFZFAMSA-N> dcterms:isPartOf \?pathway/);
  const taxon = new URL(plantmetwikiTaxonUrl("http://purl.obolibrary.org/obo/NCBITaxon_4076"));
  assert.equal(taxon.origin + taxon.pathname, "https://plantmetwiki.bioinformatics.nl/sparql");
  assert.equal(taxon.searchParams.get("format"), "text/html");
  assert.match(taxon.searchParams.get("query"), /wp:organism <http:\/\/purl\.obolibrary\.org\/obo\/NCBITaxon_4076>/);
});

test("issueUrl opens a new issue of the repository that names the page it was raised from", () => {
  const page = "https://commons-research.github.io/enpkg-plantmetwiki-bridge/#structure=STECJAGHUSJQJN";
  const url = new URL(issueUrl(page));
  assert.equal(url.origin + url.pathname, "https://github.com/commons-research/enpkg-plantmetwiki-bridge/issues/new");
  assert.ok(url.searchParams.get("body").includes(page));
});

test("foundInTaxonUrl opens the found in taxon statements of a Wikidata item", () => {
  assert.equal(foundInTaxonUrl("http://www.wikidata.org/entity/Q337188"), "https://www.wikidata.org/wiki/Q337188#P703");
});

test("curationOf tells what a metabolite needs in Wikidata", () => {
  const amyrin = { inchikey: "XORQOFPOXJLPPB-CQYSPVIFSA-N", smiles: "CC=O" };
  const held = [{ iri: "http://www.wikidata.org/entity/Q27139724", label: "30-hydroxy-11-oxo-beta-amyrin", inchikey: "JCGXIYQLRYPHDG-DQOTWGJISA-N" }];
  assert.equal(curationOf({ ...amyrin, wikidata: "http://www.wikidata.org/entity/Q1" }, held), undefined);
  assert.equal(curationOf(amyrin, []), "mint");
  assert.equal(curationOf(amyrin, held), "check");
  assert.equal(curationOf({ inchikey: "KWVISVAMQJWJSZ-GPXMTLFMSA-O", smiles: "C[NH3+]" }, []), "charged");
  assert.equal(curationOf({ inchikey: "KWVISVAMQJWJSZ-GPXMTLFMSA-O", smiles: "C[NH3+]" }, held), "check");
  assert.equal(curationOf({ inchikey: "XORQOFPOXJLPPB-CQYSPVIFSA-N" }, []), "no structure");
});

test("stereoisomersOf gathers the Wikidata items of each skeleton, the oldest item first", () => {
  const found = (item, inchikey, label) => ({ firstBlock: inchikey.slice(0, 14), item: `http://www.wikidata.org/entity/${item}`, inchikey, label });
  const bySkeleton = stereoisomersOf([
    found("Q105124815", "JCGXIYQLRYPHDG-UHFFFAOYSA-N", undefined),
    found("Q27139724", "JCGXIYQLRYPHDG-DQOTWGJISA-N", "30-hydroxy-11-oxo-beta-amyrin"),
    found("Q27139724", "JCGXIYQLRYPHDG-DQOTWGJISA-N", "30-hydroxy-11-oxo-beta-amyrin"),
    found("Q385858", "CJDRUOGAGYHKKD-HEFSZTOGSA-N", "ajmaline"),
  ]);
  assert.deepEqual(bySkeleton.get("JCGXIYQLRYPHDG"), [
    { iri: "http://www.wikidata.org/entity/Q27139724", label: "30-hydroxy-11-oxo-beta-amyrin", inchikey: "JCGXIYQLRYPHDG-DQOTWGJISA-N" },
    { iri: "http://www.wikidata.org/entity/Q105124815", label: "Q105124815", inchikey: "JCGXIYQLRYPHDG-UHFFFAOYSA-N" },
  ]);
  assert.equal(bySkeleton.get("CJDRUOGAGYHKKD").length, 1);
  assert.equal(bySkeleton.has("STECJAGHUSJQJN"), false);
});

test("curationList puts the metabolites annotated in a plant first, with those plants", () => {
  const missing = (overrides) => ({ name: "ajmaline", inchikey: "CJDRUOGAGYHKKD-GXTMWHCLSA-N", smiles: "CCN", firstBlock: "CJDRUOGAGYHKKD", annotatedInTaxa: 9, ...overrides });
  const observed = (firstBlock, taxon, taxonName) => ({ firstBlock, taxon, taxonName });
  const list = curationList(
    [
      missing({ name: "zeta compound", inchikey: "ZZZZZZZZZZZZZZ-UHFFFAOYSA-N", firstBlock: "ZZZZZZZZZZZZZZ", annotatedInTaxa: 0 }),
      missing({}),
      missing({ name: "solasodine", inchikey: "KWVISVAMQJWJSZ-GPXMTLFMSA-O", firstBlock: "KWVISVAMQJWJSZ", annotatedInTaxa: 12 }),
      missing({ name: "alpha compound", inchikey: "AAAAAAAAAAAAAA-UHFFFAOYSA-N", firstBlock: "AAAAAAAAAAAAAA", annotatedInTaxa: 0 }),
    ],
    [
      observed("KWVISVAMQJWJSZ", "t/melongena", "Solanum melongena"),
      observed("KWVISVAMQJWJSZ", "t/melongena", "Solanum melongena"),
      observed("KWVISVAMQJWJSZ", "t/americanum", "Solanum americanum"),
      observed("CJDRUOGAGYHKKD", "t/rauvolfia", "Rauvolfia vomitoria"),
      observed("STECJAGHUSJQJN", "t/datura", "Datura stramonium"),
    ],
    new Map([["CJDRUOGAGYHKKD", [{ iri: "http://www.wikidata.org/entity/Q385858", label: "ajmaline", inchikey: "CJDRUOGAGYHKKD-HEFSZTOGSA-N" }]]]),
  );
  assert.deepEqual(
    list.map((entry) => [entry.name, entry.state, entry.plants.map((plant) => plant.name), entry.stereoisomers.map((item) => item.label)]),
    [
      ["solasodine", "charged", ["Solanum americanum", "Solanum melongena"], []],
      ["ajmaline", "check", ["Rauvolfia vomitoria"], ["ajmaline"]],
      ["alpha compound", "mint", [], []],
      ["zeta compound", "mint", [], []],
    ],
  );
});

test("lotusCurationUrl queues one compound on the curation page of the LOTUS Explorer and leaves the run to the curator", () => {
  const smiles = "C[C@]1([C@H](CC[C@@]2(C)1)O)C=O";
  const url = new URL(lotusCurationUrl({ name: "30-oxo-β-amyrin", smiles }));
  assert.equal(url.origin + url.pathname, "https://lotus-initiative.github.io/lotus-explore-rs/curation");
  assert.equal(url.searchParams.has("curation_run"), false);
  assert.deepEqual(JSON.parse(url.searchParams.get("curation_rows")), [{ name: "30-oxo-β-amyrin", smiles, taxon: null, doi: null }]);
});

test("wikidataSkeletonUrl searches Wikidata for the items sharing a first InChIKey block", () => {
  const url = new URL(wikidataSkeletonUrl("CJDRUOGAGYHKKD"));
  assert.equal(url.origin + url.pathname, "https://www.wikidata.org/w/index.php");
  assert.equal(url.searchParams.get("search"), "CJDRUOGAGYHKKD");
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

test("mirror links carry the spectrum and its reference to the GNPS2 spectrum resolver", () => {
  const reference = "mzspec:MASSBANK::accession:MSBNK-ACES_SU-AS000770";
  const page = new URL(mirrorPageUrl(USI, reference));
  assert.equal(page.origin + page.pathname, "https://metabolomics-usi.gnps2.org/dashinterface/");
  assert.equal(page.searchParams.get("usi2"), reference);
});

test("a MassBank reference is read from the record its USI names", () => {
  assert.equal(massbankRecordUrl("mzspec:MASSBANK::accession:MSBNK-ACES_SU-AS000770"), "https://massbank.eu/MassBank-api/records/MSBNK-ACES_SU-AS000770");
  const record = { accession: "MSBNK-A", peak: { peak: { values: [{ id: 1, mz: 138.0913, intensity: 177, rel: 500 }, { id: 2, mz: 304.154, intensity: 354, rel: 999 }] } } };
  assert.deepEqual(massbankPeaks(record), [[138.0913, 177], [304.154, 354]]);
});

test("spectrumDrawing scales each stick to the base peak along an m/z axis starting at zero", () => {
  const drawing = spectrumDrawing({ peaks: [[100, 50], [200, 100], [400, 25]], precursorMz: 400 });
  const { plot } = drawing;
  assert.equal(drawing.height, plot.bottom + drawing.margin.bottom);
  assert.equal(drawing.axis, plot.bottom);
  assert.deepEqual(
    drawing.sticks.map((stick) => [stick.mz, stick.matched, Math.round(((stick.x - plot.left) / (plot.right - plot.left)) * 1000), Math.round(((drawing.axis - stick.tip) / (plot.bottom - plot.top)) * 100)]),
    [
      [100, false, 238, 50],
      [200, false, 476, 100],
      [400, false, 952, 25],
    ],
  );
  assert.deepEqual(drawing.ticks.map((tick) => tick.label), ["0", "100", "200", "300", "400"]);
});

test("spectrumDrawing mirrors the reference below the axis and marks the shared fragments", () => {
  const drawing = spectrumDrawing({
    peaks: [[138.0913, 100], [156.1019, 50], [290.2, 80], [304.1539, 80]],
    referencePeaks: [[138.05, 999], [156.3, 400], [290.25, 300], [304.154, 500]],
    precursorMz: 304.154,
  });
  const half = drawing.axis - drawing.plot.top;
  assert.equal(drawing.plot.bottom - drawing.axis, half);
  assert.deepEqual(
    drawing.sticks.map((stick) => [stick.mz, stick.reference, stick.matched, Math.round(((stick.tip - drawing.axis) / half) * 100)]),
    [
      [138.0913, false, true, -100],
      [156.1019, false, false, -50],
      [290.2, false, false, -80],
      [304.1539, false, false, -80],
      [138.05, true, true, 100],
      [156.3, true, false, 40],
      [290.25, true, false, 30],
      [304.154, true, false, 50],
    ],
  );
});

test("spectrumDrawing labels the most intense fragments of each spectrum with their m/z", () => {
  const peaks = [[50, 1], [60, 90], [70, 2], [80, 100], [90, 3], [100, 80], [110, 4], [120, 70], [130, 60], [140, 5]];
  const drawing = spectrumDrawing({ peaks, referencePeaks: [[80.01, 10]], precursorMz: 300 });
  assert.deepEqual(
    drawing.sticks.filter((stick) => stick.label).map((stick) => [stick.reference, stick.label]),
    [
      [false, "60.0000"],
      [false, "80.0000"],
      [false, "100.0000"],
      [false, "120.0000"],
      [false, "130.0000"],
      [true, "80.0100"],
    ],
  );
});

test("featuresOf gives each feature its annotations with their scores and its reference, sorted by sample then mass", () => {
  const feature = (overrides) => ({ feature: "f/1", usi: USI, fileUsi: "mzspec:X:file", ionization: "pos", precursorMz: 304.15, retentionTime: 1.01, sample: "VGF151_E05", organ: "leaves", ...overrides });
  const features = featuresOf(
    [feature({ feature: "f/2", precursorMz: 326.13, organ: undefined }), feature({}), feature({ feature: "f/3", sample: "VGF100_A01" })],
    [
      { annotation: "a/sirius/1", feature: "f/1", tool: "SIRIUS", candidates: 1, adduct: "[M+H]+", siriusScore: 84.98032, zodiacScore: 0.99547, cosmicScore: 0.91419 },
      { annotation: "a/isdb/1", feature: "f/1", tool: "ISDB", candidates: 3, adduct: "[M+H]+", spectralScore: 0.68690795, taxonomicScore: 8, consistencyScore: 3, finalScore: 12.2476 },
      { annotation: "a/isdb/1", feature: "f/1", tool: "ISDB", candidates: 3, adduct: "[2M+H]+", spectralScore: 0.68690795, taxonomicScore: 8, consistencyScore: 3, finalScore: 12.2476 },
      { annotation: "a/isdb/2", feature: "f/2", tool: "ISDB", candidates: 1, spectralScore: 0, taxonomicScore: 8, consistencyScore: 3, finalScore: 9.5 },
    ],
    [{ feature: "f/1", reference: "https://massbank.eu/MassBank/RecordDisplay?id=MSBNK-A", referenceUsi: "mzspec:MASSBANK::accession:MSBNK-A", referenceTitle: "Scopolamine; LC-ESI-QFT", cosine: 0.8312, matchedPeaks: 7 }],
  );
  assert.deepEqual(
    features.map((item) => [item.iri, item.sample, item.organ ?? null, item.annotations.map((annotation) => annotation.tool), item.reference?.cosine ?? null]),
    [
      ["f/3", "VGF100_A01", "leaves", [], null],
      ["f/1", "VGF151_E05", "leaves", ["ISDB", "SIRIUS"], 0.8312],
      ["f/2", "VGF151_E05", null, ["ISDB"], null],
    ],
  );
  assert.deepEqual(features[1].annotations, [
    {
      tool: "ISDB",
      adducts: ["[2M+H]+", "[M+H]+"],
      candidates: 3,
      scores: [
        { label: "spectral", value: "0.69" },
        { label: "taxonomic", value: "8" },
        { label: "consistency", value: "3" },
        { label: "final", value: "12.2" },
      ],
    },
    {
      tool: "SIRIUS",
      adducts: ["[M+H]+"],
      candidates: 1,
      scores: [
        { label: "COSMIC", value: "0.91" },
        { label: "ZODIAC", value: "1.00" },
        { label: "SIRIUS", value: "85.0" },
      ],
    },
  ]);
  assert.equal(features[1].reference.title, "Scopolamine; LC-ESI-QFT");
  assert.equal(features[2].annotations[0].scores[0].value, "0.00");
});

test("compoundOf gathers the names of a structure and the pathways holding it", () => {
  const found = (overrides) => ({
    name: "scopolamine",
    inchikey: "STECJAGHUSJQJN-USLFZFAMSA-N",
    smiles: "C",
    wikidata: "http://www.wikidata.org/entity/Q337188",
    wikidataMatch: "exact",
    pathway: "p/tropane",
    pathwayTitle: "tropane alkaloids biosynthesis",
    plantmetwikiName: "Datura stramonium",
    plantmetwikiTaxon: "t/4076",
    annotatedInTaxa: 3,
    ...overrides,
  });
  const compound = compoundOf([
    found({ pathway: "p/super", pathwayTitle: "superpathway of scopolamine biosynthesis", plantmetwikiName: "Hyoscyamus niger", plantmetwikiTaxon: "t/4079" }),
    found({}),
    found({ plantmetwikiName: "Atropa belladonna", plantmetwikiTaxon: "t/33113" }),
    found({ name: "(-)-scopolamine", inchikey: "STECJAGHUSJQJN-FWXGHANASA-N", smiles: undefined, wikidata: undefined, wikidataMatch: undefined }),
  ]);
  assert.equal(compound.smiles, "C");
  assert.equal(compound.annotatedInTaxa, 3);
  assert.deepEqual(
    compound.metabolites.map((metabolite) => [metabolite.name, metabolite.inchikey, metabolite.wikidata ?? null, metabolite.smiles ?? null]),
    [
      ["(-)-scopolamine", "STECJAGHUSJQJN-FWXGHANASA-N", null, null],
      ["scopolamine", "STECJAGHUSJQJN-USLFZFAMSA-N", "http://www.wikidata.org/entity/Q337188", "C"],
    ],
  );
  assert.deepEqual(
    compound.pathways.map((pathway) => [pathway.title, pathway.recordedFor.map((taxon) => taxon.name)]),
    [
      ["superpathway of scopolamine biosynthesis", ["Hyoscyamus niger"]],
      ["tropane alkaloids biosynthesis", ["Atropa belladonna", "Datura stramonium"]],
    ],
  );
  assert.equal(compoundOf([]), undefined);
});

test("pageOf gives the dashboard page of a taxon or a structure of the graph", () => {
  const base = "https://commons-research.github.io/enpkg-plantmetwiki-bridge/";
  assert.equal(pageOf(`${base}taxon/datura-stramonium`), "#taxon=datura-stramonium");
  assert.equal(pageOf(`${base}structure/STECJAGHUSJQJN`), "#structure=STECJAGHUSJQJN");
  assert.equal(pageOf(`${base}observation/datura-stramonium/STECJAGHUSJQJN`), undefined);
  assert.equal(pageOf("http://www.wikidata.org/entity/Q337188"), undefined);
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

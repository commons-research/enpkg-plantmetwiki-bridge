/**
 * Shaping of query rows for the dashboard. No DOM and no network here.
 * A structure is the first block of an InChIKey, so stereoisomers share one card.
 * A match of level `genus` carries pathways of another species of the genus, a hypothesis.
 */

export const BASE = "https://commons-research.github.io/enpkg-plantmetwiki-bridge/";
const DEPICTION_ENDPOINT = "https://api.naturalproducts.net/latest/depict/2D";
const SCORES = {
  ISDB: [
    ["spectral", "spectralScore", 2],
    ["taxonomic", "taxonomicScore", 0],
    ["consistency", "consistencyScore", 0],
    ["final", "finalScore", 1],
  ],
  SIRIUS: [
    ["COSMIC", "cosmicScore", 2],
    ["ZODIAC", "zodiacScore", 2],
    ["SIRIUS", "siriusScore", 1],
  ],
};
const SPECTRUM_RESOLVER = "https://metabolomics-usi.gnps2.org";
const MASSBANK_RECORDS = "https://massbank.eu/MassBank-api/records";
const FRAGMENT_TOLERANCE = 0.1;
const PRECURSOR_WINDOW = 17;
const LABELLED_FRAGMENTS = 5;
const SPECTRUM_WIDTH = 720;
const SPECTRUM_HEIGHT = 170;
const LCMS_DASHBOARD = "https://dashboard.gnps2.org/";
const PUBMED_NUMBER = /PMID (\d+)/g;
const SPREAD_CEILINGS = [Infinity, 500, 200, 100, 50, 20, 10, 5, 2, 1];
const REPOSITORY = "https://github.com/commons-research/enpkg-plantmetwiki-bridge";
const ENPKG_RESOURCE = "https://enpkg.commons-lab.org/graphdb/resource";
const ENPKG_NAMESPACE = "https://enpkg.commons-lab.org/kg/";
const LOTUS_CURATION = "https://lotus-initiative.github.io/lotus-explore-rs/curation";
const PLANTMETWIKI_ENDPOINT = "https://plantmetwiki.bioinformatics.nl/sparql";
const PLANTMETWIKI_PREFIXES = `PREFIX wp: <http://vocabularies.wikipathways.org/wp#>
PREFIX dcterms: <http://purl.org/dc/terms/>
PREFIX dc: <http://purl.org/dc/elements/1.1/>
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
`;

/** URL of the 2D drawing of a SMILES, served as SVG by the naturalproducts.net cheminformatics API. */
export function depictionUrl(smiles, size) {
  const parameters = new URLSearchParams({ smiles, toolkit: "cdk", width: size, height: size });
  return `${DEPICTION_ENDPOINT}?${parameters}`;
}

/** URL of the interactive GNPS2 page of the spectrum of a USI. */
export function spectrumPageUrl(usi) {
  return `${SPECTRUM_RESOLVER}/dashinterface/?${new URLSearchParams({ usi1: usi })}`;
}

/** URL of the MassBank record a reference USI names, as JSON that a web page may read. */
export function massbankRecordUrl(referenceUsi) {
  return `${MASSBANK_RECORDS}/${encodeURIComponent(referenceUsi.split("accession:").pop())}`;
}

/** The peaks of a MassBank record, as pairs of m/z and intensity. */
export function massbankPeaks(record) {
  return record.peak.peak.values.map((peak) => [peak.mz, peak.intensity]);
}

/**
 * Where to draw a fragmentation spectrum, in the units of an SVG `width` wide and `height`
 * high. Each stick stands at `x` from the `axis` to its `tip`, scaled to the base peak of
 * its own spectrum, along an m/z axis starting at zero. With `referencePeaks`, the reference
 * hangs below the axis as a mirror plot. A stick is `matched` when the other spectrum has a
 * fragment within 0.1 m/z, both lying more than 17 m/z below `precursorMz`, which is the rule
 * of the cosine. The most intense fragments of each spectrum carry their m/z as `label`.
 */
export function spectrumDrawing({ peaks, referencePeaks, precursorMz }) {
  const mirrored = referencePeaks !== undefined;
  const margin = { top: 18, right: 14, bottom: mirrored ? 44 : 30, left: 14 };
  const plot = { left: margin.left, right: SPECTRUM_WIDTH - margin.right, top: margin.top, bottom: margin.top + SPECTRUM_HEIGHT * (mirrored ? 2 : 1) };
  const axis = mirrored ? (plot.top + plot.bottom) / 2 : plot.bottom;
  const everyPeak = [...peaks, ...(referencePeaks ?? [])];
  const maximumMz = Math.max(precursorMz, ...everyPeak.map(([mz]) => mz)) * 1.05;
  const step = maximumMz <= 250 ? 50 : maximumMz <= 1200 ? 100 : 200;
  const across = (mz) => plot.left + (mz / maximumMz) * (plot.right - plot.left);
  const comparable = (mz) => mz < precursorMz - PRECURSOR_WINDOW;
  const shared = (mz, others) => comparable(mz) && others.some(([other]) => comparable(other) && Math.abs(other - mz) <= FRAGMENT_TOLERANCE);
  const sticksOf = (own, others, direction) => {
    const base = Math.max(...own.map(([, intensity]) => intensity));
    const labelled = new Set([...own].sort((left, right) => right[1] - left[1]).slice(0, LABELLED_FRAGMENTS));
    return own.map((peak) => ({
      mz: peak[0],
      percent: (100 * peak[1]) / base,
      x: across(peak[0]),
      tip: axis + direction * (peak[1] / base) * SPECTRUM_HEIGHT,
      reference: direction > 0,
      matched: shared(peak[0], others),
      label: labelled.has(peak) ? peak[0].toFixed(4) : undefined,
    }));
  };
  return {
    width: SPECTRUM_WIDTH,
    height: plot.bottom + margin.bottom,
    margin,
    plot,
    axis,
    ticks: Array.from({ length: Math.floor(maximumMz / step) + 1 }, (_, index) => ({ x: across(index * step), label: String(index * step) })),
    sticks: [...sticksOf(peaks, referencePeaks ?? [], -1), ...(mirrored ? sticksOf(referencePeaks, peaks, 1) : [])],
  };
}

/** URL of the interactive GNPS2 page comparing a spectrum with a reference spectrum. */
export function mirrorPageUrl(usi, referenceUsi) {
  return `${SPECTRUM_RESOLVER}/dashinterface/?${new URLSearchParams({ usi1: usi, usi2: referenceUsi })}`;
}

/** Dashboard page of a taxon or structure IRI of the graph, `undefined` for any other IRI. */
export function pageOf(iri) {
  const found = iri.startsWith(BASE) && /^(taxon|structure)\/([^/]+)$/.exec(iri.slice(BASE.length));
  return found ? `#${found[1]}=${found[2]}` : undefined;
}

/**
 * URL of the GNPS2 LC-MS dashboard for the file of a feature, with the extracted ion
 * chromatogram set to the precursor m/z (10 ppm) around the retention time in minutes.
 */
export function lcmsDashboardUrl(feature) {
  const parameters = new URLSearchParams({
    usi: feature.fileUsi,
    xic_mz: feature.precursorMz.toFixed(4),
    xic_ppm_tolerance: 10,
    xic_tolerance_unit: "ppm",
    xic_rt_window: feature.retentionTime.toFixed(2),
  });
  return `${LCMS_DASHBOARD}?${parameters}`;
}

/**
 * Gather the taxa from their per-level count rows and from the observation rows.
 * Each taxon gets a `species` and a `genus` entry when it has matches of that level, with
 * `pathways`, `structures` and `annotatedStructures`. A structure counts as annotated at genus
 * level only when no same-species pathway of the taxon holds it. Taxa with a same-species
 * match come first.
 */
export function taxaOf(countRows, observationRows) {
  const taxa = new Map();
  for (const row of countRows) {
    if (!taxa.has(row.taxon)) {
      taxa.set(row.taxon, { iri: row.taxon, name: row.name, wikidata: row.wikidata, annotatedFeatures: row.annotatedFeatures });
    }
    taxa.get(row.taxon)[row.level] = { pathways: row.pathways, structures: row.structures, annotatedStructures: 0 };
  }
  const annotatedBlocks = new Map();
  for (const row of observationRows) {
    const key = `${row.taxon}\n${row.level}`;
    if (!annotatedBlocks.has(key)) annotatedBlocks.set(key, new Set());
    annotatedBlocks.get(key).add(row.firstBlock);
  }
  for (const taxon of taxa.values()) {
    const sameSpecies = annotatedBlocks.get(`${taxon.iri}\nspecies`) ?? new Set();
    const sameGenus = annotatedBlocks.get(`${taxon.iri}\ngenus`) ?? new Set();
    if (taxon.species) taxon.species.annotatedStructures = sameSpecies.size;
    if (taxon.genus) taxon.genus.annotatedStructures = [...sameGenus].filter((block) => !sameSpecies.has(block)).length;
  }
  const annotated = (taxon, level) => taxon[level]?.annotatedStructures ?? 0;
  return [...taxa.values()].sort(
    (left, right) =>
      Boolean(right.species) - Boolean(left.species) ||
      annotated(right, "species") - annotated(left, "species") ||
      annotated(right, "genus") - annotated(left, "genus") ||
      left.name.localeCompare(right.name),
  );
}

/**
 * The lines of evidence for a structure in a taxon, in a fixed order, and how many are met.
 * A pathway of the same species (`level` `species`), a report of the structure in the taxon
 * in Wikidata (`reported`), and features annotated in ENPKG extracts of the taxon (`features`).
 */
export function evidenceOf({ level, reported, features }) {
  const lines = [
    level === "species"
      ? { met: true, text: "Pathway recorded for this species in PlantMetWiki" }
      : { met: false, text: "Pathway recorded for another species of the genus only" },
    reported
      ? { met: true, text: "Reported in this taxon in the literature, according to Wikidata" }
      : { met: false, text: "No report in this taxon in Wikidata" },
    features > 0
      ? { met: true, text: "Annotated in an ENPKG extract of this taxon" }
      : { met: false, text: "Not annotated in the ENPKG extracts of this taxon" },
  ];
  return { stars: lines.filter((line) => line.met).length, lines };
}

/** Number of positions of the slider that hides widespread structures. */
export const SPREAD_POSITIONS = SPREAD_CEILINGS.length;

/**
 * The most ENPKG plants a structure may be annotated in to stay shown, for a slider position.
 * The first position hides nothing and each further one tightens the ceiling.
 */
export function spreadCeiling(position) {
  return SPREAD_CEILINGS[position];
}

/** What a ceiling keeps, in plain words, `allPlants` being the number of ENPKG plants with annotations. */
export function spreadCaption(ceiling, allPlants) {
  const all = allPlants.toLocaleString("en-US");
  if (ceiling === Infinity) return `All structures are shown, however many of the ${all} ENPKG plants they are annotated in.`;
  const plants = ceiling === 1 ? "a single one" : `${ceiling} or fewer`;
  return `Only structures annotated in ${plants} of the ${all} ENPKG plants are shown.`;
}

/** URL of the page of the ENPKG workbench on a structure, the node its annotations point to. */
export function enpkgStructureUrl(firstBlock) {
  return `${ENPKG_RESOURCE}?${new URLSearchParams({ repositoryId: "ENPKG", uri: ENPKG_NAMESPACE + firstBlock })}`;
}

/** URL of the page of the ENPKG workbench listing what points to the Wikidata item of a taxon, its raw materials. */
export function enpkgTaxonUrl(wikidata) {
  return `${ENPKG_RESOURCE}?${new URLSearchParams({ repositoryId: "ENPKG", uri: wikidata, role: "object" })}`;
}

/** URL asking the PlantMetWiki endpoint, as a web page, for the pathways of a metabolite and the taxa they are recorded for. */
export function plantmetwikiMetaboliteUrl(inchikey) {
  return plantmetwikiResults(`SELECT DISTINCT ?pathway ?title ?recordedFor
WHERE {
  <https://identifiers.org/inchikey/${inchikey}> dcterms:isPartOf ?pathway .
  ?pathway a wp:Pathway ;
           dc:title ?title .
  OPTIONAL {
    ?node dcterms:isPartOf ?pathway ;
          wp:organism ?taxon .
    GRAPH <http://rdf-plantmetwiki.bioinformatics.nl/graph/ncbitaxon> { ?taxon rdfs:label ?recordedFor }
  }
}
ORDER BY ?title ?recordedFor`);
}

/** URL asking the PlantMetWiki endpoint, as a web page, for the pathways recorded for a taxon, given by its NCBITaxon IRI. */
export function plantmetwikiTaxonUrl(taxon) {
  return plantmetwikiResults(`SELECT DISTINCT ?pathway ?title
WHERE {
  ?node wp:organism <${taxon}> ;
        dcterms:isPartOf ?pathway .
  ?pathway a wp:Pathway ;
           dc:title ?title .
}
ORDER BY ?title`);
}

function plantmetwikiResults(query) {
  return `${PLANTMETWIKI_ENDPOINT}?${new URLSearchParams({ query: PLANTMETWIKI_PREFIXES + query, format: "text/html" })}`;
}

/** URL of a new issue of the repository, its text starting with the page the reader was on. */
export function issueUrl(pageUrl) {
  const body = `Page: ${pageUrl}\n\nWhat I expected:\n\nWhat I see:\n`;
  return `${REPOSITORY}/issues/new?${new URLSearchParams({ body })}`;
}

/** URL of the found in taxon statements (P703) of a Wikidata item, each with its references. */
export function foundInTaxonUrl(item) {
  return `https://www.wikidata.org/wiki/${item.split("/").pop()}#P703`;
}

/**
 * The Wikidata items sharing the skeleton of a metabolite Wikidata does not hold under its own
 * InChIKey, by first InChIKey block. Rows carry `firstBlock`, `item`, `inchikey` and optionally
 * `label`. An item without a label is named by its number. The oldest item comes first.
 */
export function stereoisomersOf(rows) {
  const number = (iri) => Number(iri.split("Q").pop());
  const bySkeleton = new Map();
  for (const row of rows) {
    if (!bySkeleton.has(row.firstBlock)) bySkeleton.set(row.firstBlock, new Map());
    bySkeleton.get(row.firstBlock).set(row.item, { iri: row.item, label: row.label || row.item.split("/").pop(), inchikey: row.inchikey });
  }
  return new Map(
    [...bySkeleton].map(([firstBlock, items]) => [firstBlock, [...items.values()].sort((left, right) => number(left.iri) - number(right.iri))]),
  );
}

/**
 * What a metabolite needs in Wikidata, `undefined` when Wikidata holds it. `check` when
 * Wikidata holds items of the same skeleton, the `stereoisomers`, one of which may be this
 * compound drawn with another stereochemistry. Otherwise `charged` when its InChIKey records
 * an added or removed proton, so that the neutral compound is the one to mint, `no structure`
 * when PlantMetWiki records no SMILES to hand over, and `mint` when the structure can go to
 * the LOTUS Explorer as it is.
 */
export function curationOf({ wikidata, inchikey, smiles }, stereoisomers) {
  if (wikidata) return undefined;
  if (stereoisomers.length > 0) return "check";
  if (!inchikey.endsWith("N")) return "charged";
  return smiles ? "mint" : "no structure";
}

/**
 * The metabolites Wikidata does not hold, each with the `stereoisomers` of its skeleton, its
 * `state` from `curationOf` and the `plants` it is annotated in. Rows carry `name`, `inchikey`,
 * `firstBlock`, `annotatedInTaxa` and optionally `smiles`. Observation rows carry `firstBlock`,
 * `taxon` and `taxonName`. `stereoisomers` comes from `stereoisomersOf`.
 * The metabolites annotated in the most plants come first, then the names in order.
 */
export function curationList(rows, observationRows, stereoisomers) {
  const plants = new Map();
  for (const row of observationRows) {
    if (!plants.has(row.firstBlock)) plants.set(row.firstBlock, new Map());
    plants.get(row.firstBlock).set(row.taxon, { iri: row.taxon, name: row.taxonName });
  }
  return rows
    .map((row) => ({
      ...row,
      stereoisomers: stereoisomers.get(row.firstBlock) ?? [],
      state: curationOf(row, stereoisomers.get(row.firstBlock) ?? []),
      plants: [...(plants.get(row.firstBlock)?.values() ?? [])].sort((left, right) => left.name.localeCompare(right.name)),
    }))
    .sort((left, right) => right.plants.length - left.plants.length || left.name.localeCompare(right.name));
}

/**
 * URL queuing one compound on the curation page of the LOTUS Explorer. Once the curator runs
 * it there, the Explorer looks the compound up in Wikidata by the InChIKey of the SMILES and
 * writes the QuickStatements creating it when it is absent. The curator then submits them.
 */
export function lotusCurationUrl({ name, smiles }) {
  const rows = JSON.stringify([{ name, smiles, taxon: null, doi: null }]);
  return `${LOTUS_CURATION}?${new URLSearchParams({ lang: "en", curation_rows: rows })}`;
}

/** URL of the Wikidata search for the items sharing a first InChIKey block, the other stereoisomers. */
export function wikidataSkeletonUrl(firstBlock) {
  return `https://www.wikidata.org/w/index.php?${new URLSearchParams({ search: firstBlock })}`;
}

/**
 * Group the rows of one taxon by match, then pathway, then structure.
 * Rows carry `match`, `level`, `plantmetwikiName`, `plantmetwikiTaxon`, `pathway`, `pathwayTitle`,
 * `name`, `firstBlock`, and optionally `smiles`, `wikidata`, `wikidataMatch`, `features`,
 * `report` and `annotatedInTaxa`. A structure is of level `species` as soon as one same-species
 * pathway of the taxon holds it, in whichever match it is listed.
 * The same-species match comes first, pathways are sorted by title, annotated structures lead.
 */
export function matchesOf(rows) {
  const ownBlocks = new Set(rows.filter((row) => row.level === "species").map((row) => row.firstBlock));
  const withLevel = (structure) => ({ ...structure, level: ownBlocks.has(structure.firstBlock) ? "species" : "genus" });
  const matches = new Map();
  for (const row of rows) {
    if (!matches.has(row.match)) {
      matches.set(row.match, {
        iri: row.match,
        level: row.level,
        plantmetwikiName: row.plantmetwikiName,
        plantmetwikiTaxon: row.plantmetwikiTaxon,
        pathways: new Map(),
      });
    }
    const pathways = matches.get(row.match).pathways;
    if (!pathways.has(row.pathway)) {
      pathways.set(row.pathway, { iri: row.pathway, title: row.pathwayTitle, structures: new Map() });
    }
    mergeStructure(pathways.get(row.pathway).structures, row);
  }
  return [...matches.values()]
    .map((match) => ({
      ...match,
      pathways: [...match.pathways.values()]
        .map((pathway) => ({ ...pathway, structures: sortedStructures(pathway.structures).map(withLevel) }))
        .sort((left, right) => left.title.localeCompare(right.title)),
    }))
    .sort((left, right) => speciesFirst(left, right) || left.plantmetwikiName.localeCompare(right.plantmetwikiName));
}

/**
 * Group observation rows by structure, each with the taxa it was annotated in.
 * Rows carry `firstBlock`, `name`, `smiles`, `taxon`, `taxonName`, `features`, `level`,
 * and optionally `wikidata`, `wikidataMatch`, `report` and `annotatedInTaxa`. For a taxon the
 * level is `species` as soon as one same-species pathway holds the structure, and `reported`
 * tells that Wikidata states the structure as found in it. Structures found in the same species
 * come first, by their feature count there, and within a structure the same-species taxa lead.
 */
export function annotatedGallery(rows) {
  const structures = new Map();
  const taxa = new Map();
  for (const row of rows) {
    mergeStructure(structures, { ...row, features: 0 });
    if (!taxa.has(row.firstBlock)) taxa.set(row.firstBlock, new Map());
    const known = taxa.get(row.firstBlock).get(row.taxon);
    const level = known?.level === "species" ? "species" : row.level;
    taxa.get(row.firstBlock).set(row.taxon, {
      iri: row.taxon,
      name: row.taxonName,
      features: row.features,
      level,
      reported: Boolean(known?.reported || row.report),
    });
  }
  return [...structures.values()]
    .map((structure) => {
      const structureTaxa = [...taxa.get(structure.firstBlock).values()].sort(
        (left, right) =>
          speciesFirst(left, right) || right.features - left.features || left.name.localeCompare(right.name),
      );
      const sameSpecies = structureTaxa.filter((taxon) => taxon.level === "species");
      return {
        ...withSortedMetabolites(structure),
        features: structureTaxa.reduce((total, taxon) => total + taxon.features, 0),
        sameSpeciesFeatures: sameSpecies.reduce((total, taxon) => total + taxon.features, 0),
        level: sameSpecies.length > 0 ? "species" : "genus",
        taxa: structureTaxa,
      };
    })
    .sort(
      (left, right) =>
        speciesFirst(left, right) ||
        right.sameSpeciesFeatures - left.sameSpeciesFeatures ||
        byFeaturesThenName(left, right),
    );
}

/**
 * What the gallery shows of the structures of `annotatedGallery`. Without `hypotheses` the
 * genus-level taxa are dropped, and a structure left with no taxon goes. A structure annotated
 * in more than `mostTaxa` ENPKG plants goes too. Each structure gets `best`, its taxon with the
 * most lines of evidence and that evidence. The best supported structures come first.
 */
export function galleryView(gallery, { hypotheses, mostTaxa }) {
  return gallery
    .filter((structure) => structure.annotatedInTaxa <= mostTaxa)
    .map((structure) => ({ ...structure, taxa: structure.taxa.filter((taxon) => hypotheses || taxon.level === "species") }))
    .filter((structure) => structure.taxa.length > 0)
    .map((structure) => ({
      ...structure,
      best: structure.taxa
        .map((taxon) => ({ taxon, evidence: evidenceOf(taxon) }))
        .reduce((best, candidate) => (candidate.evidence.stars > best.evidence.stars ? candidate : best)),
    }))
    .sort((left, right) => right.best.evidence.stars - left.best.evidence.stars);
}

/**
 * Gather the features of one observation, sorted by sample, then precursor m/z.
 * Each feature gets its `annotations`, one per tool with the adducts, the number of tied
 * candidates and the formatted scores, and its `reference` when a comparison row names one.
 */
export function featuresOf(featureRows, annotationRows, comparisonRows) {
  const features = new Map();
  for (const { feature, ...rest } of featureRows) {
    features.set(feature, { iri: feature, ...rest, annotations: new Map(), reference: undefined });
  }
  for (const row of annotationRows) {
    const annotations = features.get(row.feature)?.annotations;
    if (!annotations) continue;
    if (!annotations.has(row.annotation)) {
      annotations.set(row.annotation, {
        tool: row.tool,
        adducts: new Set(),
        candidates: row.candidates,
        scores: SCORES[row.tool]
          .filter(([, column]) => row[column] !== undefined)
          .map(([label, column, digits]) => ({ label, value: row[column].toFixed(digits) })),
      });
    }
    if (row.adduct) annotations.get(row.annotation).adducts.add(row.adduct);
  }
  for (const row of comparisonRows) {
    const feature = features.get(row.feature);
    if (!feature) continue;
    feature.reference = {
      usi: row.referenceUsi,
      page: row.reference,
      title: row.referenceTitle,
      cosine: row.cosine,
      matchedPeaks: row.matchedPeaks,
    };
  }
  return [...features.values()]
    .map((feature) => ({
      ...feature,
      annotations: [...feature.annotations.values()]
        .map((annotation) => ({ ...annotation, adducts: [...annotation.adducts].sort() }))
        .sort((left, right) => left.tool.localeCompare(right.tool)),
    }))
    .sort((left, right) => left.sample.localeCompare(right.sample) || left.precursorMz - right.precursorMz);
}

/**
 * Gather what the graph holds on one structure from rows carrying `name`, `inchikey`,
 * `pathway`, `pathwayTitle`, `plantmetwikiName`, `plantmetwikiTaxon`, `annotatedInTaxa`, and
 * optionally `smiles`, `wikidata` and `wikidataMatch`. Each metabolite keeps its own SMILES.
 * Returns `undefined` when there is no row.
 */
export function compoundOf(rows) {
  if (rows.length === 0) return undefined;
  const metabolites = new Map();
  const pathways = new Map();
  let smiles;
  for (const row of rows) {
    metabolites.set(row.inchikey, {
      name: row.name,
      inchikey: row.inchikey,
      smiles: row.smiles || undefined,
      wikidata: row.wikidata,
      wikidataMatch: row.wikidataMatch,
    });
    smiles ??= row.smiles || undefined;
    if (!pathways.has(row.pathway)) pathways.set(row.pathway, { iri: row.pathway, title: row.pathwayTitle, recordedFor: new Map() });
    pathways.get(row.pathway).recordedFor.set(row.plantmetwikiTaxon, { iri: row.plantmetwikiTaxon, name: row.plantmetwikiName });
  }
  const byName = (left, right) => left.name.localeCompare(right.name);
  return {
    smiles,
    annotatedInTaxa: rows[0].annotatedInTaxa,
    metabolites: [...metabolites.values()].sort(byName),
    pathways: [...pathways.values()]
      .map((pathway) => ({ ...pathway, recordedFor: [...pathway.recordedFor.values()].sort(byName) }))
      .sort((left, right) => left.title.localeCompare(right.title)),
  };
}

/** Split a pathway description into text parts, those naming a PubMed number carrying its link. */
export function descriptionParts(text) {
  const parts = [];
  let position = 0;
  for (const found of text.matchAll(PUBMED_NUMBER)) {
    if (found.index > position) parts.push({ text: text.slice(position, found.index) });
    parts.push({ text: found[0], href: `https://pubmed.ncbi.nlm.nih.gov/${found[1]}/` });
    position = found.index + found[0].length;
  }
  if (position < text.length) parts.push({ text: text.slice(position) });
  return parts;
}

function speciesFirst(left, right) {
  return (left.level === "species" ? 0 : 1) - (right.level === "species" ? 0 : 1);
}

function mergeStructure(structures, row) {
  if (!structures.has(row.firstBlock)) {
    structures.set(row.firstBlock, {
      firstBlock: row.firstBlock,
      smiles: undefined,
      features: 0,
      reported: false,
      annotatedInTaxa: row.annotatedInTaxa ?? 0,
      metabolites: new Map(),
    });
  }
  const structure = structures.get(row.firstBlock);
  structure.reported ||= Boolean(row.report);
  structure.metabolites.set(row.name, { name: row.name, wikidata: row.wikidata, wikidataMatch: row.wikidataMatch });
  structure.smiles ??= row.smiles || undefined;
  structure.features = Math.max(structure.features, row.features ?? 0);
}

function withSortedMetabolites(structure) {
  return {
    ...structure,
    metabolites: [...structure.metabolites.values()].sort((left, right) => left.name.localeCompare(right.name)),
  };
}

function sortedStructures(structures) {
  return [...structures.values()].map(withSortedMetabolites).sort(byFeaturesThenName);
}

function byFeaturesThenName(left, right) {
  return right.features - left.features || left.metabolites[0].name.localeCompare(right.metabolites[0].name);
}

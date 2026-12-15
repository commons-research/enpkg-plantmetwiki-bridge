/**
 * Shaping of query rows for the dashboard. No DOM and no network here.
 * A structure is the first block of an InChIKey, so stereoisomers share one card.
 * A match of level `genus` carries pathways of another species of the genus, a hypothesis.
 */

const DEPICTION_ENDPOINT = "https://api.naturalproducts.net/latest/depict/2D";
const SPECTRUM_RESOLVER = "https://metabolomics-usi.gnps2.org";
const LCMS_DASHBOARD = "https://dashboard.gnps2.org/";
const PUBMED_NUMBER = /PMID (\d+)/g;

/** URL of the 2D drawing of a SMILES, served as SVG by the naturalproducts.net cheminformatics API. */
export function depictionUrl(smiles, size) {
  const parameters = new URLSearchParams({ smiles, toolkit: "cdk", width: size, height: size });
  return `${DEPICTION_ENDPOINT}?${parameters}`;
}

/** URL of the fragmentation spectrum of a USI, drawn as SVG by the GNPS2 spectrum resolver. */
export function spectrumImageUrl(usi) {
  return `${SPECTRUM_RESOLVER}/svg/?${new URLSearchParams({ usi1: usi })}`;
}

/** URL of the interactive GNPS2 page of the spectrum of a USI. */
export function spectrumPageUrl(usi) {
  return `${SPECTRUM_RESOLVER}/dashinterface/?${new URLSearchParams({ usi1: usi })}`;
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
 * Group the rows of one taxon by match, then pathway, then structure.
 * Rows carry `match`, `level`, `plantmetwikiName`, `plantmetwikiTaxon`, `pathway`, `pathwayTitle`,
 * `name`, `firstBlock`, and optionally `smiles`, `wikidata`, `wikidataMatch` and `features`.
 * The same-species match comes first, pathways are sorted by title, annotated structures lead.
 */
export function matchesOf(rows) {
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
        .map((pathway) => ({ ...pathway, structures: sortedStructures(pathway.structures) }))
        .sort((left, right) => left.title.localeCompare(right.title)),
    }))
    .sort((left, right) => speciesFirst(left, right) || left.plantmetwikiName.localeCompare(right.plantmetwikiName));
}

/**
 * Group observation rows by structure, each with the taxa it was annotated in.
 * Rows carry `firstBlock`, `name`, `smiles`, `taxon`, `taxonName`, `features`, `level`,
 * and optionally `wikidata` and `wikidataMatch`. For a taxon the level is `species` as soon as
 * one same-species pathway holds the structure. Structures found in the same species come
 * first, by their feature count there, and within a structure the same-species taxa lead.
 */
export function annotatedGallery(rows) {
  const structures = new Map();
  const taxa = new Map();
  for (const row of rows) {
    mergeStructure(structures, { ...row, features: 0 });
    if (!taxa.has(row.firstBlock)) taxa.set(row.firstBlock, new Map());
    const known = taxa.get(row.firstBlock).get(row.taxon);
    const level = known?.level === "species" ? "species" : row.level;
    taxa.get(row.firstBlock).set(row.taxon, { iri: row.taxon, name: row.taxonName, features: row.features, level });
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
 * Merge the rows of the features of one observation, one row per annotating tool.
 * Features come back sorted by sample, then precursor m/z.
 */
export function featuresOf(rows) {
  const features = new Map();
  for (const row of rows) {
    if (!features.has(row.feature)) {
      const { feature, annotatedBy, ...rest } = row;
      features.set(row.feature, { iri: feature, ...rest, annotatedBy: new Set() });
    }
    features.get(row.feature).annotatedBy.add(row.annotatedBy);
  }
  return [...features.values()]
    .map((feature) => ({ ...feature, annotatedBy: [...feature.annotatedBy].sort() }))
    .sort((left, right) => left.sample.localeCompare(right.sample) || left.precursorMz - right.precursorMz);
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
    structures.set(row.firstBlock, { firstBlock: row.firstBlock, smiles: undefined, features: 0, metabolites: new Map() });
  }
  const structure = structures.get(row.firstBlock);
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

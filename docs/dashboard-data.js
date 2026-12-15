/**
 * Shaping of query rows for the dashboard. No DOM and no network here.
 * A structure is the first block of an InChIKey, so stereoisomers share one card.
 */

const DEPICTION_ENDPOINT = "https://api.naturalproducts.net/latest/depict/2D";

/** URL of the 2D drawing of a SMILES, served as SVG by the naturalproducts.net cheminformatics API. */
export function depictionUrl(smiles, size) {
  const parameters = new URLSearchParams({ smiles, toolkit: "cdk", width: size, height: size });
  return `${DEPICTION_ENDPOINT}?${parameters}`;
}

/**
 * Group the metabolite rows of one taxon by pathway, then by structure.
 * Rows carry `pathway`, `pathwayTitle`, `name`, `firstBlock`, and optionally `smiles` and `features`.
 * Pathways come back sorted by title, structures with the most annotated features first.
 */
export function pathwaysOf(rows) {
  const pathways = new Map();
  for (const row of rows) {
    if (!pathways.has(row.pathway)) {
      pathways.set(row.pathway, { iri: row.pathway, title: row.pathwayTitle, structures: new Map() });
    }
    mergeStructure(pathways.get(row.pathway).structures, row);
  }
  return [...pathways.values()]
    .map((pathway) => ({ ...pathway, structures: sortedStructures(pathway.structures) }))
    .sort((left, right) => left.title.localeCompare(right.title));
}

/**
 * Group observation rows by structure, each with the taxa it was annotated in.
 * Rows carry `firstBlock`, `name`, `smiles`, `taxon`, `taxonName` and `features`.
 * Structures and their taxa come back with the most annotated features first.
 */
export function annotatedGallery(rows) {
  const structures = new Map();
  const taxa = new Map();
  for (const row of rows) {
    mergeStructure(structures, { ...row, features: 0 });
    if (!taxa.has(row.firstBlock)) taxa.set(row.firstBlock, new Map());
    taxa.get(row.firstBlock).set(row.taxon, { iri: row.taxon, name: row.taxonName, features: row.features });
  }
  return [...structures.values()]
    .map((structure) => {
      const structureTaxa = [...taxa.get(structure.firstBlock).values()].sort(
        (left, right) => right.features - left.features || left.name.localeCompare(right.name),
      );
      const features = structureTaxa.reduce((total, taxon) => total + taxon.features, 0);
      return { ...structure, names: [...structure.names].sort(), features, taxa: structureTaxa };
    })
    .sort(byFeaturesThenName);
}

function mergeStructure(structures, row) {
  if (!structures.has(row.firstBlock)) {
    structures.set(row.firstBlock, { firstBlock: row.firstBlock, names: new Set(), smiles: undefined, features: 0 });
  }
  const structure = structures.get(row.firstBlock);
  structure.names.add(row.name);
  structure.smiles ??= row.smiles || undefined;
  structure.features = Math.max(structure.features, row.features ?? 0);
}

function sortedStructures(structures) {
  return [...structures.values()]
    .map((structure) => ({ ...structure, names: [...structure.names].sort() }))
    .sort(byFeaturesThenName);
}

function byFeaturesThenName(left, right) {
  return right.features - left.features || left.names[0].localeCompare(right.names[0]);
}

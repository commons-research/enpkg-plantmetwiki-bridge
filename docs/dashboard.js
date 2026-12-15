/**
 * The dashboard. It loads `survey.rete`, answers every view with a SPARQL query run in the
 * browser by the rete engine, and draws structures through the naturalproducts.net API.
 */

import { annotatedGallery, depictionUrl, pathwaysOf } from "./dashboard-data.js";

const VOCABULARY = "https://commons-research.github.io/enpkg-plantmetwiki-bridge/vocab.ttl#";
const PREFIXES = `PREFIX v: <${VOCABULARY}>
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
`;
const STRUCTURE_SIZE = 260;
const DRAWING_CONCURRENCY = 4;
const DRAWING_ATTEMPTS = 3;
const RETRY_MILLISECONDS = 1000;

const TAXA_QUERY = `${PREFIXES}
SELECT ?taxon ?name ?plantmetwikiName ?wikidata ?plantmetwikiTaxon ?annotatedFeatures
       (COUNT(DISTINCT ?pathway) AS ?pathways)
       (COUNT(DISTINCT ?structure) AS ?structures)
       (COUNT(DISTINCT ?annotated) AS ?annotatedStructures)
WHERE {
  ?taxon a v:Taxon ; rdfs:label ?name ; v:plantmetwikiName ?plantmetwikiName ;
         v:wikidata ?wikidata ; v:plantmetwikiTaxon ?plantmetwikiTaxon ;
         v:annotatedFeatures ?annotatedFeatures .
  OPTIONAL {
    ?taxon v:pathway ?pathway .
    ?pathway v:metabolite ?metabolite .
    ?metabolite v:structure ?structure .
    OPTIONAL {
      ?observation v:taxon ?taxon ; v:structure ?structure .
      BIND(?structure AS ?annotated)
    }
  }
}
GROUP BY ?taxon ?name ?plantmetwikiName ?wikidata ?plantmetwikiTaxon ?annotatedFeatures`;

const TOTALS_QUERY = `${PREFIXES}
SELECT (COUNT(DISTINCT ?structure) AS ?structures) (COUNT(DISTINCT ?annotated) AS ?annotatedStructures)
WHERE {
  ?metabolite v:structure ?structure .
  OPTIONAL { ?observation a v:Observation ; v:structure ?structure . BIND(?structure AS ?annotated) }
}`;

const GALLERY_QUERY = `${PREFIXES}
SELECT ?firstBlock ?name ?smiles ?taxon ?taxonName ?features
WHERE {
  ?observation a v:Observation ; v:taxon ?taxon ; v:structure ?structure ; v:features ?features .
  ?taxon rdfs:label ?taxonName ; v:pathway ?pathway .
  ?pathway v:metabolite ?metabolite .
  ?metabolite v:structure ?structure ; rdfs:label ?name .
  ?structure v:inchikeyFirstBlock ?firstBlock .
  OPTIONAL { ?metabolite v:smiles ?smiles }
}`;

const taxonQuery = (taxon) => `${PREFIXES}
SELECT ?pathway ?pathwayTitle ?name ?firstBlock ?smiles ?features
WHERE {
  <${taxon}> v:pathway ?pathway .
  ?pathway rdfs:label ?pathwayTitle ; v:metabolite ?metabolite .
  ?metabolite rdfs:label ?name ; v:structure ?structure .
  ?structure v:inchikeyFirstBlock ?firstBlock .
  OPTIONAL { ?metabolite v:smiles ?smiles }
  OPTIONAL { ?observation v:taxon <${taxon}> ; v:structure ?structure ; v:features ?features }
}`;

const state = { graph: undefined, taxa: [], selected: undefined };
const element = (id) => document.getElementById(id);

/** Run a SELECT and return plain objects, numbers for numeric literals. */
function select(query) {
  return state.graph.query(query).map((row) =>
    Object.fromEntries(
      Object.entries(row).map(([name, term]) => {
        const value = term.toJS();
        return [name, typeof value === "bigint" ? Number(value) : value];
      }),
    ),
  );
}

function node(tag, attributes = {}, children = []) {
  const created = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (name === "text") created.textContent = value;
    else created.setAttribute(name, value);
  }
  created.append(...children);
  return created;
}

/**
 * Drawings load only once their card nears the viewport, a few at a time, and a failed one
 * is tried again. The depiction API answers 502 when a whole view asks for its drawings at once.
 */
const drawings = { waiting: [], loading: 0 };
const nearViewport = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      nearViewport.unobserve(entry.target);
      drawings.waiting.push(entry.target);
    }
    loadWaitingDrawings();
  },
  { rootMargin: "300px" },
);

function loadWaitingDrawings() {
  while (drawings.loading < DRAWING_CONCURRENCY && drawings.waiting.length > 0) {
    const image = drawings.waiting.shift();
    if (!image.isConnected) continue;
    drawings.loading += 1;
    loadDrawing(image, 1);
  }
}

function loadDrawing(image, attempt) {
  const finished = () => {
    drawings.loading -= 1;
    loadWaitingDrawings();
  };
  image.onload = finished;
  image.onerror = () => {
    if (attempt < DRAWING_ATTEMPTS && image.isConnected) {
      setTimeout(() => loadDrawing(image, attempt + 1), RETRY_MILLISECONDS * attempt);
      return;
    }
    image.replaceWith(node("p", { class: "no-drawing", text: "Drawing unavailable" }));
    finished();
  };
  image.removeAttribute("src");
  image.src = image.dataset.source;
}

function structureCard(structure, extra = []) {
  let drawing = node("p", { class: "no-drawing", text: "No SMILES recorded" });
  if (structure.smiles) {
    drawing = node("img", {
      "data-source": depictionUrl(structure.smiles, STRUCTURE_SIZE),
      alt: `Structure of ${structure.names[0]}`,
      width: STRUCTURE_SIZE,
      height: STRUCTURE_SIZE,
    });
    nearViewport.observe(drawing);
  }
  const badge =
    structure.features > 0
      ? node("span", { class: "badge", text: `${structure.features} feature${structure.features > 1 ? "s" : ""}` })
      : node("span", { class: "badge muted", text: "not annotated" });
  return node("article", { class: structure.features > 0 ? "card annotated" : "card" }, [
    node("div", { class: "drawing" }, [drawing]),
    node("h4", { text: structure.names.join(" / ") }),
    node("p", { class: "key", text: structure.firstBlock }),
    badge,
    ...extra,
  ]);
}

function renderTaxa() {
  const filter = element("taxon-filter").value.trim().toLowerCase();
  const onlyAnnotated = element("only-with-hits").checked;
  const visible = state.taxa.filter(
    (taxon) => taxon.name.toLowerCase().includes(filter) && (!onlyAnnotated || taxon.annotatedStructures > 0),
  );
  element("taxa").replaceChildren(
    ...visible.map((taxon) =>
      node("li", {}, [
        node(
          "a",
          { href: `#taxon=${slug(taxon.taxon)}`, class: taxon.taxon === state.selected ? "selected" : "" },
          [
            node("span", { class: "name", text: taxon.name }),
            node("span", { class: "count", text: `${taxon.annotatedStructures} / ${taxon.structures}` }),
          ],
        ),
      ]),
    ),
  );
}

function renderGallery() {
  const gallery = annotatedGallery(select(GALLERY_QUERY));
  element("view").replaceChildren(
    node("h2", { text: "Pathway metabolites annotated in ENPKG" }),
    node("p", {
      class: "lead",
      text: `${gallery.length} structures of PlantMetWiki pathways are annotated in ENPKG extracts of the same species. Pick a plant on the left to see its pathways.`,
    }),
    node(
      "div",
      { class: "cards" },
      gallery.map((structure) =>
        structureCard(structure, [
          node(
            "ul",
            { class: "found-in" },
            structure.taxa.map((taxon) =>
              node("li", {}, [
                node("a", { href: `#taxon=${slug(taxon.iri)}`, text: taxon.name }),
                node("span", { text: ` ${taxon.features}` }),
              ]),
            ),
          ),
        ]),
      ),
    ),
  );
}

function renderTaxon(taxon) {
  const pathways = pathwaysOf(select(taxonQuery(taxon.taxon)));
  const onlyAnnotated = node("input", { type: "checkbox", id: "only-annotated" });
  onlyAnnotated.checked = taxon.annotatedStructures > 0;
  const sections = node("div");
  const draw = () => {
    const shown = pathways
      .map((pathway) => ({
        ...pathway,
        structures: pathway.structures.filter((structure) => !onlyAnnotated.checked || structure.features > 0),
      }))
      .filter((pathway) => pathway.structures.length > 0);
    sections.replaceChildren(
      ...shown.map((pathway) =>
        node("section", {}, [
          node("h3", {}, [node("a", { href: pathway.iri, text: pathway.title })]),
          node("div", { class: "cards" }, pathway.structures.map((structure) => structureCard(structure))),
        ]),
      ),
    );
  };
  onlyAnnotated.addEventListener("change", draw);
  element("view").replaceChildren(
    node("p", {}, [node("a", { href: "#", text: "← All annotated structures" })]),
    node("h2", { text: taxon.name }),
    node("p", { class: "lead" }, [
      `${taxon.annotatedStructures} of ${taxon.structures} pathway structures annotated, in ${taxon.pathways} pathways. `,
      `ENPKG holds ${taxon.annotatedFeatures.toLocaleString("en-US")} annotated features for this taxon. PlantMetWiki name `,
      node("a", { href: taxon.plantmetwikiTaxon, text: taxon.plantmetwikiName }),
      ", ",
      node("a", { href: taxon.wikidata, text: "Wikidata item" }),
      ".",
    ]),
    node("label", { class: "toggle" }, [onlyAnnotated, " Annotated structures only"]),
    sections,
  );
  draw();
}

const slug = (taxon) => taxon.split("/").pop();

function route() {
  const wanted = new URLSearchParams(location.hash.slice(1)).get("taxon");
  const taxon = state.taxa.find((candidate) => slug(candidate.taxon) === wanted);
  state.selected = taxon?.taxon;
  renderTaxa();
  if (taxon) renderTaxon(taxon);
  else renderGallery();
  element("view").scrollTo?.(0, 0);
}

async function start() {
  try {
    const response = await fetch("survey.rete");
    if (!response.ok) throw new Error(`survey.rete answered HTTP ${response.status}`);
    state.graph = await rete.open(new Uint8Array(await response.arrayBuffer()));
    state.taxa = select(TAXA_QUERY).sort(
      (left, right) => right.annotatedStructures - left.annotatedStructures || left.name.localeCompare(right.name),
    );
    const [totals] = select(TOTALS_QUERY);
    const withHits = state.taxa.filter((taxon) => taxon.annotatedStructures > 0).length;
    element("totals").textContent =
      `${state.taxa.length} species shared by ENPKG and PlantMetWiki · ` +
      `${totals.structures.toLocaleString("en-US")} pathway structures · ` +
      `${totals.annotatedStructures} annotated in ENPKG, across ${withHits} species`;
    element("taxon-filter").addEventListener("input", renderTaxa);
    element("only-with-hits").addEventListener("change", renderTaxa);
    window.addEventListener("hashchange", route);
    route();
  } catch (error) {
    element("view").replaceChildren(node("p", { class: "error", text: `The graph could not be loaded. ${error.message}` }));
  }
}

start();

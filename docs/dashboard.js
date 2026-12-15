/**
 * The dashboard. It loads `survey.rete`, answers every view with a SPARQL query run in the
 * browser by the rete engine, draws structures through the naturalproducts.net API and
 * spectra through the GNPS2 spectrum resolver.
 */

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
} from "./dashboard-data.js";

const BASE = "https://commons-research.github.io/enpkg-plantmetwiki-bridge/";
const PREFIXES = `PREFIX v: <${BASE}vocab.ttl#>
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
PREFIX dcterms: <http://purl.org/dc/terms/>
`;
const STRUCTURE_SIZE = 260;
const IMAGE_CONCURRENCY = 4;
const IMAGE_ATTEMPTS = 4;
const RETRY_MILLISECONDS = 1500;
const HYPOTHESIS = "Hypothesis";

const COUNTS_QUERY = `${PREFIXES}
SELECT ?taxon ?name ?wikidata ?annotatedFeatures ?level
       (COUNT(DISTINCT ?pathway) AS ?pathways) (COUNT(DISTINCT ?structure) AS ?structures)
WHERE {
  ?taxon a v:Taxon ; rdfs:label ?name ; v:wikidata ?wikidata ; v:annotatedFeatures ?annotatedFeatures .
  ?match a v:Match ; v:taxon ?taxon ; v:level ?level .
  OPTIONAL {
    ?match v:pathway ?pathway .
    ?pathway v:metabolite ?metabolite .
    ?metabolite v:structure ?structure .
  }
}
GROUP BY ?taxon ?name ?wikidata ?annotatedFeatures ?level`;

const OBSERVATIONS_QUERY = `${PREFIXES}
SELECT ?firstBlock ?name ?smiles ?wikidata ?wikidataMatch ?taxon ?taxonName ?features ?level
WHERE {
  ?observation a v:Observation ; v:taxon ?taxon ; v:structure ?structure ; v:features ?features .
  ?taxon rdfs:label ?taxonName .
  ?match a v:Match ; v:taxon ?taxon ; v:level ?level ; v:pathway ?pathway .
  ?pathway v:metabolite ?metabolite .
  ?metabolite v:structure ?structure ; rdfs:label ?name .
  ?structure v:inchikeyFirstBlock ?firstBlock .
  OPTIONAL { ?metabolite v:smiles ?smiles }
  OPTIONAL { ?metabolite v:wikidata ?wikidata ; v:wikidataMatch ?wikidataMatch }
}`;

const STRUCTURES_QUERY = `${PREFIXES}
SELECT (COUNT(DISTINCT ?structure) AS ?structures) WHERE { ?structure a v:Structure }`;

const taxonQuery = (taxon) => `${PREFIXES}
SELECT ?match ?level ?plantmetwikiName ?plantmetwikiTaxon ?pathway ?pathwayTitle
       ?name ?firstBlock ?smiles ?wikidata ?wikidataMatch ?features
WHERE {
  ?match a v:Match ; v:taxon <${taxon}> ; v:level ?level ; v:plantmetwikiName ?plantmetwikiName ;
         v:plantmetwikiTaxon ?plantmetwikiTaxon ; v:pathway ?pathway .
  ?pathway rdfs:label ?pathwayTitle ; v:metabolite ?metabolite .
  ?metabolite rdfs:label ?name ; v:structure ?structure .
  ?structure v:inchikeyFirstBlock ?firstBlock .
  OPTIONAL { ?metabolite v:smiles ?smiles }
  OPTIONAL { ?metabolite v:wikidata ?wikidata ; v:wikidataMatch ?wikidataMatch }
  OPTIONAL { ?observation a v:Observation ; v:taxon <${taxon}> ; v:structure ?structure ; v:features ?features }
}`;

const descriptionQuery = (pathway) => `${PREFIXES}
SELECT ?description WHERE { <${pathway}> dcterms:description ?description }`;

const featuresQuery = (observation) => `${PREFIXES}
SELECT ?feature ?usi ?fileUsi ?ionization ?precursorMz ?retentionTime ?annotatedBy ?sample ?organ
WHERE {
  ?feature v:observation <${observation}> ; v:usi ?usi ; v:fileUsi ?fileUsi ; v:ionization ?ionization ;
           v:precursorMz ?precursorMz ; v:retentionTime ?retentionTime ; v:annotatedBy ?annotatedBy ; v:sample ?sample .
  OPTIONAL { ?feature v:organ ?organ }
}`;

const state = { graph: undefined, taxa: [], observations: [], selected: undefined };
const element = (id) => document.getElementById(id);
const slug = (taxon) => taxon.split("/").pop();
const showHypotheses = () => element("show-hypotheses").checked;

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

const hypothesisTag = (title) => node("span", { class: "tag hypothesis", title, text: HYPOTHESIS });

/**
 * Images load only once they near the viewport, a few at a time, and a failed one is tried
 * again. The depiction API answers 502 when a whole view asks for its drawings at once, and
 * the GNPS2 resolver answers 503 while MassIVE limits its requests. An image that still
 * fails leaves a button to try again.
 */
const images = { waiting: [], loading: 0 };
const nearViewport = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      nearViewport.unobserve(entry.target);
      images.waiting.push(entry.target);
    }
    loadWaitingImages();
  },
  { rootMargin: "300px" },
);

function loadWaitingImages() {
  while (images.loading < IMAGE_CONCURRENCY && images.waiting.length > 0) {
    const image = images.waiting.shift();
    if (!image.isConnected) continue;
    images.loading += 1;
    loadImage(image, 1);
  }
}

function loadImage(image, attempt) {
  const finished = () => {
    images.loading -= 1;
    loadWaitingImages();
  };
  image.onload = finished;
  image.onerror = () => {
    if (attempt < IMAGE_ATTEMPTS && image.isConnected) {
      setTimeout(() => loadImage(image, attempt + 1), RETRY_MILLISECONDS * attempt);
      return;
    }
    const again = node("button", { type: "button", text: "Try again" });
    const notice = node("p", { class: "no-drawing" }, ["The image service did not answer. ", again]);
    again.addEventListener("click", () => {
      notice.replaceWith(image);
      nearViewport.observe(image);
    });
    image.replaceWith(notice);
    finished();
  };
  image.removeAttribute("src");
  image.src = image.dataset.source;
}

function queuedImage(source, attributes) {
  const image = node("img", { "data-source": source, ...attributes });
  nearViewport.observe(image);
  return image;
}

/** The name of a metabolite, a link to its Wikidata item when it has one. */
function metaboliteLine(metabolite) {
  if (!metabolite.wikidata) return node("li", { text: metabolite.name });
  const viaNeutralForm = metabolite.wikidataMatch === "neutral form";
  const link = node("a", {
    href: metabolite.wikidata,
    target: "_blank",
    rel: "noopener",
    title: viaNeutralForm
      ? "Opens the Wikidata item of the neutral form. PlantMetWiki records a charged form of this structure."
      : "Opens the Wikidata item with the same InChIKey",
    text: metabolite.name,
  });
  return node("li", {}, viaNeutralForm ? [link, " ", node("span", { class: "form", text: "neutral form" })] : [link]);
}

function featuresButton(taxon, structure, count) {
  const button = node("button", {
    type: "button",
    class: "badge",
    title: "Show the LC-MS features and their spectra",
    text: `${count} feature${count > 1 ? "s" : ""}`,
  });
  button.addEventListener("click", () => showFeatures(taxon, structure));
  return button;
}

/** A card of one structure. `taxon` is set in a taxon view, where the feature count opens the features. */
function structureCard(structure, { taxon, extra = [] } = {}) {
  const drawing = structure.smiles
    ? queuedImage(depictionUrl(structure.smiles, STRUCTURE_SIZE), {
        alt: `Structure of ${structure.metabolites[0].name}`,
        width: STRUCTURE_SIZE,
        height: STRUCTURE_SIZE,
      })
    : node("p", { class: "no-drawing", text: "No SMILES recorded" });
  let badge = node("span", { class: "badge muted", text: "not annotated" });
  if (structure.features > 0) {
    badge = taxon
      ? featuresButton(taxon, structure, structure.features)
      : node("span", { class: "badge", text: `${structure.features} feature${structure.features > 1 ? "s" : ""}` });
  }
  return node("article", { class: structure.features > 0 ? "card annotated" : "card" }, [
    node("div", { class: "drawing" }, [drawing]),
    node("ul", { class: "names" }, structure.metabolites.map(metaboliteLine)),
    node("p", { class: "key", text: structure.firstBlock }),
    badge,
    ...extra,
  ]);
}

function showFeatures(taxon, structure) {
  const observation = `${BASE}observation/${slug(taxon.iri)}/${structure.firstBlock}`;
  const features = featuresOf(select(featuresQuery(observation)));
  const names = structure.metabolites.map((metabolite) => metabolite.name).join(" / ");
  const close = node("button", { type: "button", class: "close", text: "Close" });
  close.addEventListener("click", () => element("features").close());
  element("features").replaceChildren(
    close,
    node("h2", { text: `${names} in ${taxon.name}` }),
    node("p", {
      class: "lead",
      text: `${features.length} LC-MS feature${features.length > 1 ? "s" : ""} of ENPKG annotated as this structure by SIRIUS or ISDB. The annotation is computational and ignores stereochemistry. Spectra are drawn by GNPS2.`,
    }),
    ...features.map((feature) =>
      node("section", { class: "feature" }, [
        node("h3", {
          text: [
            feature.sample,
            feature.organ,
            `${feature.ionization} mode`,
            `m/z ${feature.precursorMz.toFixed(4)}`,
            `${feature.retentionTime.toFixed(2)} min`,
            feature.annotatedBy.join(" and "),
          ]
            .filter(Boolean)
            .join(" · "),
        }),
        queuedImage(spectrumImageUrl(feature.usi), { alt: `Fragmentation spectrum ${feature.usi}`, class: "spectrum" }),
        node("p", { class: "links" }, [
          node("a", { href: spectrumPageUrl(feature.usi), target: "_blank", rel: "noopener", text: "Spectrum in GNPS2" }),
          " · ",
          node("a", { href: lcmsDashboardUrl(feature), target: "_blank", rel: "noopener", text: "LC-MS file in the GNPS2 dashboard, on this ion" }),
        ]),
        node("p", { class: "key", text: feature.usi }),
      ]),
    ),
  );
  element("features").showModal();
}

function renderTaxa() {
  const filter = element("taxon-filter").value.trim().toLowerCase();
  const onlyAnnotated = element("only-with-hits").checked;
  const visible = state.taxa.filter((taxon) => {
    if (!taxon.species && !showHypotheses()) return false;
    const annotated = (taxon.species?.annotatedStructures ?? 0) + (showHypotheses() ? (taxon.genus?.annotatedStructures ?? 0) : 0);
    return taxon.name.toLowerCase().includes(filter) && (!onlyAnnotated || annotated > 0);
  });
  const group = (heading, taxa) =>
    taxa.length === 0
      ? []
      : [
          node("li", { class: "group" }, [node("span", {}, heading), node("span", { class: "count", text: taxa.length })]),
          ...taxa.map((taxon) => {
            const counts = taxon.species ?? taxon.genus;
            return node("li", {}, [
              node("a", { href: `#taxon=${slug(taxon.iri)}`, class: taxon.iri === state.selected ? "selected" : "" }, [
                node("span", { class: "name", text: taxon.name }),
                node("span", { class: "count", text: `${counts.annotatedStructures} / ${counts.structures}` }),
              ]),
            ]);
          }),
        ];
  element("taxa").replaceChildren(
    ...group(["Same species in PlantMetWiki"], visible.filter((taxon) => taxon.species)),
    ...group(
      [hypothesisTag("Matched to PlantMetWiki through another species of the genus"), " Genus only"],
      visible.filter((taxon) => !taxon.species),
    ),
  );
}

function renderGallery() {
  const gallery = annotatedGallery(state.observations).filter((structure) => showHypotheses() || structure.level === "species");
  const taxonOf = new Map(state.taxa.map((taxon) => [taxon.iri, taxon]));
  const foundIn = (structure) => {
    const row = (taxon) =>
      node("li", {}, [
        node("a", { href: `#taxon=${slug(taxon.iri)}`, title: taxon.name, text: taxon.name }),
        featuresButton(taxonOf.get(taxon.iri), structure, taxon.features),
      ]);
    const sameSpecies = structure.taxa.filter((taxon) => taxon.level === "species");
    const sameGenus = showHypotheses() ? structure.taxa.filter((taxon) => taxon.level === "genus") : [];
    const divider = node("li", { class: "divider" }, [
      hypothesisTag("In a pathway of another species of the genus"),
      " related species",
    ]);
    return node("ul", { class: "found-in" }, [...sameSpecies.map(row), ...(sameGenus.length > 0 ? [divider, ...sameGenus.map(row)] : [])]);
  };
  element("view").replaceChildren(
    node("h2", { text: "Pathway metabolites annotated in ENPKG" }),
    node("p", {
      class: "lead",
      text: `${gallery.length} structures of PlantMetWiki pathways are annotated in ENPKG extracts. Those found in the same species come first. A structure tagged ${HYPOTHESIS} belongs to a pathway PlantMetWiki records for another species of the genus. Click a feature count to see the spectra, or pick a plant on the left.`,
    }),
    node(
      "div",
      { class: "cards" },
      gallery.map((structure) => structureCard(structure, { extra: [foundIn(structure)] })),
    ),
  );
}

function pathwaySection(pathway, taxon) {
  const about = node("details", { class: "about" }, [node("summary", { text: "About this pathway" })]);
  about.addEventListener(
    "toggle",
    () => {
      const [found] = select(descriptionQuery(pathway.iri));
      about.append(
        node(
          "p",
          {},
          found
            ? descriptionParts(found.description).map((part) =>
                part.href ? node("a", { href: part.href, target: "_blank", rel: "noopener", text: part.text }) : part.text,
              )
            : ["PlantMetWiki records no description for this pathway."],
        ),
      );
    },
    { once: true },
  );
  return node("section", {}, [
    node("h4", {}, [node("a", { href: pathway.iri, text: pathway.title })]),
    about,
    node("div", { class: "cards" }, pathway.structures.map((structure) => structureCard(structure, { taxon }))),
  ]);
}

function renderTaxon(taxon) {
  const matches = matchesOf(select(taxonQuery(taxon.iri)));
  const onlyAnnotated = node("input", { type: "checkbox", id: "only-annotated" });
  onlyAnnotated.checked = (taxon.species?.annotatedStructures ?? 0) + (taxon.genus?.annotatedStructures ?? 0) > 0;
  const sections = node("div");
  const draw = () => {
    const shown = matches
      .filter((match) => showHypotheses() || match.level === "species")
      .map((match) => ({
        ...match,
        pathways: match.pathways
          .map((pathway) => ({
            ...pathway,
            structures: pathway.structures.filter((structure) => !onlyAnnotated.checked || structure.features > 0),
          }))
          .filter((pathway) => pathway.structures.length > 0),
      }));
    sections.replaceChildren(
      ...shown.map((match) => {
        const source = node("a", { href: match.plantmetwikiTaxon, text: match.plantmetwikiName });
        const heading =
          match.level === "species"
            ? node("h3", {}, ["Pathways PlantMetWiki records for this species, as ", source])
            : node("h3", {}, [hypothesisTag("Transferred from another species of the genus"), " Pathways PlantMetWiki records for ", source]);
        const note =
          match.level === "species"
            ? []
            : [
                node("p", {
                  class: "note",
                  text: `These pathways are established for ${match.plantmetwikiName}, another species of the genus. Their presence in ${taxon.name} is a hypothesis, even where a metabolite is annotated.`,
                }),
              ];
        const body =
          match.pathways.length > 0
            ? match.pathways.map((pathway) => pathwaySection(pathway, taxon))
            : [node("p", { class: "legend", text: "No annotated structure in these pathways. Untick the box above to see them all." })];
        return node("section", { class: match.level === "species" ? "match" : "match hypothesis" }, [heading, ...note, ...body]);
      }),
    );
  };
  onlyAnnotated.addEventListener("change", draw);
  const counts = [];
  if (taxon.species) {
    counts.push(`${taxon.species.annotatedStructures} of ${taxon.species.structures} pathway structures of the species annotated. `);
  }
  if (taxon.genus && showHypotheses()) {
    counts.push(
      taxon.species
        ? `${taxon.genus.annotatedStructures} more among ${taxon.genus.structures} structures of pathways from other species of the genus. `
        : `PlantMetWiki holds no pathway for this species. ${taxon.genus.annotatedStructures} of ${taxon.genus.structures} structures of pathways from other species of the genus are annotated. `,
    );
  }
  element("view").replaceChildren(
    node("p", { class: "back" }, [node("a", { href: "#", text: "← All annotated structures" })]),
    node("h2", { text: taxon.name }),
    node("p", { class: "lead" }, [
      ...counts,
      `ENPKG holds ${taxon.annotatedFeatures.toLocaleString("en-US")} annotated features for this taxon. `,
      node("a", { href: taxon.wikidata, text: "Wikidata item" }),
      ".",
    ]),
    node("label", { class: "toggle" }, [onlyAnnotated, " Annotated structures only"]),
    sections,
  );
  draw();
}

function route() {
  const wanted = new URLSearchParams(location.hash.slice(1)).get("taxon");
  const taxon = state.taxa.find((candidate) => slug(candidate.iri) === wanted);
  state.selected = taxon?.iri;
  renderTaxa();
  if (taxon) renderTaxon(taxon);
  else renderGallery();
}

function renderTotals() {
  const [{ structures }] = select(STRUCTURES_QUERY);
  const sameSpecies = state.taxa.filter((taxon) => taxon.species);
  const gallery = annotatedGallery(state.observations);
  const count = (level) => gallery.filter((structure) => structure.taxa.some((taxon) => taxon.level === level)).length;
  const withHits = (level) => state.taxa.filter((taxon) => (taxon[level]?.annotatedStructures ?? 0) > 0).length;
  const figure = (value, label, kind = "stat") =>
    node("div", { class: kind }, [node("strong", { text: value.toLocaleString("en-US") }), node("span", { text: label })]);
  element("totals").replaceChildren(
    figure(sameSpecies.length, "species in both graphs"),
    figure(state.taxa.length - sameSpecies.length, "more taxa through their genus"),
    figure(structures, "pathway structures"),
    figure(count("species"), `annotated in the same species, in ${withHits("species")} species`),
    figure(count("genus"), `annotated as genus-level hypotheses, in ${withHits("genus")} taxa`, "stat hypothesis"),
  );
}

async function start() {
  try {
    const response = await fetch("survey.rete");
    if (!response.ok) throw new Error(`survey.rete answered HTTP ${response.status}`);
    state.graph = await rete.open(new Uint8Array(await response.arrayBuffer()));
    state.observations = select(OBSERVATIONS_QUERY);
    state.taxa = taxaOf(select(COUNTS_QUERY), state.observations);
    renderTotals();
    element("taxon-filter").addEventListener("input", renderTaxa);
    element("only-with-hits").addEventListener("change", renderTaxa);
    element("show-hypotheses").addEventListener("change", route);
    window.addEventListener("hashchange", route);
    route();
  } catch (error) {
    element("view").replaceChildren(node("p", { class: "error", text: `The graph could not be loaded. ${error.message}` }));
  }
}

start();

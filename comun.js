"use strict";
// Código compartido por index.html (crear) y edificios.html (consultar).

// Subir a la vez aquí, en version.json y en el «comun.js?v=» de las dos páginas.
const VERSION = "10";

// GitHub Pages deja la página 10 minutos en caché: si hay una versión nueva, se recarga con otra dirección.
async function checkVersion() {
  $("status").dataset.version = VERSION;   // siempre visible, también en las capturas
  document.body.append(Object.assign(document.createElement("p"), { id: "version", textContent: `Versión ${VERSION}` }));
  try {
    const { version } = await (await fetch("version.json?t=" + Date.now(), { cache: "no-store" })).json();
    const url = new URL(location.href);
    if (version === VERSION || url.searchParams.get("v") === version) return true;
    url.searchParams.set("v", version);
    location.replace(url);
    return false;
  } catch { return true; }                 // sin esa comprobación, se sigue con la versión cargada
}

// Excepciones a la nomenclatura. Ampliar aquí si aparecen otras.
const DISCIPLINE = { E: "EST" };          // NNNN-E-… (código de una letra)
const BUILDING = { COM: "COMUNAL", T: "TORRE" };     // abreviaturas del edificio

const norm = s => s.normalize("NFC").toUpperCase().replace(/\s+/g, " ").trim();
const building = s => {
  const m = norm(s).match(/^(.*?)[ .]*0*(\d+)$/);
  return m ? `${BUILDING[m[1]] || m[1]} ${m[2]}`.trim() : norm(s);
};

function parse(file) {
  const base = norm(file).replace(/\.IFC$/, "");
  const std = base.match(/^[^_]+_([A-Z]{3})_([^_]+)(?:_(.+))?$/);
  if (std) return { code: std[1], building: building(std[2]), system: std[3] || "" };
  const alt = base.match(/^\d+-([A-Z])-(.+)$/);
  const token = alt && alt[2].split("-").find(t => {
    const m = t.match(/^([A-Z]+) ?\d+$/);
    return m && (BUILDING[m[1]] || Object.values(BUILDING).includes(m[1]));
  });
  return { code: (alt && DISCIPLINE[alt[1]]) || "", building: token ? building(token) : "", system: "" };
}

// La API publica «status» sin explicar sus valores. Se toman como terminados el 100 de su ejemplo y los de conjuntos con choques;
// como fallidos, los que siguen sin terminar 30 minutos después de creados.
const POLL = 5000, MAX_WAIT = 10 * 60000, STALE = 30 * 60000;
const finished = c => String(c.status) === "100" || c.count > 0 || existing.some(x => x.count > 0 && String(x.status) === String(c.status));
const failed = c => !finished(c) && Date.now() - Date.parse(c.createdOn) > STALE;
const sleep = ms => new Promise(done => setTimeout(done, ms));

function setBuilding(name) {
  const ours = norm(name).match(/^\S+ VS \S+ - ([^-]+?)(?: - .*)?$/);
  if (ours) return building(ours[1]);
  const tokens = norm(name).match(/\b(?!V\d)[A-Z]+ ?\d+\b/g);   // p. ej. «… T01 v1»
  return tokens ? building(tokens.at(-1)) : "Sin edificio en el nombre";
}

// Reglas de choques menores: cualquier elemento contra una losa o suelo de estructura (normalmente, pases de tubería),
// y los aparatos (cajas, luminarias, tomas…) contra un muro de estructura, porque van apoyados o incrustados en él.
// Los roces de tuberías se tratan aparte, en GRAZE.
// Lo que no se pueda identificar sigue como choque normal.
const MINOR = {
  discipline: "EST",
  types: /^IFCSLAB/,
  names: /(^|[^A-Z])(FLOOR|SUELO|LOSA|SLAB|ENTREPISO)/,
  never: /BEAM|COLUMN|WALL|FOOTING|PILE|STAIR|RAMP|MEMBER|REINFORC/,  // el nombre no basta para estos tipos
  wallTypes: /^IFCWALL/,
  wallNames: /(^|[^A-Z])(MURO|WALL|PANTALLA)/,
  wallNever: /BEAM|COLUMN|SLAB|FOOTING|PILE|STAIR|RAMP|MEMBER|REINFORC/
};
const DEVICE = {
  types: /^IFC(FLOWTERMINAL|LIGHTFIXTURE|LAMP|OUTLET|JUNCTIONBOX|SWITCHINGDEVICE|ELECTRICAPPLIANCE|ELECTRICDISTRIBUTION(BOARD|POINT)|SANITARYTERMINAL|WASTETERMINAL|AIRTERMINAL(?!BOX)|FIRESUPPRESSIONTERMINAL|COMMUNICATIONSAPPLIANCE|AUDIOVISUALAPPLIANCE|SENSOR|ALARM|DISTRIBUTIONCONTROLELEMENT)/,
  // Tipos genéricos: ahí caben cajas y también codos o válvulas, así que decide el nombre.
  generic: /^$|^IFC(BUILDINGELEMENTPROXY|FLOWFITTING|FLOWCONTROLLER|CABLECARRIERFITTING|CABLEFITTING|DISTRIBUTION(FLOW)?ELEMENT)/,
  names: /(^|[^A-Z])(CAJA|LUMINARIA|LAMPARA|APLIQUE|TOMA|INTERRUPTOR|TABLERO|DETECTOR|SENSOR|SIRENA|ROCIADOR|SPRINKLER|SANITARIO|LAVAMANOS|LAVAPLATOS|DUCHA|JUNCTION BOX|OUTLET BOX|LIGHTING|LIGHT FIXTURE|DOWNLIGHT|RECEPTACLE|SWITCH)/,
  never: /TUBERIA|TUBO|PIPE|CONDUIT|DUCTO|BANDEJA|CABLE TRAY|CODO|ELBOW|INSPECCION/
};
const isDevice = (type, name) => DEVICE.types.test(type) || (DEVICE.generic.test(type) && DEVICE.names.test(name) && !DEVICE.never.test(name));
// Roce de tuberías, en milímetros. Hasta SURE no hay tubo tan delgado que quede atravesado; entre SURE y MAX hay que medir el tubo.
const GRAZE = { sure: 10, max: 20 };
const PIPE = {
  types: /^IFC(PIPESEGMENT|PIPEFITTING|CABLECARRIERSEGMENT|CABLECARRIERFITTING|CABLESEGMENT|CABLEFITTING|FLOWSEGMENT|FLOWFITTING)/,
  generic: /^$|^IFCBUILDINGELEMENTPROXY/,
  names: /(^|[^A-Z])(TUBERIA|TUBO|PIPE|CONDUIT)/,
  never: /DUCT|BANDEJA|CABLE TRAY|CANALETA|SIFON|VALVULA|VALVE|CAJA/
};
const isPipe = (type, name) => (PIPE.types.test(type) || (PIPE.generic.test(type) && PIPE.names.test(name))) && !PIPE.never.test(name);
const codesOf = set => norm(set.name).split(" VS ").map(s => s.match(/^\p{L}+/u)?.[0]);
const plain = s => norm(s || "").normalize("NFD").replace(/\p{M}/gu, "");        // sin tildes: «Lámpara», «Tubería»
const typeOf = (item, n) => plain(item[`elementType${n}`]), nameOf = (item, n) => plain(item[`elementName${n}`]);
// La API da la penetración en negativo. Sin dato (o cero) no se puede afirmar que sea un roce.
const depthOf = item => Math.abs(Number(item.distance)) || Infinity;

// «slab» o «wall» si el elemento n del choque es una losa o un muro del modelo de estructura.
function structural(set, item, n) {
  if (!codesOf(set).includes(MINOR.discipline)) return undefined;
  const version = item[`sourceId${n}`]?.versionId, type = typeOf(item, n), name = nameOf(item, n);
  const model = models.find(m => m.versionId === version || m.id === version);
  // En los conjuntos de esta extensión, el orden de los modelos es el del nombre.
  const byOrder = / VS \S+ - /.test(norm(set.name)) ? codesOf(set)[(set.models || []).indexOf(version)] : undefined;
  const code = (model && (model.code || parse(model.name).code)) || byOrder;
  if (code && code !== MINOR.discipline) return undefined;
  if (!code && codesOf(set).includes("ARQ")) return undefined;     // podría ser un suelo de acabados
  const is = (types, names, never) => types.test(type) || (code === MINOR.discipline && names.test(name) && !never.test(type));
  return is(MINOR.types, MINOR.names, MINOR.never) ? "slab" : is(MINOR.wallTypes, MINOR.wallNames, MINOR.wallNever) ? "wall" : undefined;
}

const attempt = async fn => { try { return await fn(); } catch { return undefined; } };
// GUID de IFC (22 caracteres) a su forma larga. La API de choques da la corta y el visor documenta la larga.
function longGuid(id) {
  const chars = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$";
  if (!/^[0-3][0-9A-Za-z_$]{21}$/.test(id)) return id;
  const hex = [...id].reduce((n, c) => n * 64n + BigInt(chars.indexOf(c)), 0n).toString(16).padStart(32, "0");
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
}

const loadedModel = async version => (await ws.viewer.getModels("loaded")).find(m => m.versionId === version || m.id === version);

// Grosor aproximado en milímetros (lado menor de la caja del elemento). Solo si su modelo está cargado en el visor.
async function thickness(source) {
  const model = await attempt(() => loadedModel(source.versionId));
  if (!model) return undefined;
  for (const modelId of new Set([model.versionId, model.id]))
    for (const guid of new Set([source.sourceId, longGuid(source.sourceId)])) {
      const id = (await attempt(() => ws.viewer.convertToObjectRuntimeIds(modelId, [guid])))?.[0];
      const box = id != null && (await attempt(() => ws.viewer.getObjectBoundingBoxes(modelId, [id])))?.[0]?.boundingBox;
      const size = box && Math.min(...["x", "y", "z"].map(k => box.max[k] - box.min[k])) * 1000;
      if (size >= 5 && size <= 1000) return size;
    }
  return undefined;
}

// Un roce llega hasta 2 cm y no alcanza el grosor de los tubos: si lo alcanza, uno pudo atravesar al otro.
async function isGraze(item, pipes) {
  const depth = depthOf(item);
  if (depth <= GRAZE.sure) return true;
  if (depth > GRAZE.max) return false;
  for (const n of pipes) if (!((await thickness(item[`sourceId${n}`])) > depth)) return false;
  return true;
}

let rawCache = new Map(), itemCache = new Map(), embeddedCache = new Map();
function cached(cache, key, load) {
  if (!cache.has(key)) {
    const loading = load();
    loading.catch(() => cache.delete(key));
    cache.set(key, loading);
  }
  return cache.get(key);
}
const rawItems = set => cached(rawCache, set.id, async () => (await api(`/clashsets/${encodeURIComponent(set.id)}/items`)) || []);

// Trimble no dice si un tubo va embebido. Se toma como embebido el que también entra en una losa o un muro, según los conjuntos contra EST.
const embedded = version => cached(embeddedCache, version, async () => {
  const ids = new Set();
  for (const set of existing.filter(s => finished(s) && s.models?.includes(version) && codesOf(s).includes(MINOR.discipline)))
    for (const item of await attempt(() => rawItems(set)) || [])
      for (const n of [1, 2]) {
        const source = item[`sourceId${n}`], depth = depthOf(item);
        if (source?.versionId === version && Number.isFinite(depth) && depth > GRAZE.sure && structural(set, item, 3 - n)) ids.add(source.sourceId);
      }
  return ids;
});

async function isMinor(set, item) {
  const pipe = n => isPipe(typeOf(item, n), nameOf(item, n));
  for (const n of [1, 2]) {
    const kind = structural(set, item, n), other = 3 - n;
    if (kind === "slab") return true;
    if (kind === "wall") return isDevice(typeOf(item, other), nameOf(item, other)) || (pipe(other) && await isGraze(item, [other]));
  }
  if (!pipe(1) || !pipe(2) || depthOf(item) > GRAZE.max) return false;
  for (const n of [1, 2]) if (!(await embedded(item[`sourceId${n}`].versionId)).has(item[`sourceId${n}`].sourceId)) return false;
  return isGraze(item, [1, 2]);
}

const itemsOf = set => cached(itemCache, set.id, async () => {
  const items = [];
  for (const x of await rawItems(set)) items.push({ ...x, minor: await isMinor(set, x) });
  return items;
});
const mayHaveMinor = set => set.count > 0;
const countMinor = async set => mayHaveMinor(set) ? (await itemsOf(set)).filter(x => x.minor).length : 0;

const $ = id => document.getElementById(id);
const say = (text, bad) => { $("status").textContent = text; $("status").className = bad ? "bad" : ""; };
let ws, project, token, apiBase, topicBase, existing = [], ready = false;

async function request(url, body, method = body ? "POST" : "GET") {
  const r = await fetch(url, {
    method,
    headers: { Authorization: "Bearer " + token, ...(body && { "Content-Type": "application/json" }) },
    body: body && JSON.stringify(body)
  });
  if (r.status === 401) throw new Error("Trimble no aceptó la sesión. Pulsa «Actualizar conjuntos» para pedir el acceso otra vez");
  if (!r.ok) throw new Error(`Trimble respondió ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r;
}

async function api(path, body, method) {
  const r = await request(apiBase + path, body, method);
  return r.status === 204 ? null : r.json();
}

async function findRegion() {
  apiBase = "https://app.connect.trimble.com/tc/api/2.0";
  const region = (await api("/regions")).find(r => r.location === project.location);
  if (!region) throw new Error(`No se reconoce la región del proyecto (${project.location})`);
  const origin = key => {
    const url = new URL(region[key]);
    if (url.protocol !== "https:" || !url.hostname.endsWith(".connect.trimble.com")) throw new Error("Servidor de región inesperado");
    return url.origin;
  };
  apiBase = origin("tc-api") + "/tc/api/2.0";
  topicBase = `${origin("topic-api")}/bcf/2.1/projects/${encodeURIComponent(project.id)}/topics`;
}

async function loadSets() {
  rawCache = new Map(); itemCache = new Map(); embeddedCache = new Map();
  existing = await api("/clashsets?projectId=" + encodeURIComponent(project.id));
  render();
}

async function guarded(fn) { try { await fn(); } catch (e) { say(e.message, true); } }

// Trimble responde «pending» o «denied» por la misma vía que el token (JWT), también en el evento.
async function useToken(value) {
  if (value === "pending") return say("Autoriza el acceso cuando Trimble Connect lo pida.");
  if (value === "denied") throw new Error("Acceso denegado. Restablécelo en la configuración de la extensión.");
  if (!/^[^.\s]+\.[^.\s]+\.[^.\s]+$/.test(value)) throw new Error("Trimble Connect no entregó un acceso válido.");
  token = value;
  if (ready) return;
  await findRegion(); await loadSets();
  ready = true;
  onReady();                               // cada página define render() y onReady()
}

const requestAccess = async () => useToken(await ws.extension.requestPermission("accesstoken"));

async function connect() {
  ws = await TrimbleConnectWorkspace.connect(window.parent, (event, arg) => {
    if (event === "extension.accessToken") guarded(() => useToken(arg.data));
  }, 30000);
  project = await ws.project.getProject();
}

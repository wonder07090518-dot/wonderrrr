// Animal Reporter server-side routing helper (mirrors roadkind-apple/Core/AuthorityRouter.swift).
// Used only to compute a *suggested* route hint for the owner's review email and receipt.
// Nothing here sends anything to any authority.

const CITY_ALIASES = {
  oakville: ['oakville', '奥克维尔', '奧克維爾', '奥克威尔', '奧克威爾', '奥克维尔市', '奧克維爾市'],
  toronto: ['toronto', '多伦多', '多倫多'],
  peel: ['peel', '皮尔区', '皮爾區', '皮尔地区']
};

export function foldCity(value) {
  return String(value || '')
    .normalize('NFKC')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[\u2019'\u0060\-_.,]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Returns 'oakville' | 'toronto' | 'peel' | null
export function canonicalCity(value) {
  const folded = foldCity(value);
  if (!folded) return null;
  for (const [canonical, aliases] of Object.entries(CITY_ALIASES)) {
    if (aliases.some(alias => folded.includes(foldCity(alias)))) return canonical;
  }
  return null;
}

export const ROUTE_HINTS = {
  emergency: { id: 'emergency', name: 'Emergency services (911)', officialContact: '911, only when human life is in immediate danger' },
  oakvilleWildlife: { id: 'oakville-hsomh', name: 'Humane Society of Oakville, Milton & Halton (HSOMH)', officialContact: '905-845-1551 / shelter@hsomh.ca (per Town of Oakville guidance)' },
  toronto311: { id: 'toronto-311', name: 'Toronto 311 / Animal Services', officialContact: '311' },
  peelRoads: { id: 'peel-road-operations', name: 'Peel Region Road Operations', officialContact: '311 or 905-791-7800 option 4' },
  ontarioMTO: { id: 'ontario-mto', name: 'Ontario Ministry of Transportation', officialContact: 'https://www.ontario.ca/page/ministry-transportation' },
  wildlifeHealth: { id: 'cwhc', name: 'Canadian Wildlife Health Cooperative', officialContact: 'https://cwhc-rcsf.ca/report_and_submit.php' },
  ontarioWildlifeRehabilitator: { id: 'ontario-wildlife-rehabilitator', name: 'Authorized Ontario wildlife rehabilitator', officialContact: 'https://www.ontario.ca/page/find-wildlife-rehabilitator' },
  localAnimalControl: { id: 'local-wildlife-or-animal-service', name: 'Local municipality or animal control', officialContact: 'local 311 / animal control' },
  provincialWildlife: { id: 'provincial-wildlife-service', name: 'Provincial or territorial wildlife service', officialContact: 'https://www.canada.ca/en/services/environment/wildlife-plants-species/wildlife-emergencies.html' },
  provincialRoads: { id: 'provincial-road-authority', name: 'Provincial or territorial road authority', officialContact: 'https://tc.canada.ca/en/road-transportation/motor-vehicle-safety/information-links' }
};

export function routeReport(report = {}) {
  if (report.immediateDanger === true) return { primary: [ROUTE_HINTS.emergency], secondary: [], isEmergency: true };
  const primary = [];
  const secondary = [];
  const ontario = report.provinceTerritory === 'ontario';
  const city = ontario ? canonicalCity(report.city) : null;
  const isOakville = city === 'oakville';
  const place = report.observationPlace || 'roadOrHighway';

  if (report.unusualIllness === true || report.status === 'illnessCluster') primary.push(ROUTE_HINTS.wildlifeHealth);

  if (report.status === 'injured') {
    if (isOakville) primary.push(ROUTE_HINTS.oakvilleWildlife);
    else if (ontario) primary.push(ROUTE_HINTS.ontarioWildlifeRehabilitator);
    else primary.push(ROUTE_HINTS.provincialWildlife);
    return { primary: unique(primary), secondary, isEmergency: false };
  }

  if (place !== 'roadOrHighway') {
    primary.push(isOakville ? ROUTE_HINTS.oakvilleWildlife : ROUTE_HINTS.localAnimalControl);
    secondary.push(ROUTE_HINTS.provincialWildlife);
  } else if (report.roadType === 'provincialHighway') {
    primary.push(ontario ? ROUTE_HINTS.ontarioMTO : ROUTE_HINTS.provincialRoads);
  } else if (city === 'toronto') {
    primary.push(ROUTE_HINTS.toronto311);
  } else if (city === 'peel') {
    primary.push(ROUTE_HINTS.peelRoads);
  } else if (isOakville) {
    primary.push(ROUTE_HINTS.oakvilleWildlife);
  } else {
    primary.push(ROUTE_HINTS.localAnimalControl);
  }
  return { primary: unique(primary), secondary: unique(secondary), isEmergency: false };
}

function unique(items) {
  return [...new Map(items.map(item => [item.id, item])).values()];
}

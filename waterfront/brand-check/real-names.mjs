// Real businesses, operators and sponsors that once appeared on Waterfront signs and were replaced
// with invented names (Dec 2026). The game shows no real brands (CLAUDE.md, "Content and taste
// rules"); brand-names.spec-node.mjs fails if any of these comes back in game-facing text.
// Add a name here whenever a real one is found and replaced. Matching is case-insensitive on whole
// words, so "Boudin" matches "BOUDIN BAKERY" but not an id like "boudin-at-wharf".
export const REPLACED_REAL_NAMES = Object.freeze([
  // Pier 41 and the ferry / tour operators
  'Blue & Gold', 'Blue and Gold Fleet', 'Cousins Maine Lobster', 'Big Bus', 'Bay Cruises & Ferries',
  'San Francisco Bay Cruises', 'Red & White Fleet', 'Red and White Fleet', 'Hornblower',
  // Businesses on signs and sight cards
  'Y Combinator', 'RH San Francisco', 'Corgi Cafe', 'Capital One', 'Heath Ceramics', 'Dandelion Chocolate',
  'Bi-Rite', 'Green Apple Books', 'Milliken', 'Verve Coffee', 'Original Joe', 'Bar Darling', 'Ristobar',
  'Marina Supermarket', 'Saint Frank', 'Safeway', 'Saigonese', 'Hillstone', 'Crab Station', "Fisherman's Grotto",
  "Alioto's", 'Pier 23 Cafe', 'SkyStar', 'Boudin', 'Franciscan Crab', "Frankie's Pier 43", 'Golden Eye Social',
  'City Lights', 'Vesuvio', 'Tosca Cafe', 'Mission Bowling', 'Marina Run Club', 'Argonaut Hotel', 'Blue Mermaid',
  'Cathay House', 'Crunch Fitness', 'Chaat Corner', 'Hard Rock', 'Aquarium of the Bay', 'Musée Mécanique',
  'Musee Mecanique', 'Hustler Club', 'Larry Flynt', 'American Conservatory Theater', 'Fabbro', 'Guinness',
  // Sponsors and landmark names that carry a brand
  'Oracle Park', 'San Francisco Giants', 'Coca-Cola', 'Ghirardelli', "Levi's", 'Levi Strauss', 'Salesforce',
  'Transamerica', 'Frisbee',
]);

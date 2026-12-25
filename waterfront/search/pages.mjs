// What search engines may list of fogcity.fun: these pages and no others. The build writes robots.txt and
// sitemap.xml from this list, and scripts/qa/waterfront/search-check.mjs holds the built and the live site to it.
export const SITE = 'https://fogcity.fun/';
export const PAGES = ['', 'about/', 'mac/', 'support/', 'privacy/'];
/** Test pages: they carry a noindex tag. A page that is not built is fine too. */
export const TEST_PAGES = ['race/'];

// Nothing is disallowed here on purpose. A search engine has to open a test page to see its noindex tag: a page that
// is blocked in robots.txt can still be listed when somebody links to it.
export const robotsText = () => `User-agent: *\nAllow: /\n\nSitemap: ${SITE}sitemap.xml\n`;
export const sitemapText = () => '<?xml version="1.0" encoding="UTF-8"?>\n' +
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
  PAGES.map(page => `  <url><loc>${SITE}${page}</loc></url>\n`).join('') + '</urlset>\n';

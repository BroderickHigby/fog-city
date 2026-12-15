// Only the built site has Vite's separate grid entry. Keep its CSS and module
// active, but park the game's module graph together so even the browser's
// speculative parser won't request Three.js when someone just wants the DMG.
export function deferRenderer(html) {
  const tags = [];
  const shell = html.replace(/<script\b[^>]*\bsrc="\.\/assets\/game-[\w-]+\.js"[^>]*><\/script>|<link\b[^>]*\brel="modulepreload"[^>]*>/g,
    tag => { tags.push(tag); return ''; });
  if (tags.filter(tag => tag.startsWith('<script')).length !== 1 ||
      !shell.includes('src="./assets/grid-') || !shell.includes('</head>')) {
    throw Error('Expected a separate grid and one waterfront game entry');
  }
  return shell.replace('</head>', '<template id="play-assets">\n' + tags.join('\n') + '\n</template>\n</head>');
}

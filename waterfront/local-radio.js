// Recordings for local listening are installed outside the tracked soundtrack.
export default import.meta.glob('./assets/radio/fog-city-music/*.mp3', {
  eager: true, import: 'default', query: '?url',
});

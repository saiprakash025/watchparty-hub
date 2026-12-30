// Returns the canonical embed URL, or '' if the value is not a YouTube embed URL.
const toEmbedUrl = (value) => {
  try {
    const u = new URL(value);
    const match = u.pathname.match(/^\/embed\/([A-Za-z0-9_-]{11})$/);
    const ok = u.protocol === 'https:' && u.hostname === 'www.youtube.com' && match;
    return ok ? `https://www.youtube.com/embed/${match[1]}` : '';
  } catch {
    return '';
  }
};

module.exports = { toEmbedUrl };

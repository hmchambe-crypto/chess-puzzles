// Hand-picked YouTube videos for each skill (the list is puzzles/videos.json).
// They open in YouTube, so they need an internet connection.

let library = null;

function load() {
  library ??= fetch(new URL('../puzzles/videos.json', import.meta.url))
    .then((res) => {
      if (!res.ok) throw new Error(`Could not load videos (${res.status})`);
      return res.json();
    })
    .catch((err) => {
      library = null;  // try again next time
      throw err;
    });
  return library;
}

const clock = (s) => {
  const h = Math.floor(s / 3600);
  const m = Math.floor(s / 60) % 60;
  const sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
};

function el(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text) node.textContent = text;
  return node;
}

function videoLink({ video, channel, start, why }) {
  const a = el('a', 'watch-link');
  a.href = `https://www.youtube.com/watch?v=${encodeURIComponent(video.id)}${start ? `&t=${start}s` : ''}`;
  a.target = '_blank';
  a.rel = 'noopener';
  const icon = el('span', 'watch-icon', '▶');
  icon.setAttribute('aria-hidden', 'true');
  const body = el('span', 'watch-body');
  const facts = [channel, video.seconds && clock(video.seconds), start && `starts at ${clock(start)}`];
  body.append(
    el('span', 'watch-title', video.title),
    el('span', 'watch-facts', facts.filter(Boolean).join(' · ')),
  );
  if (why) body.append(el('span', 'watch-why', why));
  a.append(icon, body);
  return a;
}

/** A "Watch" list for a skill id from js/skills.js, or null if it has no videos. */
export async function watchElement(skill) {
  const { channels, videos, skills } = await load();
  const picks = skills[skill] ?? [];
  if (!picks.length) return null;
  const box = el('div', 'watch-list');
  box.append(el('div', 'watch-head', 'Watch'));
  for (const pick of picks) {
    const video = videos.find((v) => v.id === pick.video);
    if (video) box.append(videoLink({ ...pick, video, channel: channels[video.channel]?.name }));
  }
  return box;
}

/** Fills every `<div class="watch" data-skill="fork">` inside root. */
export async function fillWatch(root = document) {
  await Promise.all([...root.querySelectorAll('.watch[data-skill]')].map(async (slot) => {
    const { skill } = slot.dataset;
    const list = await watchElement(skill).catch(() => null);
    if (slot.dataset.skill !== skill) return;  // the card moved on to another skill meanwhile
    slot.replaceChildren(...(list ? [list] : []));
  }));
}

const shapes = {
  aperture:
    '<circle cx="12" cy="12" r="9"/><path d="m9 3 5 8m7-1-9 1m6 8-4-8m-5 10 5-8M3 14l9-1m-7-8 5 8"/>',
  observe:
    '<circle cx="12" cy="12" r="7"/><ellipse cx="12" cy="12" rx="11" ry="3.7" transform="rotate(-30 12 12)"/>',
  systems: '<path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5"/>',
  flight: '<path d="M3 14 21 3l-6 18-3-8-9 1Zm9-1 9-10"/>',
  book: '<path d="M5 4h13a1 1 0 0 1 1 1v15H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm-1 13c.5-1 1-1 2-1h13M8 8h7"/>',
  settings:
    '<path d="m10 3-.6 2.1-2 .9-2-.7-2 3.5 1.6 1.6v2.3L3.4 15l2 3.5 2.2-.6 1.9 1 .5 2.1h4l.5-2.1 2-1 2 .6 2.1-3.5-1.6-2v-2.3l1.6-1.8-2-3.5-2.1.7-2-.9L14 3Z"/><circle cx="12" cy="12" r="3"/>',
  focus: '<path d="M8 4H4v4m12-4h4v4M4 16v4h4m12-4v4h-4"/><circle cx="12" cy="12" r="3"/>',
  orbits:
    '<ellipse cx="12" cy="12" rx="10" ry="6" transform="rotate(-30 12 12)"/><circle cx="12" cy="12" r="2"/><path d="m16 5 2-2"/>',
  drag: '<path d="m7 13-1-1.5c-1.2-1.5-3-.3-2.1 1.4l3.2 5.5Q8 20 10 20h4q3 0 4-3l1-5.4c.4-1.7-1.5-2.2-2-1l-.1-1c0-1.7-2.2-1.9-2.5-.3v-.4c-.1-1.5-2-1.7-2.7-.3V5c0-2-2.6-2-2.6 0v8"/>',
  minus: '<path d="M5 12h14"/>',
  plus: '<path d="M5 12h14m-7-7v14"/>',
  left: '<path d="m14 6-6 6 6 6"/>',
  right: '<path d="m10 6 6 6-6 6"/>',
  activity: '<path d="M2 13h5l3-8 4 14 3-8 2 2h3"/>',
  mass: '<path d="m6 8-3 12h18L18 8H6Z"/><circle cx="12" cy="6" r="3"/>',
  radius: '<circle cx="12" cy="12" r="8.8"/><path d="m12 12 6-6m-5 0h5v5"/>',
  gravity: '<path d="M12 3v12m-4-4 4 4 4-4M4 19q8-3 16 0"/>',
  density: '<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Zm-8 4.5 8 4.5 8-4.5M12 12v9"/>',
  sliders:
    '<path d="M3 6h6m4 0h8M3 12h12m4 0h2M3 18h3m4 0h11"/><circle cx="11" cy="6" r="2"/><circle cx="17" cy="12" r="2"/><circle cx="8" cy="18" r="2"/>',
  compare: '<path d="M3 7h16m-4-4 4 4-4 4M21 17H5m4 4-4-4 4-4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  play: '<path d="m8 5 11 7-11 7z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M8 6v12m8-12v12" stroke-width="3.4"/>',
  step: '<path d="m6 6 9 6-9 6zM18 5v14"/>',
  x: '<path d="m6 6 12 12M18 6 6 18"/>',
  save: '<path d="M5 3h12l3 3v15H4V3h1Zm2 0v6h9V3M7 21v-8h10v8"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  check: '<path d="m4 13 5 5L20 6"/>',
  spark: '<path d="m12 2 2.2 7.8L21 12l-6.8 2.2L12 22l-2.2-7.8L3 12l6.8-2.2z"/>',
  trash: '<path d="M4 6h16M7 6l1 15h8l1-15M9 6V3h6v3"/>',
  rewind: '<path d="M4 11a8 8 0 1 1 1 7M4 4v7h7"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v.4"/>',
};
export function icon(name) {
  return (
    '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round">' +
    (shapes[name] || '') +
    '</svg>'
  );
}
export function iconsIn(root) {
  root.querySelectorAll('i[data-icon]').forEach((i) => {
    i.innerHTML = icon(i.dataset.icon);
  });
}

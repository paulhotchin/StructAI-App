// Scrolls the highlighted (".active") item of a list into view, inside the list and the page scroll area.
export function scrollActiveIntoView(containerSelector) {
  const c = document.querySelector(containerSelector);
  const el = c && c.querySelector('.active');
  if (el) el.scrollIntoView({ block: 'nearest' });
}

/** Escape HTML to prevent XSS */
function esc(s) {
  if (!s) return '';
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

/** Check if an ISO date string is in the past (end of day) */
function isDatePast(iso) {
  if (!iso) return false;
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d, 23, 59, 59) < new Date();
}

/** Check if an ISO date string is today (local timezone) */
function isDateToday(iso) {
  if (!iso) return false;
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  return iso.slice(0, 10) === today;
}

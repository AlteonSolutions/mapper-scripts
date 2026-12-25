// Runs in <head>, before the page paints, so a dark-mode user never sees a
// white flash. The choice is kept in this browser only; with none made, the
// system setting decides.
(function () {
    var t = null;
    try { t = localStorage.getItem('theme'); } catch (e) { /* private mode */ }
    if (t !== 'dark' && t !== 'light') t = window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', t);
})();

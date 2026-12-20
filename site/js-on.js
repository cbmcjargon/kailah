// Kailah Wallet marketing site: runs in the head, before the page is drawn.
// It marks the page as one where scripts run, and only then does styles.css
// hide the sections main.js fades in as they scroll into view. With scripts
// off or blocked this never runs, and every section simply shows.
document.documentElement.classList.add('js')

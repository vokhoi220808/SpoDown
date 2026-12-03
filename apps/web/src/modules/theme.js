export function applyStudioTheme(themeName, selectEl = null) {
  document.documentElement.setAttribute('data-theme', themeName);
  localStorage.setItem('spodown-theme', themeName);
  if (selectEl) selectEl.value = themeName;
}

export function applyThemeColor(rgb) {
  const root = document.documentElement;
  if (rgb && Number.isFinite(rgb.r)) {
    root.style.setProperty('--theme-r', String(rgb.r));
    root.style.setProperty('--theme-g', String(rgb.g));
    root.style.setProperty('--theme-b', String(rgb.b));
  } else {
    root.style.setProperty('--theme-r', '30');
    root.style.setProperty('--theme-g', '215');
    root.style.setProperty('--theme-b', '96');
  }
}

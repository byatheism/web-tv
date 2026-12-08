(() => {
  const key = 'web-tv:theme';
  const themes = new Set(['journal', 'timeline']);
  const root = document.documentElement;
  let theme = 'timeline';
  try {
    const saved = localStorage.getItem(key);
    if (themes.has(saved)) theme = saved;
  } catch {}
  root.dataset.theme = theme;

  document.addEventListener('DOMContentLoaded', () => {
    const buttons = [...document.querySelectorAll('#theme-switch [data-theme-option]')];
    const reflect = () => buttons.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.themeOption === theme)));
    for (const button of buttons) button.addEventListener('click', () => {
      theme = button.dataset.themeOption;
      root.dataset.theme = theme;
      reflect();
      try { localStorage.setItem(key, theme); } catch {}
    });
    reflect();
  }, {once:true});
})();

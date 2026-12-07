(() => {
  const key = 'web-tv:theme';
  const themes = new Set(['cinema', 'journal', 'timeline']);
  const root = document.documentElement;
  let theme = 'cinema';
  try {
    const saved = localStorage.getItem(key);
    if (themes.has(saved)) theme = saved;
  } catch {}
  root.dataset.theme = theme;

  document.addEventListener('DOMContentLoaded', () => {
    const buttons = [...document.querySelectorAll('#theme-switch [data-theme-option]')];
    const scroll = document.getElementById('timeline-scroll');
    const left = document.getElementById('timeline-left');
    const right = document.getElementById('timeline-right');
    const short = scroll.closest('.guide');
    const controls = short.querySelector('.timeline-controls');
    function syncTimeline() {
      const timeline = root.dataset.theme === 'timeline' && short.dataset.hasTimeline === 'true';
      const max = scroll.scrollWidth - scroll.clientWidth;
      const canScroll = timeline && max > 1;
      controls.classList.toggle('can-scroll', canScroll);
      if (canScroll) scroll.tabIndex = 0;
      else scroll.removeAttribute('tabindex');
      if (timeline) {
        scroll.setAttribute('role','region');
        scroll.setAttribute('aria-label','Шкала программы передач');
      } else {
        scroll.removeAttribute('role');
        scroll.removeAttribute('aria-label');
      }
      left.disabled = scroll.scrollLeft <= 1;
      right.disabled = scroll.scrollLeft >= max - 1;
    }
    const reflect = () => buttons.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.themeOption === theme)));
    for (const button of buttons) button.addEventListener('click', () => {
      theme = button.dataset.themeOption;
      root.dataset.theme = theme;
      reflect();
      try { localStorage.setItem(key, theme); } catch {}
      syncTimeline();
    });
    const behavior = () => matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth';
    for (const [b,d] of [[left,-1],[right,1]]) {
      b.addEventListener('click', () => scroll.scrollBy({left: scroll.clientWidth * .72 * d, behavior: behavior()}));
    }
    scroll.addEventListener('scroll', syncTimeline, {passive:true});
    window.addEventListener('resize', syncTimeline, {passive:true});
    short.addEventListener('doc-tv:timeline-layout', syncTimeline);
    reflect();
    syncTimeline();
  }, {once:true});
})();

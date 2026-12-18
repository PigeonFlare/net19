globalThis.net19Theme = {
  later: /^(?:snowcast|weather labs|alexa skill|sitemap|mission|atmosphere|community guidelines|hurricane season|el ni[ñn]o|fall outlook|tornadoes|health & wellness|wildfires|fall travel|home & garden|search news)(?:external link)?$/i,
  detect: () => document.documentElement.classList.contains('dark') ? 'dark' : 'light',
  watch: ['class'],
};
net19.watch(() => {
  const root = document.documentElement, on = !!document.querySelector('main#main-content-wrapper > header');
  if (root.hasAttribute('data-n19-wx-hero') !== on) root.toggleAttribute('data-n19-wx-hero', on);
});

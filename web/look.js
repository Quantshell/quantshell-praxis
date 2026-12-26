// Sets the look before the page is drawn, so that it never flashes in another one.
{
  const look = localStorage.getItem('look');
  document.documentElement.dataset.look = ['dark', 'classic'].includes(look) ? look : 'light';
}

export function droppedImageSources(data: DataTransfer) {
  // A linked thumbnail's URI list often contains the page, not the image.
  const template = document.createElement('template');
  template.innerHTML = data.getData('text/html');
  const img = template.content.querySelector('img');
  const link = data.getData('text/uri-list').split(/\r?\n/).find(line => line && !line.startsWith('#'));
  const sources = [img?.getAttribute('src'), img?.getAttribute('data-src'), link,
    data.getData('text/x-moz-url').split('\n')[0], data.getData('text/plain')];
  return [...new Set(sources.map(value => value?.trim() || '').map(url => url.startsWith('//') ? 'https:' + url : url)
    .filter(url => /^https?:\/\//i.test(url) ||
      (url.length <= 16 * 1024 * 1024 + 64 && /^data:image\/(png|jpeg|gif|webp|avif);base64,/i.test(url))))].slice(0, 3);
}

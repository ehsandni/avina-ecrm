/* Prepare the reference airline mark without the white rectangle from uploads. */
(function () {
  'use strict';
  const cache = new Map();
  function clearBackground(image) {
    const { width, height, data } = image;
    const seen = new Uint8Array(width * height), queue = [];
    const visit = (index) => {
      if (seen[index]) return;
      seen[index] = 1;
      const offset = index * 4;
      if (data[offset + 3] === 0 || Math.min(data[offset], data[offset + 1], data[offset + 2]) >= 245) queue.push(index);
    };
    for (let x = 0; x < width; x++) { visit(x); visit((height - 1) * width + x); }
    for (let y = 0; y < height; y++) { visit(y * width); visit(y * width + width - 1); }
    for (let i = 0; i < queue.length; i++) {
      const index = queue[i], x = index % width, y = Math.floor(index / width);
      data[index * 4 + 3] = 0;
      if (x) visit(index - 1); if (x + 1 < width) visit(index + 1);
      if (y) visit(index - width); if (y + 1 < height) visit(index + width);
    }
  }
  async function transparent(src) {
    if (!cache.has(src)) cache.set(src, (async () => {
      const image = new Image(); image.src = src; await image.decode();
      if (image.naturalWidth * image.naturalHeight > 4000000) return src;
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
      const context = canvas.getContext('2d'); context.drawImage(image, 0, 0);
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
      clearBackground(pixels); context.putImageData(pixels, 0, 0);
      return canvas.toDataURL('image/png');
    })().catch(() => src));
    return cache.get(src);
  }
  function isAirtour(name) {
    const carrier = String(name || '').normalize('NFKC').toLowerCase().replace(/ي/g, 'ی').replace(/[^\p{L}\p{N}]/gu, '');
    return /^(?:b9|irb)$/.test(carrier) ||
      /^(?:(?:شرکتهواپیمایی|هواپیمایی)?ایرانایرتور|iranairtour(?:airlines?)?)$/.test(carrier.replace(/^(?:b9|irb)|(?:b9|irb)$/g, ''));
  }
  async function prepare(data) {
    if (!data.template?.startsWith('kuala-')) return data;
    const airtour = isAirtour(data.airline);
    const src = data.airlineLogo || (airtour ? 'assets/iran-airtour.png' : '');
    return src ? { ...data, airlineLogo: await transparent(src) } : data;
  }
  window.PackageAirlineLogo = { prepare, clearBackground, isAirtour };
})();

/* Only the exported deck, its images, and optional video are needed on Pages. */
(async () => {
  for (const figure of document.querySelectorAll('.public-presentation')) {
    const frame = figure.querySelector('iframe'), video = figure.querySelector('video');
    const deck = new URL(frame.dataset.deck, document.baseURI);
    const prev = figure.querySelector('[data-prev]'), next = figure.querySelector('[data-next]');
    const output = figure.querySelector('[data-page]'), toggle = figure.querySelector('[data-switch]');
    const count = Number(figure.dataset.pages);
    let index = 0;
    function paint() {
      prev.disabled = index === 0; next.disabled = index === count - 1;
      output.textContent = (index + 1) + ' / ' + count;
    }
    function show(page) {
      index = Math.max(0, Math.min(count - 1, page)); paint();
      frame.contentWindow.postMessage({type:'presentation-slide', index, theme:document.documentElement.dataset.theme}, '*');
    }
    prev.onclick = () => show(index - 1);
    next.onclick = () => show(index + 1);
    window.addEventListener('message', event => {
      if (event.source !== frame.contentWindow || event.data?.type !== 'presentation-position') return;
      const page = event.data.index;
      if (Number.isInteger(page) && page >= 0 && page < count) { index = page; paint(); }
    });
    if (video) toggle.onclick = () => {
      const movie = video.hidden;
      if (!movie) video.pause();
      video.hidden = !movie; frame.hidden = movie;
      prev.hidden = next.hidden = output.hidden = movie;
      toggle.textContent = movie ? 'スライドを見る' : '動画を見る';
    };
    frame.addEventListener('load', () => show(index));
    window.addEventListener('explainer-theme-change', () => show(index));
    paint();
    try {
      // A sandboxed WebKit document has an opaque origin. Bind its image policy
      // to the current static asset directory (either the preview or Pages).
      const response = await fetch(deck);
      if (!response.ok) throw new Error('deck unavailable');
      const doc = new DOMParser().parseFromString(await response.text(), 'text/html');
      const policy = doc.querySelector('meta[http-equiv="Content-Security-Policy" i]');
      if (policy && /\bimg-src 'self' data:(?=;|$)/.test(policy.content)) {
        const directory = new URL('.', deck).href.replaceAll(';', '%3B');
        policy.content = policy.content.replace("img-src 'self' data:", "img-src " + directory + " data:");
        for (const img of doc.querySelectorAll('img[src]')) img.src = new URL(img.getAttribute('src'), deck).href;
        frame.srcdoc = '<!doctype html>' + doc.documentElement.outerHTML;
      } else frame.src = deck.href;
    } catch {
      const message = document.createElement('p');
      message.textContent = 'スライドを読み込めませんでした。「スライドを開く」から確認できます。';
      frame.after(message);
    }
  }
})();

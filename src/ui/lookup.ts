// "What's this?": look up a spot in the real world. OpenStreetMap's Nominatim names the place
// (and often knows its Wikipedia article), Wikipedia gives the summary and nearby articles,
// Wikimedia Commons gives photos taken there. No keys needed; everything is fetched on demand,
// only when the player asks.

export interface LocalHint { building?: string; poi?: string }

interface Summary { title: string; extract: string; thumb?: string; url: string; lang: string }
interface Nearby { title: string; dist: number; lang: string }

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

async function getJson(url: string, signal: AbortSignal) {
  const r = await fetch(url, { signal, headers: { Accept: 'application/json' } });
  if (!r.ok) throw new Error(`${r.status}`);
  return r.json();
}

async function summary(lang: string, title: string, signal: AbortSignal): Promise<Summary | null> {
  try {
    const j = await getJson(`https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`, signal);
    if (!j.extract) return null;
    return { title: j.title, extract: j.extract, thumb: j.thumbnail?.source, url: j.content_urls?.desktop?.page ?? `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(title)}`, lang };
  } catch { return null; }
}

/** the English article for a tagged one ("it:Vittoriano"), else the tagged one itself */
async function fromTag(tag: string, signal: AbortSignal): Promise<Summary | null> {
  const m = /^([a-z-]{2,12}):(.+)$/.exec(tag);
  const lang = m ? m[1] : 'en', title = m ? m[2] : tag;
  if (lang !== 'en') {
    try {
      const j = await getJson(`https://${lang}.wikipedia.org/w/api.php?action=query&prop=langlinks&lllang=en&titles=${encodeURIComponent(title)}&format=json&origin=*`, signal);
      const p = Object.values(j.query?.pages ?? {})[0] as { langlinks?: { '*': string }[] } | undefined;
      const en = p?.langlinks?.[0]?.['*'];
      if (en) { const s = await summary('en', en, signal); if (s) return s; }
    } catch { /* fall back to the local article */ }
  }
  return summary(lang, title, signal);
}

async function fromWikidata(q: string, signal: AbortSignal): Promise<Summary | null> {
  try {
    const j = await getJson(`https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${encodeURIComponent(q)}&props=sitelinks&format=json&origin=*`, signal);
    const links = j.entities?.[q]?.sitelinks ?? {};
    if (links.enwiki) return summary('en', links.enwiki.title, signal);
    const any = Object.keys(links).find((k) => /^[a-z]{2,3}wiki$/.test(k));
    return any ? summary(any.slice(0, -4), links[any].title, signal) : null;
  } catch { return null; }
}

export class WhatsThis {
  readonly el: HTMLElement;
  private body: HTMLElement;
  private ctl: AbortController | null = null;
  onClose: () => void = () => {};

  constructor(parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'wt hidden';
    this.el.innerHTML = '<div class="wtcard"><button class="wtx" title="Close">✕</button><div class="wthead">WHAT\'S HERE</div><div class="wtbody"></div></div>';
    this.body = this.el.querySelector('.wtbody')!;
    this.el.querySelector('.wtx')!.addEventListener('click', () => this.close());
    this.el.addEventListener('click', (e) => { if (e.target === this.el) this.close(); });
    // keep game input (and the pause menu) from seeing clicks and keys meant for the card
    for (const ev of ['pointerdown', 'pointerup', 'wheel', 'touchstart', 'keydown']) this.el.addEventListener(ev, (e) => { if ((e as KeyboardEvent).key !== 'Escape') e.stopPropagation(); });
    parent.appendChild(this.el);
  }

  get isOpen() { return !this.el.classList.contains('hidden'); }

  close() {
    this.ctl?.abort(); this.ctl = null;
    if (!this.isOpen) return;
    this.el.classList.add('hidden');
    this.onClose();
  }

  async open(lat: number, lon: number, local: LocalHint = {}) {
    this.ctl?.abort();
    const ctl = new AbortController(); this.ctl = ctl;
    const signal = ctl.signal;
    this.el.classList.remove('hidden');
    const ll = `${lat.toFixed(5)},${lon.toFixed(5)}`;
    const links = (wiki?: string) => `<div class="wtlinks">
      ${wiki ? `<a href="${esc(wiki)}" target="_blank" rel="noopener">WIKIPEDIA ↗</a>` : ''}
      <a href="https://www.google.com/maps/search/?api=1&query=${ll}" target="_blank" rel="noopener">GOOGLE MAPS ↗</a>
      <a href="https://www.openstreetmap.org/?mlat=${lat.toFixed(6)}&mlon=${lon.toFixed(6)}#map=19/${lat.toFixed(6)}/${lon.toFixed(6)}" target="_blank" rel="noopener">OSM ↗</a></div>`;
    const localLine = local.building || local.poi ? `<div class="wtlocal">${esc([local.building, local.poi].filter(Boolean).join(' · '))}</div>` : '';
    this.body.innerHTML = `${localLine}<div class="wtload">looking it up…</div>${links()}`;

    const lang = (navigator.language || 'en').slice(0, 2);
    const place = getJson(`https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lon}&format=jsonv2&zoom=18&extratags=1&namedetails=1&accept-language=${lang},en`, signal).catch(() => null);
    const near = getJson(`https://en.wikipedia.org/w/api.php?action=query&list=geosearch&gscoord=${lat}|${lon}&gsradius=400&gslimit=8&format=json&origin=*`, signal)
      .then((j) => ((j.query?.geosearch ?? []) as { title: string; dist: number }[]).map((g) => ({ title: g.title, dist: g.dist, lang: 'en' })) as Nearby[]).catch(() => [] as Nearby[]);
    const photos = getJson(`https://commons.wikimedia.org/w/api.php?action=query&generator=geosearch&ggscoord=${lat}|${lon}&ggsradius=60&ggsnamespace=6&ggslimit=12&prop=imageinfo&iiprop=url&iiurlwidth=320&format=json&origin=*`, signal)
      .then((j) => (Object.values(j.query?.pages ?? {}) as { title: string; index?: number; imageinfo?: { thumburl: string; descriptionurl: string }[] }[])
        .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
        .filter((p) => /\.(jpe?g|png|webp)$/i.test(p.title) && p.imageinfo?.[0]?.thumburl)
        .slice(0, 6).map((p) => ({ src: p.imageinfo![0].thumburl, href: p.imageinfo![0].descriptionurl, title: p.title.replace(/^File:/, '').replace(/\.[a-z]+$/i, '') })))
      .catch(() => [] as { src: string; href: string; title: string }[]);

    const pl = await place;
    if (signal.aborted) return;
    const tags = (pl?.extratags ?? {}) as Record<string, string>;
    let art: Summary | null = null;
    if (tags.wikipedia) art = await fromTag(tags.wikipedia, signal);
    if (!art && tags.wikidata) art = await fromWikidata(tags.wikidata, signal);
    const nb = await near;
    // nothing tagged: the nearest article, if it's really close
    if (!art && nb[0] && nb[0].dist < 70) art = await summary('en', nb[0].title, signal);
    const ph = await photos;
    if (signal.aborted) return;

    const name = pl?.namedetails?.name ?? pl?.name ?? '';
    const enName = pl?.namedetails?.['name:en'];
    const kind = pl ? String(pl.type ?? pl.category ?? '').replace(/_/g, ' ') : '';
    const addr = pl?.address ? [pl.address.road, pl.address.suburb ?? pl.address.quarter ?? pl.address.neighbourhood, pl.address.city ?? pl.address.town ?? pl.address.village, pl.address.country].filter(Boolean).join(', ') : '';
    const title = art?.title ?? (enName || name || addr.split(',')[0] || 'Somewhere');
    const sub = [name && name !== title ? name : '', kind && kind !== 'yes' ? kind : ''].filter(Boolean).join(' · ');
    const imgs = [...(art?.thumb ? [{ src: art.thumb, href: art.url, title: art.title }] : []), ...ph].slice(0, 6);
    const others = nb.filter((n) => n.title !== art?.title).slice(0, 5);
    this.body.innerHTML = `
      ${localLine}
      <div class="wttitle">${esc(title)}</div>
      ${sub ? `<div class="wtsub">${esc(sub)}</div>` : ''}
      ${addr ? `<div class="wtaddr">${esc(addr)}</div>` : ''}
      ${imgs.length ? `<div class="wtphotos">${imgs.map((i) => `<a href="${esc(i.href)}" target="_blank" rel="noopener" title="${esc(i.title)}"><img src="${esc(i.src)}" alt="${esc(i.title)}" loading="lazy"></a>`).join('')}</div>` : ''}
      ${art ? `<div class="wtext">${esc(art.extract)}</div>` : '<div class="wtext dim">No Wikipedia article for this exact spot.</div>'}
      ${links(art?.url)}
      ${others.length ? `<div class="wtnear"><div class="wtnh">NEARBY ON WIKIPEDIA</div>${others.map((o) => `<button data-t="${esc(o.title)}">${esc(o.title)} <span>${Math.round(o.dist)} m</span></button>`).join('')}</div>` : ''}
      <div class="wtcred">OpenStreetMap Nominatim · Wikipedia · Wikimedia Commons</div>`;
    for (const b of this.body.querySelectorAll<HTMLButtonElement>('.wtnear button')) {
      b.addEventListener('click', () => void this.showArticle(b.dataset.t!, lat, lon, local));
    }
  }

  /** swap the card to another nearby article */
  private async showArticle(title: string, lat: number, lon: number, local: LocalHint) {
    this.ctl?.abort();
    const ctl = new AbortController(); this.ctl = ctl;
    const art = await summary('en', title, ctl.signal);
    if (!art || ctl.signal.aborted) return;
    const t = this.body.querySelector('.wttitle'), x = this.body.querySelector('.wtext'), l = this.body.querySelector('.wtlinks a');
    if (t) t.textContent = art.title;
    for (const s of this.body.querySelectorAll('.wtsub, .wtaddr')) s.remove();
    if (x) { x.textContent = art.extract; x.classList.remove('dim'); }
    const ph = this.body.querySelector('.wtphotos');
    if (art.thumb) {
      const a = `<a href="${esc(art.url)}" target="_blank" rel="noopener"><img src="${esc(art.thumb)}" alt=""></a>`;
      if (ph) ph.insertAdjacentHTML('afterbegin', a); else this.body.querySelector('.wtext')?.insertAdjacentHTML('beforebegin', `<div class="wtphotos">${a}</div>`);
    }
    if (l && l.textContent?.startsWith('WIKIPEDIA')) (l as HTMLAnchorElement).href = art.url;
    else this.body.querySelector('.wtlinks')?.insertAdjacentHTML('afterbegin', `<a href="${esc(art.url)}" target="_blank" rel="noopener">WIKIPEDIA ↗</a>`);
    void lat; void lon; void local;
  }
}

// Гра без мережі (v188). Важкі файли (index.wasm, index.pck) мають у адресі номер збірки (?v=…), тож беруться з телефона
// одразу, без перекачування. Сторінка завжди спершу з мережі: нова версія приходить без зайвого перезавантаження.
// Стара версія лишається на телефоні, доки нова не завантажиться вся: обірваний зв'язок не лишає без гри.
const V = '193';
const CACHE = 'popelyshche';
const DATA = ['index.wasm', 'index.pck'];
const SMALL = ['index.js', 'index.audio.worklet.js'];
const EXTRA = ['index.icon.png', 'index.apple-touch-icon.png', 'index.png', 'index.manifest.json', 'index.offline.html'];

const at = (n) => new URL(n, self.registration.scope).href;
const page = (v) => at('page?v=' + v);

self.addEventListener('install', (e) => {
	self.skipWaiting();
	e.waitUntil(caches.open(CACHE).then((c) => Promise.all(EXTRA.map((n) => c.add(at(n)).catch(() => null)))));
});

self.addEventListener('activate', (e) => {
	e.waitUntil(caches.keys()
		.then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
		.then(() => self.clients.claim()));
});

async function whole(c, v) {          // чи є на телефоні вся збірка v
	const got = await Promise.all(DATA.concat(SMALL).map((n) => c.match(at(n + '?v=' + v))));
	return got.every((r) => r) && !!(await c.match(page(v)));
}

async function tidy(c, v) {          // збірка v уся на місці: старші більше не потрібні
	if (!(await whole(c, v))) return;
	for (const r of await c.keys()) {
		const o = new URL(r.url).searchParams.get('v');
		if (o && o !== v) await c.delete(r);
	}
}

async function latest(c) {
	const vs = (await c.keys()).filter((r) => new URL(r.url).pathname.endsWith('/page')).map((r) => new URL(r.url).searchParams.get('v'));
	for (const v of vs.reverse()) if (await whole(c, v)) return v;
	return '';
}

async function openPage(req) {
	const c = await caches.open(CACHE);
	const have = await latest(c);
	const net = fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' }).then(async (r) => {
		if (r.ok) {
			const t = await r.clone().text();
			const m = t.match(/name="build" content="([^"]+)"/);
			if (m) await c.put(page(m[1]), r.clone());
		}
		return r;
	});
	if (!have) return net.catch(async () => (await c.match(at('index.offline.html'))) || Response.error());
	const saved = () => c.match(page(have));
	const slow = new Promise((ok) => setTimeout(ok, 4000)).then(saved);
	return Promise.race([net.then((r) => (r.ok ? r : saved())).catch(saved), slow]);
}

async function openFile(e) {
	const c = await caches.open(CACHE);
	const had = await c.match(e.request.url);
	if (had) return had;
	const r = new URL(e.request.url).pathname.endsWith('/page') ? await fetch(at(''), { cache: 'no-cache' }) : await fetch(e.request);
	if (r.ok && r.status === 200) {
		e.waitUntil(c.put(e.request.url, r.clone()).then(() => tidy(c, new URL(e.request.url).searchParams.get('v'))).catch(() => null));
	}
	return r;
}

self.addEventListener('fetch', (e) => {
	if (e.request.method !== 'GET') return;
	const u = new URL(e.request.url);
	if (!u.href.startsWith(self.registration.scope)) return;
	if (e.request.mode === 'navigate') {
		e.respondWith(openPage(e.request));
	} else if (u.searchParams.has('v')) {
		e.respondWith(openFile(e));
	} else if (EXTRA.some((n) => u.pathname.endsWith('/' + n))) {
		e.respondWith(fetch(e.request).catch(() => caches.match(e.request.url).then((r) => r || Response.error())));
	}
});

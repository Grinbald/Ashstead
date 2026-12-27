// Гра без мережі (v188, частинами з v194). Сторінка несе перелік своїх файлів (<meta name="files">), і в назві чи адресі кожного
// є відбиток вмісту: незмінене береться з телефона, качається лише нове. Сторінка завжди спершу з мережі.
// Стара версія лишається на телефоні, доки нова не завантажиться вся: обірваний зв'язок не лишає без гри.
const CACHE = 'popelyshche';
const EXTRA = ['index.icon.png', 'index.apple-touch-icon.png', 'index.png', 'index.en.png', 'index.manifest.json', 'index.manifest.en.json', 'index.offline.html'];

const at = (n) => new URL(n, self.registration.scope).href;
const page = (v) => at('page?v=' + v);
const isPage = (u) => new URL(u).pathname.endsWith('/page');
const isPart = (u) => /-[0-9a-f]{10}\.pck$/.test(u.pathname);

self.addEventListener('install', (e) => {
	self.skipWaiting();
	e.waitUntil(caches.open(CACHE).then((c) => Promise.all(EXTRA.map((n) => c.add(at(n)).catch(() => null)))));
});

self.addEventListener('activate', (e) => {
	e.waitUntil(caches.keys()
		.then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
		.then(() => self.clients.claim()));
});

async function files(r, u) {          // адреси всіх файлів збірки, чия це сторінка; «a|b» — однакове кількома мовами, досить будь-якого
	const m = (await r.clone().text()).match(/name="files" content='([^']+)'/);
	const v = new URL(u).searchParams.get('v');
	return (m ? JSON.parse(m[1]) : ['index.wasm', 'index.pck', 'index.js', 'index.audio.worklet.js'].map((n) => n + '?v=' + v)).map((n) => n.split('|').map(at));
}

async function pages(c) {          // збережені збірки, новіші спершу: [адреса сторінки, її файли, чи всі на телефоні]
	const keys = (await c.keys()).map((r) => r.url), have = new Set(keys), out = [];
	for (const u of keys.filter(isPage).reverse()) {
		const l = await files(await c.match(u), u);
		out.push([u, l, l.every((f) => f.some((x) => have.has(x)))]);
	}
	return out;
}

async function tidy(c) {          // найновіша ціла збірка на місці: старше за неї більше не потрібне
	const all = await pages(c), i = all.findIndex((p) => p[2]);
	if (i < 0) return;
	const keep = new Set(EXTRA.map(at));
	for (const p of all.slice(0, i + 1)) [p[0], ...p[1].flat()].forEach((u) => keep.add(u));
	for (const r of await c.keys()) if (!keep.has(r.url)) await c.delete(r);
}

async function openPage(req) {
	const c = await caches.open(CACHE);
	const have = ((await pages(c)).find((p) => p[2]) || [''])[0];
	const net = fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' }).then(async (r) => {
		if (r.ok) {
			const m = (await r.clone().text()).match(/name="build" content="([^"]+)"/);
			if (m) {
				await c.delete(page(m[1]));          // щоб остання відкрита збірка стояла в кінці
				await c.put(page(m[1]), r.clone());
			}
		}
		return r;
	});
	if (!have) return net.catch(async () => (await c.match(at('index.offline.html'))) || Response.error());
	const saved = () => c.match(have);
	const slow = new Promise((ok) => setTimeout(ok, 4000)).then(saved).then((r) => r || net);
	return Promise.race([net.then((r) => (r.ok ? r : saved())).catch(saved), slow]);
}

async function openFile(e) {
	const c = await caches.open(CACHE);
	const had = await c.match(e.request.url);
	if (had) {
		if (isPage(e.request.url)) e.waitUntil(tidy(c).catch(() => null));
		return had;
	}
	const r = isPage(e.request.url) ? await fetch(at(''), { cache: 'no-cache' }) : await fetch(e.request);
	if (r.ok && r.status === 200) {
		e.waitUntil(c.put(e.request.url, r.clone()).then(() => tidy(c)).catch(() => null));
	}
	return r;
}

self.addEventListener('fetch', (e) => {
	if (e.request.method !== 'GET') return;
	const u = new URL(e.request.url);
	if (!u.href.startsWith(self.registration.scope)) return;
	if (e.request.mode === 'navigate') {
		e.respondWith(openPage(e.request));
	} else if (u.searchParams.has('v') || isPart(u)) {
		e.respondWith(openFile(e));
	} else if (EXTRA.some((n) => u.pathname.endsWith('/' + n))) {
		e.respondWith(fetch(e.request).catch(() => caches.match(e.request.url).then((r) => r || Response.error())));
	}
});

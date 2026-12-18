/*
 * Jellyfin Hover Preview - standalone Jellyfin Web enhancement.
 * Inspired by the hover UI in ParticularFlix/JMSFusion; this is a clean-room implementation.
 * Works with authenticated Jellyfin Web sessions. Does not require JMSFusion.
 * Reference project: https://github.com/hebolysouza/ParticularFlix-JMSFusion
 */
(() => {
    'use strict';
    if (window.__sanctuaryHoverPreviewInstalled)
        return;
    window.__sanctuaryHoverPreviewInstalled = true;
    const OPTIONS = {
        delayMs: 550,
        trailerDelayMs: 50,
        width: 420,
        previewMuted: true,
        trailerAutoplay: true,
        trailerControls: true,
        cacheTtlMs: 5 * 60 * 1000,
        maxCacheEntries: 160
    };
    const config = window.__hoverPreviewConfig || {};
    const enabled = key => config[key] !== false;
    for (const [key, prop] of [['DelayMs', 'delayMs'], ['TrailerDelayMs', 'trailerDelayMs'], ['CloseDelayMs', 'closeDelayMs'], ['AnimationMs', 'animationMs']]) {
        const n = Number(config[key] ?? ({ closeDelayMs: 250, animationMs: 150 }[prop] ?? OPTIONS[prop]));
        OPTIONS[prop] = Number.isFinite(n) ? Math.max(0, Math.min(10000, n)) : 150;
    }
    const color = (k, d) => /^#[0-9a-f]{6}$/i.test(config[k] || '') ? config[k] : d;
    const number = (k, d, min, max) => Number.isFinite(Number(config[k] ?? d)) ? Math.max(min, Math.min(max, Number(config[k] ?? d))) : d;
    const animation = ['slide', 'fade', 'scale', 'none'].includes(config.Animation) ? config.Animation : 'slide';
    let closeTimer, resizeObserver;
    const STYLE_ID = 'shp-styles';
    const POPUP_ID = 'shp-popup';
    const CARD_SELECTOR = '.card[data-id], .card[data-itemid], .card[data-item-id], .cardImageContainer[data-id], .cardImageContainer[data-itemid], .cardImageContainer[data-item-id], .card[data-type]';
    const cache = new Map();
    const trailerCache = new Map();
    let trailerTimer = null;
    let hoverCard = null, timer = null, popup = null, abort = null, openSerial = 0;
    let activeItemId = '', activeCard = null, overPopup = false;
    function getApiClient() {
        try {
            return window.ApiClient || window.Jellyfin?.ApiClient || window.ConnectionManager?.getApiClient?.() || null;
        }
        catch {
            return null;
        }
    }
    function baseUrl() {
        const client = getApiClient();
        const address = client?.serverAddress?.() || client?._serverAddress;
        if (address)
            return String(address).replace(/\/$/, '');
        // Jellyfin with a subpath: '/jellyfin/web/index.html' -> '/jellyfin'.
        const p = location.pathname;
        const idx = p.indexOf('/web/');
        return location.origin + (idx >= 0 ? p.slice(0, idx) : '');
    }
    function token() {
        const client = getApiClient();
        return client?.accessToken?.() || client?._accessToken || '';
    }
    function getUserId() {
        const client = getApiClient();
        return client?.getCurrentUserId?.() || client?._currentUser?.Id || client?._userId || '';
    }
    function apiUrl(path) { return baseUrl() + (path.startsWith('/') ? path : '/' + path); }
    function checkAbort(signal) {
        if (signal?.aborted)
            throw new DOMException('Aborted', 'AbortError');
    }
    function safeText(s) { return String(s ?? ''); }
    function dom(tag, cls, content) {
        const node = document.createElement(tag);
        if (cls)
            node.className = cls;
        if (content !== undefined && content !== null)
            node.textContent = safeText(content);
        return node;
    }
    function detectCard(target) {
        if (!(target instanceof Element))
            return null;
        const card = target.closest(CARD_SELECTOR) || target.closest('.cardImageContainer')?.closest('.card');
        if (!card || card.closest('#' + POPUP_ID))
            return null;
        return card;
    }
    function itemId(card) {
        if (!card)
            return '';
        const cands = [card, card.querySelector('.cardImageContainer'), card.closest('[data-id]')];
        for (const c of cands) {
            if (!c)
                continue;
            for (const v of [c.dataset?.id, c.dataset?.itemid, c.dataset?.itemId]) {
                if (/^[0-9a-f]{32}$/i.test(v || ''))
                    return v;
            }
        }
        const href = card.querySelector('a[href*="id="]')?.getAttribute('href') || '';
        const match = href.match(/[?&#]id=([0-9a-f]{32})/i);
        return match?.[1] || '';
    }
    let session = null;
    const pending = new Map();
    function sessionContext() {
        const client = getApiClient(), user = getUserId(), credential = token(), server = baseUrl();
        if (!session || session.client !== client || session.user !== user || session.credential !== credential || session.server !== server) {
            cache.clear();
            trailerCache.clear();
            pending.clear();
            session = { client, user, credential, server };
        }
        if (!client || !user || !credential)
            throw new Error('Jellyfin session unavailable');
        return session;
    }
    async function cachedRequest(store, kind, id, signal, loader) {
        checkAbort(signal);
        const ctx = sessionContext(), key = kind + ':' + id;
        const hit = store.get(id);
        if (hit && hit.expires > Date.now()) {
            store.delete(id);
            store.set(id, hit);
            return hit.value;
        }
        store.delete(id);
        let task = pending.get(key);
        if (!task) {
            if (pending.size >= 16)
                throw new Error('Too many pending preview requests');
            task = Promise.resolve().then(() => loader(ctx)).then(value => {
                if (sessionContext() !== ctx)
                    throw new DOMException('Session changed', 'AbortError');
                store.set(id, { value, expires: Date.now() + OPTIONS.cacheTtlMs });
                while (store.size > OPTIONS.maxCacheEntries)
                    store.delete(store.keys().next().value);
                return value;
            }).finally(() => { if (pending.get(key) === task)
                pending.delete(key); });
            pending.set(key, task);
        }
        const value = await task;
        checkAbort(signal);
        if (sessionContext() !== ctx)
            throw new DOMException('Session changed', 'AbortError');
        return value;
    }
    function fetchItem(id, signal) {
        return cachedRequest(cache, 'item', id, signal, ctx => ctx.client.getItem(ctx.user, id));
    }
    function formatDate(item) {
        if (config.DateFormat === 'year')
            return item.ProductionYear ? String(item.ProductionYear) : (item.PremiereDate || '').slice(0, 4);
        const date = item.PremiereDate || item.DateCreated;
        if (date && item.PremiereDate) {
            const d = new Date(date);
            if (!Number.isNaN(d.getTime()))
                return new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(d);
        }
        return item.ProductionYear ? String(item.ProductionYear) : '';
    }
    function formatRuntime(item) {
        const ticks = Number(item.RunTimeTicks || 0);
        if (!ticks)
            return '';
        const minutes = Math.round(ticks / 600000000);
        return minutes >= 60 ? `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, '0')}` : `${minutes} min`;
    }
    function qualities(item) {
        const streams = item.MediaSources?.[0]?.MediaStreams || item.MediaStreams || [];
        const v = streams.find(x => x.Type === 'Video'), audio = streams.filter(x => x.Type === 'Audio');
        const tags = [];
        const add = (k, t) => { if (t && enabled(k) && !tags.some(x => x[0] === k && x[1] === t))
            tags.push([k, t]); };
        const codec = x => String(x || '').toUpperCase().replace(/^H265$/, 'HEVC').replace(/^H264$/, 'H.264');
        if (v) {
            const w = Number(v.Width || 0);
            add('Resolution', w >= 7600 ? '8K' : w >= 3800 ? '4K' : w >= 1900 ? '1080p' : w >= 1200 ? '720p' : w >= 700 ? 'SD' : '');
            add('VideoCodec', codec(v.Codec));
            const r = String(v.VideoRangeType || v.VideoRange || '');
            add('DynamicRange', /DOLBYVISION|^DV/i.test(r) ? 'Dolby Vision' : /HDR10PLUS|HDR10\+/i.test(r) ? 'HDR10+' : /HDR10/i.test(r) ? 'HDR10' : /HDR/i.test(r) ? 'HDR' : /HLG/i.test(r) ? 'HLG' : /SDR/i.test(r) ? 'SDR' : '');
        }
        for (const a of audio) {
            add('AudioCodec', codec(a.Codec));
            const label = [a.DisplayTitle, a.Profile, a.Title].join(' ');
            if (/atmos/i.test(label))
                add('AudioTech', 'Dolby Atmos');
            if (/DTS[: -]?X\b/i.test(label))
                add('AudioTech', 'DTS:X');
            const n = Number(a.Channels);
            if (n > 0)
                add('AudioChannels', ({ 1: '1.0', 2: '2.0', 6: '5.1', 8: '7.1' })[n] || `${n} canaux`);
        }
        return tags;
    }
    function imageUrl(item) {
        const id = item.Id;
        if (!id)
            return '';
        const type = item.BackdropImageTags?.length ? 'Backdrop' : (item.ImageTags?.Primary ? 'Primary' : 'Thumb');
        const url = `${apiUrl(`/Items/${encodeURIComponent(id)}/Images/${type}`)}?maxWidth=840&quality=80`;
        return url;
    }
    function findTrailers(item, signal) {
        if (!/^[0-9a-f]{32}$/i.test(item.Id || ''))
            return Promise.resolve([]);
        return cachedRequest(trailerCache, 'trailer', item.Id, signal, async ctx => {
            const result = await ctx.client.getJSON(apiUrl('/HoverPreview/Trailers/' + item.Id));
            if (!Array.isArray(result)) throw new Error('Trailer response unavailable');
            return result.filter(c => c && (c.provider !== 'youtube' || enabled('YouTube')));
        });
    }
    function externalPlayer(candidate) {
        try {
            const u = new URL(candidate.url);
            if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
            if (candidate.provider === 'youtube' && u.hostname === 'www.youtube.com') {
                const id = u.searchParams.get('v');
                if (!/^[A-Za-z0-9_-]{11}$/.test(id || '')) return null;
                return { origin: 'https://www.youtube-nocookie.com', src: 'https://www.youtube-nocookie.com/embed/' + id +
                    '?autoplay=1&mute=1&rel=0&enablejsapi=1&origin=' + encodeURIComponent(location.origin) };
            }
            if (candidate.provider === 'vimeo' && u.hostname === 'vimeo.com' && /^\/[0-9]{1,20}$/.test(u.pathname))
                return { origin: 'https://player.vimeo.com', src: 'https://player.vimeo.com/video' + u.pathname + '?autoplay=1&muted=1' };
            if (candidate.provider === 'dailymotion' && u.hostname === 'www.dailymotion.com' && /^\/video\/[A-Za-z0-9]{1,32}$/.test(u.pathname))
                return { origin: 'https://www.dailymotion.com', src: 'https://www.dailymotion.com/embed' + u.pathname + '?autoplay=1&mute=1' };
            if (candidate.provider === 'direct' && /\.(mp4|webm)$/i.test(u.pathname))
                return { src: u.href, direct: true };
        } catch { /* malformed URL */ }
        return null;
    }
    const playerCleanup = new WeakMap();
    function disposePlayer(root) {
        playerCleanup.get(root)?.();
        playerCleanup.delete(root);
        root.querySelectorAll('iframe,video').forEach(el => {
            if (el.tagName === 'VIDEO') {
                el.pause();
                el.removeAttribute('src');
                el.load();
            }
            el.remove();
        });
    }
    function clearTimer() { if (timer) {
        clearTimeout(timer);
        timer = null;
    } }
    function cancelClose() { clearTimeout(closeTimer); closeTimer = null; }
    function removePopup(animated = false) {
        cancelClose();
        resizeObserver?.disconnect();
        openSerial += 1;
        clearTimeout(trailerTimer);
        trailerTimer = null;
        abort?.abort();
        abort = null;
        if (popup) {
            const old = popup;
            popup = null;
            disposePlayer(old);
            if (animated && animation !== 'none' && OPTIONS.animationMs && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
                old.removeAttribute('id');
                old.style.pointerEvents = 'none';
                old.style.animation = `shp-out-${animation} ${OPTIONS.animationMs}ms ease forwards`;
                setTimeout(() => old.remove(), OPTIONS.animationMs);
            }
            else
                old.remove();
        }
        overPopup = false;
        activeItemId = '';
        activeCard = null;
    }
    function closeIfOutside() {
        if (overPopup || (activeCard && activeCard.matches(':hover')))
            return;
        removePopup(true);
    }
    function scheduleClose() { cancelClose(); closeTimer = setTimeout(closeIfOutside, OPTIONS.closeDelayMs); }
    function setPosition(p, card) {
        const rect = card.getBoundingClientRect();
        const width = Math.min(OPTIONS.width, window.innerWidth - 24);
        const pw = width, estimatedH = Math.min(p.scrollHeight || 500, window.innerHeight - 24);
        let x = rect.right + 12;
        if (x + pw > window.innerWidth - 12)
            x = rect.left - pw - 12;
        if (x < 12)
            x = Math.max(12, Math.min(window.innerWidth - pw - 12, rect.left + rect.width / 2 - pw / 2));
        let y = rect.top - 20;
        x = Math.max(12, Math.min(window.innerWidth - pw - 12, x));
        y = Math.max(12, Math.min(window.innerHeight - estimatedH - 12, y));
        p.style.left = `${x}px`;
        p.style.top = `${y}px`;
        p.style.width = `${width}px`;
        p.style.maxHeight = `calc(100vh - 24px)`;
    }
    function createPopup(item, card) {
        const root = dom('aside', 'shp-popup');
        root.id = POPUP_ID;
        root.style.setProperty('--shp-bg', color('Background', '#141720'));
        root.style.setProperty('--shp-bg-alpha', color('Background', '#141720'));
        root.style.setProperty('--shp-text', color('TextColor', '#ffffff'));
        root.style.setProperty('--shp-accent', color('Accent', '#484f69'));
        root.style.border = `${number('BorderWidth', 1, 0, 8)}px solid ${color('BorderColor', '#ffffff')}`;
        root.style.setProperty('--shp-lines', number('OverviewLines', 5, 1, 30));
        root.style.setProperty('--shp-logo-height', '70px');
        root.style.animationName = animation === 'none' ? 'none' : 'shp-in-' + animation;
        root.dataset.badgeStyle = ['filled', 'outline', 'plain'].includes(config.BadgeStyle) ? config.BadgeStyle : 'filled';
        root.setAttribute('role', 'dialog');
        root.setAttribute('aria-label', `Aperçu de ${safeText(item.Name)}`);
        const hero = dom('div', 'shp-hero');
        const imgurl = imageUrl(item);
        if (imgurl) {
            const img = document.createElement('img');
            img.alt = '';
            img.loading = 'eager';
            img.src = imgurl;
            img.onerror = () => { img.remove(); };
            hero.append(img);
        }
        const title = dom('div', 'shp-title', item.Name || 'Sans titre');
        const body = dom('div', 'shp-content');
        body.append(title);
        if (enabled('Logo') && item.ImageTags?.Logo) {
            const logo = dom('img', 'shp-logo');
            logo.alt = item.Name || '';
            logo.src = apiUrl(`/Items/${item.Id}/Images/Logo?maxWidth=320&maxHeight=90`);
            logo.onload = () => { title.hidden = true; };
            logo.onerror = () => { logo.remove(); title.hidden = false; };
            body.prepend(logo);
        }
        if (item.Type === 'Episode') {
            const parts = [item.SeriesName, item.ParentIndexNumber != null ? `S${item.ParentIndexNumber}` : '', item.IndexNumber != null ? `E${item.IndexNumber}` : ''].filter(Boolean);
            if (parts.length)
                body.append(dom('div', 'shp-series', parts.join(' · ')));
        }
        const blocks = {};
        const badge = (t, cls = '') => dom('span', 'shp-badge ' + cls, t);
        const tech = dom('div', 'shp-badges');
        const colors = { Resolution: '#4479ba', VideoCodec: '#805487', DynamicRange: '#a67b36', AudioCodec: '#408e7e', AudioTech: '#8c659c', AudioChannels: '#626c7a' };
        if (enabled('Quality'))
            for (const [k, t] of qualities(item)) {
                const b = badge(t, 'shp-quality');
                b.style.setProperty('--shp-badge-color', colors[k]);
                b.title = k;
                tech.append(b);
            }
        if (tech.childNodes.length)
            blocks.technical = tech;
        const date = formatDate(item), duration = formatRuntime(item);
        if (enabled('Date') && date)
            blocks.date = badge('▦ ' + date);
        if (enabled('Runtime') && duration)
            blocks.runtime = badge('◷ ' + duration);
        if (enabled('Rating') && item.CommunityRating != null)
            blocks.rating = badge('★ ' + Number(item.CommunityRating).toFixed(1), 'shp-rating');
        if (enabled('OfficialRating') && item.OfficialRating)
            blocks.classification = badge(item.OfficialRating);
        if (enabled('Genres') && item.Genres?.length)
            blocks.genres = dom('div', 'shp-genres', item.Genres.join(' · '));
        if (enabled('Overview'))
            blocks.overview = dom('p', 'shp-overview', item.Overview || 'Aucun synopsis disponible.');
        const order = ['technical', 'date', 'runtime', 'rating', 'classification', 'genres', 'overview'];
        let line = null;
        for (const k of [...new Set(String(config.MetadataOrder || '').split(',').filter(x => order.includes(x)).concat(order))]) {
            const n = blocks[k];
            if (!n)
                continue;
            if (n.classList.contains('shp-badge')) {
                if (!line) {
                    line = dom('div', 'shp-badges');
                    body.append(line);
                }
                line.append(n);
            }
            else {
                line = null;
                body.append(n);
            }
        }
        const trailerSection = dom('div', 'shp-trailer');
        const trailerButton = dom('button', 'shp-trailer-button', 'Bande-annonce');
        trailerButton.type = 'button';
        trailerSection.append(trailerButton);
        // When YouTube is disabled, show no trailer UI unless a local trailer is found.
        if (!enabled("YouTube"))
            trailerSection.style.display = "none";
        body.append(trailerSection);
        root.append(hero, body);
        root.addEventListener('pointerenter', () => { overPopup = true; cancelClose(); });
        root.addEventListener('pointerleave', () => { overPopup = false; scheduleClose(); });
        const signal = abort.signal, ctx = sessionContext();
        const isActive = () => { try {
            return popup === root && root.isConnected && !signal.aborted && sessionContext() === ctx;
        } catch { return false; } };
        let candidates = [], position = 0, attempt = 0;
        const finish = () => {
            if (!enabled('ReturnToImage') || !isActive()) return;
            attempt++;
            disposePlayer(root);
            trailerSection.replaceChildren(trailerButton);
            trailerButton.disabled = false;
            trailerButton.textContent = 'Revoir la bande-annonce';
        };
        function noTrailer(failed) {
            if (!isActive()) return;
            trailerSection.replaceChildren(trailerButton);
            if (!enabled('YouTube') && !candidates.length) {
                trailerSection.style.display = 'none';
                return;
            }
            trailerSection.style.display = '';
            trailerButton.disabled = !failed;
            trailerButton.textContent = failed ? 'Bande-annonce indisponible · Réessayer' : 'Aucune bande-annonce référencée';
        }
        function playNext() {
            if (!isActive()) return;
            const currentAttempt = ++attempt;
            disposePlayer(root);
            const c = candidates[position++];
            if (!c) { noTrailer(candidates.length > 0); return; }
            const isCurrent = () => isActive() && currentAttempt === attempt;
            const next = () => { if (isCurrent()) playNext(); };
            const alternative = () => {
                if (position >= candidates.length) return;
                const button = dom('button', 'shp-sound', 'Autre bande-annonce');
                button.type = 'button';
                button.onclick = next;
                trailerSection.append(button);
            };
            const playable = c.provider === 'local' ? null : externalPlayer(c);
            if (c.provider === 'local' || playable?.direct) {
                let src = playable?.src || '';
                if (c.provider === 'local') {
                    if (!/^[0-9a-f]{32}$/i.test(c.localId || '')) { next(); return; }
                    try {
                        const authUrl = getApiClient()?.getItemDownloadUrl?.(c.localId) || '';
                        const u = new URL(authUrl, baseUrl() + '/');
                        if (authUrl && u.origin === new URL(baseUrl()).origin && !u.username && !u.password && ['http:', 'https:'].includes(u.protocol))
                            src = u.href;
                    } catch { /* invalid local URL */ }
                }
                if (!src) { next(); return; }
                const video = document.createElement('video');
                video.controls = OPTIONS.trailerControls;
                video.playsInline = true;
                video.muted = OPTIONS.previewMuted;
                video.preload = 'none';
                video.referrerPolicy = 'no-referrer';
                const sound = dom('button', 'shp-sound', 'Activer le son');
                sound.type = 'button';
                sound.onclick = () => { video.muted = !video.muted; sound.textContent = video.muted ? 'Activer le son' : 'Couper le son'; };
                trailerSection.replaceChildren(video, sound);
                trailerSection.style.display = '';
                alternative();
                const onError = () => next();
                video.addEventListener('error', onError, { once: true });
                video.addEventListener('ended', finish, { once: true });
                // Remove listeners before clearing src: disposing a player must never start another.
                playerCleanup.set(root, () => {
                    video.removeEventListener('error', onError);
                    video.removeEventListener('ended', finish);
                });
                video.src = src;
                video.play().catch(e => { if (e?.name === 'NotSupportedError') next(); });
                return;
            }
            if (!playable) { next(); return; }
            const frame = document.createElement('iframe');
            frame.title = 'Bande-annonce';
            frame.allow = 'autoplay; picture-in-picture; fullscreen';
            frame.allowFullscreen = true;
            frame.referrerPolicy = 'strict-origin-when-cross-origin';
            const fallback = dom('a', 'shp-trailer-link', 'Ouvrir la bande-annonce sur le site source');
            fallback.href = c.url;
            fallback.target = '_blank';
            fallback.rel = 'noopener noreferrer';
            const sound = dom('button', 'shp-sound', 'Activer le son');
            sound.type = 'button';
            let muted = true;
            const send = msg => frame.contentWindow?.postMessage(JSON.stringify(msg), playable.origin);
            if (c.provider === 'youtube' || c.provider === 'vimeo') {
                sound.onclick = () => {
                    muted = !muted;
                    if (c.provider === 'youtube')
                        send({ event: 'command', func: muted ? 'mute' : 'unMute', args: [] });
                    else send({ method: 'setVolume', value: muted ? 0 : 1 });
                    sound.textContent = muted ? 'Activer le son' : 'Couper le son';
                };
                trailerSection.replaceChildren(frame, sound, fallback);
            } else {
                // Dailymotion's player controls handle audio; its legacy iframe API is not guaranteed.
                trailerSection.replaceChildren(frame, fallback);
            }
            trailerSection.style.display = '';
            alternative();
            let interval;
            const listen = e => {
                if (!isCurrent() || e.origin !== playable.origin || e.source !== frame.contentWindow) return;
                let d;
                try { d = typeof e.data === 'string' ? JSON.parse(e.data) : e.data; } catch { return; }
                if (c.provider === 'youtube') {
                    if (d?.event === 'onReady') {
                        send({ event: 'command', func: 'addEventListener', args: ['onStateChange'] });
                        send({ event: 'command', func: 'addEventListener', args: ['onError'] });
                    }
                    if (d?.event === 'onError') { next(); return; }
                    if ((d?.event === 'onStateChange' && d.info === 0) || (d?.event === 'infoDelivery' && d.info?.playerState === 0)) finish();
                } else if (c.provider === 'vimeo') {
                    if (d?.event === 'ready') subscribe();
                    if (d?.event === 'ended') finish();
                    if (d?.event === 'error' && !d.data?.method) next();
                }
            };
            const subscribe = () => {
                if (c.provider === 'youtube') {
                    send({ event: 'listening', id: 'shp-player' });
                    send({ event: 'command', func: 'addEventListener', args: ['onStateChange'] });
                    send({ event: 'command', func: 'addEventListener', args: ['onError'] });
                } else if (c.provider === 'vimeo') {
                    send({ method: 'addEventListener', value: 'ended' });
                    send({ method: 'addEventListener', value: 'error' });
                }
            };
            const cleanup = () => { clearInterval(interval); window.removeEventListener('message', listen); };
            playerCleanup.set(root, cleanup);
            if (c.provider === 'youtube' || c.provider === 'vimeo') {
                window.addEventListener('message', listen);
                frame.addEventListener('load', () => { if (isCurrent()) subscribe(); }, { once: true });
                if (c.provider === 'youtube')
                    interval = setInterval(() => { if (isCurrent() && frame.isConnected) send({ event: 'listening', id: 'shp-player' }); else cleanup(); }, 1000);
            }
            frame.addEventListener('error', next, { once: true });
            frame.src = playable.src;
        }
        trailerButton.addEventListener('click', async () => {
            if (trailerButton.disabled || trailerSection.querySelector('iframe,video')) return;
            clearTimeout(trailerTimer);
            trailerTimer = null;
            trailerButton.disabled = true;
            trailerButton.textContent = 'Recherche de bande-annonce…';
            if (!isActive()) return;
            try { candidates = await findTrailers(item, signal); }
            catch { if (isActive()) noTrailer(true); return; }
            if (!isActive()) return;
            position = 0;
            if (!candidates.length) noTrailer(false);
            else playNext();
        });
        return root;
    }
    async function open(card) {
        const id = itemId(card);
        if (!id || id === activeItemId)
            return;
        removePopup();
        activeItemId = id;
        activeCard = card;
        const serial = ++openSerial;
        abort = new AbortController();
        try {
            const item = await fetchItem(id, abort.signal);
            if (serial !== openSerial || !card.isConnected || hoverCard !== card)
                return;
            if (!['Movie', 'Series', 'Episode'].includes(item.Type) || !enabled(item.Type)) {
                activeItemId = '';
                return;
            }
            popup = createPopup(item, card);
            document.body.append(popup);
            popup.style.setProperty('--shp-animation', `${OPTIONS.animationMs}ms`);
            setPosition(popup, card);
            const rootForResize = popup;
            if (typeof ResizeObserver !== 'undefined') {
                resizeObserver = new ResizeObserver(() => { if (popup === rootForResize)
                    setPosition(rootForResize, card); });
                resizeObserver.observe(popup);
            }
            if (OPTIONS.trailerAutoplay) {
                const root = popup;
                trailerTimer = setTimeout(() => {
                    trailerTimer = null;
                    if (popup === root && root.isConnected && (hoverCard === card || overPopup)) {
                        root.querySelector('.shp-trailer-button')?.click();
                    }
                }, OPTIONS.trailerDelayMs);
            }
        }
        catch (e) {
            if (e.name !== 'AbortError')
                console.warn('[HoverPreview] Preview unavailable');
            if (serial === openSerial)
                activeItemId = '';
        }
    }
    function onPointerOver(e) {
        if (e.pointerType === 'touch' || (enabled('DisableTouch') && matchMedia('(hover: none)').matches))
            return;
        if (e.target?.closest?.('#' + POPUP_ID))
            return;
        const card = detectCard(e.target);
        if (!card || (e.relatedTarget instanceof Node && card.contains(e.relatedTarget)))
            return;
        if (card === activeCard) {
            cancelClose();
            clearTimer();
            hoverCard = card;
            return;
        }
        if (card === hoverCard)
            return;
        clearTimer();
        hoverCard = card;
        timer = setTimeout(() => { timer = null; if (hoverCard === card)
            open(card); }, OPTIONS.delayMs);
    }
    function onPointerOut(e) {
        const card = detectCard(e.target);
        if (!card || card !== hoverCard)
            return;
        if (e.relatedTarget instanceof Node && card.contains(e.relatedTarget))
            return;
        hoverCard = null;
        clearTimer();
        scheduleClose();
    }
    function injectCSS() {
        if (document.getElementById(STYLE_ID))
            return;
        const style = document.createElement('style');
        style.id = STYLE_ID;
        style.textContent = `
      .shp-popup{position:fixed;z-index:11000;box-sizing:border-box;overflow-y:auto;overscroll-behavior:contain;color:#fff;background:rgba(20,23,31,.97);border:1px solid rgba(255,255,255,.16);border-radius:14px;box-shadow:0 12px 40px rgba(0,0,0,.7);font:13px/1.5 system-ui,Arial,sans-serif;animation:shp-fade var(--shp-animation,150ms) ease;scrollbar-width:thin}
      .shp-popup *{box-sizing:border-box}.shp-hero{position:relative;height:130px;overflow:hidden;background:linear-gradient(125deg,#2c3041,#141720)}
      .shp-hero:after{content:'';position:absolute;inset:30% 0 0;background:linear-gradient(transparent,rgba(20,23,31,.98))}.shp-hero img{width:100%;height:100%;object-fit:cover;opacity:.72}
      .shp-content{position:relative;margin-top:-25px;padding:0 16px 16px}.shp-title{font-size:17px;font-weight:750;line-height:1.3;margin-bottom:8px;position:relative}
      .shp-series{font-size:12px;color:#cbd2e0;margin:-3px 0 8px}.shp-badges{display:flex;flex-wrap:wrap;gap:6px;margin:9px 0 10px}
      .shp-badge{display:inline-flex;align-items:center;padding:3px 7px;border-radius:6px;color:#e5e9f1;background:#343947;font-size:11px;font-weight:650;white-space:nowrap}
      .shp-quality{background:#345b86;color:#fff}.shp-rating{background:#37392c;color:#f5d15d}.shp-overview{margin:8px 0 12px;color:#e0e0e5;font-size:12px;line-height:1.55;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:5;overflow:hidden}
      .shp-trailer-button{width:100%;border-radius:7px;min-height:32px;padding:7px 10px;background:#484f69;color:#fff;border:1px solid #6b7391;font-weight:650;cursor:pointer}
      .shp-trailer-button:disabled{opacity:.7;cursor:default}.shp-trailer video,.shp-trailer iframe{display:block;width:100%;aspect-ratio:16/9;border:0;border-radius:7px;background:#090909}
      .shp-trailer-link{display:block;color:#cbd2e0;font-size:11px;margin-top:5px}
      @keyframes shp-fade{from{opacity:0;transform:translateY(7px)}to{opacity:1;transform:translateY(0)}}
      .shp-logo{display:block;max-width:85%;max-height:70px;object-fit:contain;object-position:left;margin-bottom:10px}.shp-genres{color:#b9c2d5;font-size:12px;margin:6px 0}.shp-sound{background:#343947;color:white;border:1px solid #6b7391;border-radius:6px;padding:6px 10px;margin-top:6px;cursor:pointer}.shp-hero{height:160px}.shp-popup{background:#141720}.shp-content{padding:0 18px 18px}.shp-quality{background:#344258}
      .shp-popup{background:var(--shp-bg-alpha);color:var(--shp-text)}.shp-hero:after{background:linear-gradient(transparent,var(--shp-bg))}.shp-overview,.shp-genres,.shp-series,.shp-trailer-link{color:var(--shp-text)}.shp-overview{-webkit-line-clamp:var(--shp-lines)}.shp-logo{max-height:var(--shp-logo-height)}.shp-trailer-button,.shp-sound{background:var(--shp-accent);color:var(--shp-text)}.shp-badge{--shp-badge-color:var(--shp-accent);background:var(--shp-badge-color);color:var(--shp-text)}.shp-popup[data-badge-style=outline] .shp-badge{background:transparent;border:1px solid var(--shp-badge-color)}.shp-popup[data-badge-style=plain] .shp-badge{background:transparent;border:0;padding:2px}.shp-rating{color:var(--shp-text)}
      @keyframes shp-in-slide{from{opacity:0;transform:translateY(7px)}to{opacity:1;transform:none}}@keyframes shp-out-slide{to{opacity:0;transform:translateY(5px)}}@keyframes shp-in-fade{from{opacity:0}to{opacity:1}}@keyframes shp-out-fade{to{opacity:0}}@keyframes shp-in-scale{from{opacity:0;transform:scale(.96)}to{opacity:1;transform:none}}@keyframes shp-out-scale{to{opacity:0;transform:scale(.96)}}
      @media(prefers-reduced-motion:reduce){.shp-popup{animation:none!important}}
    `;
        document.head.append(style);
    }
    function init() {
        injectCSS();
        document.addEventListener('pointerover', onPointerOver, true);
        document.addEventListener('pointerout', onPointerOut, true);
        document.addEventListener('pointerdown', e => {
            if (e.target?.closest?.('#' + POPUP_ID))
                return;
            clearTimer();
            hoverCard = null;
            removePopup();
        }, true);
        window.addEventListener('scroll', () => { clearTimer(); hoverCard = null; removePopup(); }, { passive: true, capture: true });
        window.addEventListener('resize', () => removePopup());
        window.addEventListener('hashchange', () => { clearTimer(); hoverCard = null; removePopup(); });
        window.addEventListener('pagehide', () => { clearTimer(); hoverCard = null; removePopup(); cache.clear(); trailerCache.clear(); pending.clear(); session = null; });
        window.addEventListener('popstate', () => removePopup());
    }
    if (document.readyState === 'loading')
        document.addEventListener('DOMContentLoaded', init, { once: true });
    else
        init();
})();

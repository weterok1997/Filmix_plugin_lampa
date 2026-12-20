/**
 * Filmix for Lampa v1.1.0
 * Safe minimal build
 */
(function () {
    'use strict';

    if (window.plugin_filmix_full_ready) return;
    window.plugin_filmix_full_ready = true;

    var VERSION = '1.1.0';
    var PREFIX = 'fxf_';
    var HOSTS = ['http://filmixapp.cyou', 'http://fxapp.biz', 'http://filmixapp.vip'];
    var PROXY = 'https://cors.jacred.stream/';
    var APK = '2.2.13';

    var deviceId = null;
    var maxQuality = 720;

    function storageGet(key, def) {
        try { return Lampa.Storage.get(PREFIX + key, def); } catch (e) { return def; }
    }
    function storageSet(key, val) {
        try { Lampa.Storage.set(PREFIX + key, val); } catch (e) {}
    }
    function token() {
        return storageGet('token', '') || '';
    }
    function setToken(v) {
        storageSet('token', v || '');
    }
    function proxyUrl() {
        var p = storageGet('proxy', PROXY) || PROXY;
        if (p.charAt(p.length - 1) !== '/') p += '/';
        return p;
    }
    function uid() {
        if (deviceId) return deviceId;
        deviceId = storageGet('uid', '');
        if (!deviceId) {
            try { deviceId = Lampa.Utils.uid(16); } catch (e) {
                deviceId = 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
            }
            storageSet('uid', deviceId);
        }
        return deviceId;
    }
    function devParams(tok) {
        tok = typeof tok === 'string' ? tok : token();
        return 'app_lang=ru_RU&user_dev_apk=' + encodeURIComponent(APK) +
            '&user_dev_id=' + uid() +
            '&user_dev_name=Lampa&user_dev_os=12&user_dev_token=' + (tok || '') +
            '&user_dev_vendor=Lampa';
    }
    function addQ(url, q) {
        try { return Lampa.Utils.addUrlComponent(url, q); } catch (e) {
            return url + (url.indexOf('?') >= 0 ? '&' : '?') + q;
        }
    }
    function hostsOrdered() {
        var last = storageGet('host', '');
        var list = HOSTS.slice();
        if (last) {
            list.sort(function (a, b) {
                return (b === last ? 1 : 0) - (a === last ? 1 : 0);
            });
        }
        return list;
    }

    function apiGet(path, query, ok, fail) {
        var network = new Lampa.Reguest();
        var list = hostsOrdered();
        var i = 0;

        function next() {
            try { network.timeout(i < list.length - 1 ? 4000 : 12000); } catch (e) {}
            var url = proxyUrl() + list[i] + '/api/v2/' + path;
            if (query) url = addQ(url, query);
            url = addQ(url, devParams());

            network.silent(url, function (json) {
                storageSet('host', list[i]);
                if (ok) ok(json);
            }, function (a, c) {
                i++;
                if (i < list.length) next();
                else if (fail) fail(a, c);
            });
        }
        next();
    }

    function isTrue(v) {
        return v === true || v === 1 || v === '1' || String(v).toLowerCase() === 'true';
    }

    function loadProfile(cb) {
        if (!token()) { if (cb) cb(null); return; }
        apiGet('user_profile', '', function (json) {
            var u = (json && json.user_data) ? json.user_data : json;
            if (u && (u.login || u.name || u.display_name)) {
                if (isTrue(u.is_pro_plus)) maxQuality = 2160;
                else if (isTrue(u.is_pro)) maxQuality = 1080;
                else maxQuality = 720;
                if (cb) cb(u);
            } else if (cb) cb(null);
        }, function () { if (cb) cb(null); });
    }

    function startAuth() {
        var code = '';
        var timer = null;

        function stop() {
            if (timer) { clearInterval(timer); timer = null; }
        }

        apiGet('user_dev_reg', 'user_dev_name=Lampa', function (json) {
            if (!json || !json.code) {
                Lampa.Noty.show('Filmix: не удалось получить код');
                return;
            }
            code = json.code;

            var wrap = document.createElement('div');
            wrap.className = 'about';
            wrap.innerHTML =
                '<div style="text-align:center">' +
                '<div style="font-size:2em;font-weight:bold;letter-spacing:0.1em;margin:0.5em 0">' + code + '</div>' +
                '<div style="opacity:0.8">filmix.ac → Профиль → Устройства<br>Введите код</div>' +
                '<div style="margin-top:1em;opacity:0.5">Ожидание…</div>' +
                '</div>';

            Lampa.Modal.open({
                title: 'Filmix',
                html: $(wrap),
                size: 'medium',
                onBack: function () {
                    stop();
                    Lampa.Modal.close();
                    Lampa.Controller.toggle('settings');
                }
            });

            timer = setInterval(function () {
                apiGet('user_dev_chk', 'code=' + encodeURIComponent(code), function (res) {
                    if (res && res.token && (res.auth === 1 || res.auth === true || res.auth === '1')) {
                        stop();
                        setToken(res.token);
                        Lampa.Modal.close();
                        loadProfile(function (p) {
                            var name = p ? (p.display_name || p.name || p.login || '') : '';
                            Lampa.Noty.show('Filmix: вход выполнен' + (name ? ' (' + name + ')' : ''));
                            try { Lampa.Settings.update(); } catch (e) {}
                        });
                    }
                }, function () {});
            }, 4000);
        }, function () {
            Lampa.Noty.show('Filmix: ошибка сети');
        });
    }

    function logout() {
        setToken('');
        maxQuality = 720;
        Lampa.Noty.show('Filmix: выход');
        try { Lampa.Settings.update(); } catch (e) {}
    }

    function searchId(movie, cb) {
        var title = movie.title || movie.name || '';
        var orig = movie.original_title || movie.original_name || '';
        var year = parseInt(String(movie.release_date || movie.first_air_date || '0').slice(0, 4), 10) || 0;
        var cacheKey = 'id_' + (movie.id || '') + '_' + (movie.imdb_id || '');
        var cached = storageGet(cacheKey, 0);
        if (cached) { cb(cached); return; }

        function pick(list) {
            if (!list || !list.length) { cb(0); return; }
            var i, c, best = null;
            for (i = 0; i < list.length; i++) {
                c = list[i];
                c._y = 0;
                if (c.alt_name) {
                    var p = String(c.alt_name).split('-');
                    c._y = parseInt(p[p.length - 1], 10) || 0;
                } else c._y = parseInt(c.year, 10) || 0;
            }
            for (i = 0; i < list.length; i++) {
                if (list[i]._y === year) { best = list[i]; break; }
            }
            if (!best && orig) {
                for (i = 0; i < list.length; i++) {
                    if (String(list[i].original_title || '').toLowerCase() === String(orig).toLowerCase()) {
                        best = list[i]; break;
                    }
                }
            }
            if (!best) {
                for (i = 0; i < list.length; i++) {
                    if (Math.abs(list[i]._y - year) <= 1) { best = list[i]; break; }
                }
            }
            if (!best && list.length === 1) best = list[0];
            if (best && best.id) {
                storageSet(cacheKey, best.id);
                cb(best.id);
            } else cb(0, list);
        }

        apiGet('search', 'story=' + encodeURIComponent(title), function (json) {
            if (json && json.length) pick(json);
            else if (orig && orig !== title) {
                apiGet('search', 'story=' + encodeURIComponent(orig), function (j2) { pick(j2); }, function () { cb(0); });
            } else cb(0);
        }, function () { cb(0); });
    }

    function parseLinks(data) {
        var out = [];
        var pl = (data && data.player_links) || {};
        var mq = maxQuality;

        function pushVoice(name, files) {
            if (!files.length) return;
            files.sort(function (a, b) {
                if (a.season !== b.season) return a.season - b.season;
                if (a.episode !== b.episode) return a.episode - b.episode;
                return b.quality - a.quality;
            });
            out.push({ name: name, files: files });
        }

        if (pl.movie && pl.movie.length) {
            pl.movie.forEach(function (item, idx) {
                var files = [];
                var quals = item.qualities || item.files;
                if (quals && typeof quals === 'object') {
                    Object.keys(quals).forEach(function (q) {
                        var n = parseInt(q, 10);
                        if (!isNaN(n) && n <= mq && typeof quals[q] === 'string') {
                            files.push({ quality: n, url: quals[q], season: 0, episode: 0 });
                        }
                    });
                }
                if (item.link || item.url) {
                    files.push({ quality: mq, url: item.link || item.url, season: 0, episode: 0 });
                }
                pushVoice(item.translation || item.name || ('Озвучка ' + (idx + 1)), files);
            });
        }

        var playlist = pl.playlist;
        if (playlist) {
            var seasons = [];
            if (Array.isArray(playlist)) {
                playlist.forEach(function (s, i) { seasons.push({ num: i + 1, eps: s }); });
            } else {
                Object.keys(playlist).sort(function (a, b) {
                    return parseInt(a, 10) - parseInt(b, 10);
                }).forEach(function (k) {
                    seasons.push({ num: parseInt(k === '-1' ? '1' : k, 10) || 1, eps: playlist[k] });
                });
            }

            var map = {};
            seasons.forEach(function (s) {
                if (!Array.isArray(s.eps)) return;
                s.eps.forEach(function (ep, ei) {
                    var vname = ep.translation || ep.name || 'Озвучка';
                    if (!map[vname]) map[vname] = [];
                    var en = ep.episode || ep.ep || (ei + 1);
                    var quals = ep.qualities || ep.files;
                    if (quals && typeof quals === 'object' && !Array.isArray(quals)) {
                        Object.keys(quals).forEach(function (q) {
                            var n = parseInt(q, 10);
                            if (!isNaN(n) && n <= mq && typeof quals[q] === 'string') {
                                map[vname].push({ quality: n, url: quals[q], season: s.num, episode: en });
                            }
                        });
                    }
                    if (ep.link || ep.url) {
                        map[vname].push({ quality: mq, url: ep.link || ep.url, season: s.num, episode: en });
                    }
                });
            });
            Object.keys(map).forEach(function (k) { pushVoice(k, map[k]); });
        }
        return out;
    }

    function preferVoice(voices, mid) {
        if (!voices.length) return null;
        if (!storageGet('auto_voice', true)) return voices[0];
        var last = storageGet('voice_' + mid, '');
        var i;
        if (last) {
            for (i = 0; i < voices.length; i++) if (voices[i].name === last) return voices[i];
        }
        var pref = String(storageGet('pref_voice', '') || '').toLowerCase().split(',');
        for (var p = 0; p < pref.length; p++) {
            var s = pref[p].trim();
            if (!s) continue;
            for (i = 0; i < voices.length; i++) {
                if (voices[i].name.toLowerCase().indexOf(s) >= 0) return voices[i];
            }
        }
        return voices[0];
    }

    function preferQuality(files, mid, season, episode) {
        if (!files.length) return null;
        var key = 'q_' + mid + (season ? '_' + season + 'x' + episode : '');
        var last = storageGet('save_quality', true) ? parseInt(storageGet(key, 0), 10) : 0;
        var i;
        if (last) {
            for (i = 0; i < files.length; i++) if (files[i].quality === last) return files[i];
            for (i = 0; i < files.length; i++) if (files[i].quality <= last) return files[i];
        }
        return files[0];
    }

    function Balancer(component, object) {
        var voices = [];
        var choice = { voice: 0, season: 0 };
        var movie = (object && object.movie) ? object.movie : (object || {});
        var mid = movie.id || movie.imdb_id || '';

        this.search = function (obj) {
            if (obj) {
                object = obj;
                movie = object.movie || object;
                mid = movie.id || movie.imdb_id || '';
            }
            try { component.loading(true); } catch (e) {}

            searchId(movie, function (id, similars) {
                if (id) {
                    loadPost(id);
                } else if (similars && similars.length) {
                    try {
                        component.similars(similars);
                        component.loading(false);
                    } catch (e) {
                        empty();
                    }
                } else empty();
            });
        };

        this.find = function (id) { loadPost(id); };

        function empty() {
            try { component.emptyForQuery(movie.title || movie.name || 'Filmix'); }
            catch (e) {
                try { component.empty('Filmix: не найдено'); } catch (e2) {}
            }
        }

        function loadPost(id) {
            if (token() && maxQuality === 720) {
                loadProfile(function () { fetchPost(id); });
            } else fetchPost(id);
        }

        function fetchPost(id) {
            apiGet('post/' + id, '', function (data) {
                voices = parseLinks(data);
                if (!voices.length) { empty(); return; }

                var v = preferVoice(voices, mid);
                choice.voice = Math.max(0, voices.indexOf(v));
                var seasons = {};
                v.files.forEach(function (f) { if (f.season) seasons[f.season] = 1; });
                var sl = Object.keys(seasons).map(Number).sort(function (a, b) { return a - b; });
                if (sl.length) {
                    choice.season = sl[0];
                    drawSerial(v, sl);
                } else drawMovie(v);
            }, function () { empty(); });
        }

        function drawMovie(v) {
            var files = v.files.filter(function (f) { return !f.season; });
            var file = preferQuality(files, mid);
            try { component.reset(); } catch (e) {}
            try {
                component.filter({
                    voice: voices.map(function (x) { return x.name; }),
                    voice_sel: choice.voice
                }, choice);
            } catch (e) {}
            if (file) {
                try {
                    component.append({
                        title: v.name,
                        quality: file.quality + 'p',
                        info: '',
                        url: file.url,
                        timeline: object && object.timeline,
                        callback: function () {
                            storageSet('voice_' + mid, v.name);
                            if (storageGet('save_quality', true)) storageSet('q_' + mid, file.quality);
                        }
                    });
                } catch (e) {}
            }
            try { component.loading(false); component.end(); } catch (e) {}
        }

        function drawSerial(v, sl) {
            try { component.reset(); } catch (e) {}
            try {
                component.filter({
                    season: sl.map(function (s) { return 'Сезон ' + s; }),
                    voice: voices.map(function (x) { return x.name; }),
                    season_sel: Math.max(0, sl.indexOf(choice.season)),
                    voice_sel: choice.voice
                }, choice);
            } catch (e) {}

            var epMap = {};
            v.files.forEach(function (f) {
                if (f.season !== choice.season) return;
                if (!epMap[f.episode] || epMap[f.episode].quality < f.quality) epMap[f.episode] = f;
            });
            Object.keys(epMap).map(Number).sort(function (a, b) { return a - b; }).forEach(function (ep) {
                var variants = v.files.filter(function (f) {
                    return f.season === choice.season && f.episode === ep;
                });
                var file = preferQuality(variants, mid, choice.season, ep) || epMap[ep];
                try {
                    component.append({
                        title: 'Серия ' + ep,
                        quality: file.quality + 'p',
                        info: v.name,
                        season: choice.season,
                        episode: ep,
                        url: file.url,
                        timeline: object && object.timeline,
                        callback: function () {
                            storageSet('voice_' + mid, v.name);
                            if (storageGet('save_quality', true)) {
                                storageSet('q_' + mid + '_' + choice.season + 'x' + ep, file.quality);
                            }
                        }
                    });
                } catch (e) {}
            });
            try { component.loading(false); component.end(); } catch (e) {}
        }

        this.filter = function (type, idx) {
            if (type === 'voice') {
                choice.voice = idx;
                var v = voices[idx];
                if (!v) return;
                var seasons = {};
                v.files.forEach(function (f) { if (f.season) seasons[f.season] = 1; });
                var sl = Object.keys(seasons).map(Number).sort(function (a, b) { return a - b; });
                if (sl.length) {
                    if (sl.indexOf(choice.season) < 0) choice.season = sl[0];
                    drawSerial(v, sl);
                } else drawMovie(v);
            } else if (type === 'season') {
                var v2 = voices[choice.voice];
                if (!v2) return;
                var seasons2 = {};
                v2.files.forEach(function (f) { if (f.season) seasons2[f.season] = 1; });
                var sl2 = Object.keys(seasons2).map(Number).sort(function (a, b) { return a - b; });
                choice.season = sl2[idx] || sl2[0];
                drawSerial(v2, sl2);
            }
        };

        this.destroy = function () {};
    }

    function openCatalog() {
        var items = [
            { title: 'Популярные фильмы', path: 'movie/popular' },
            { title: 'Популярные сериалы', path: 'tv/popular' },
            { title: 'Новинки фильмов', path: 'movie/now_playing' },
            { title: 'Новинки сериалов', path: 'tv/on_the_air' },
            { title: 'Топ фильмов', path: 'movie/top_rated' },
            { title: 'Топ сериалов', path: 'tv/top_rated' },
            { title: 'Боевики', path: 'g/movie/28' },
            { title: 'Комедии', path: 'g/movie/35' },
            { title: 'Драмы', path: 'g/movie/18' },
            { title: 'Ужасы', path: 'g/movie/27' },
            { title: 'Фантастика', path: 'g/movie/878' },
            { title: 'Триллеры', path: 'g/movie/53' },
            { title: 'Мультфильмы', path: 'g/movie/16' }
        ];

        Lampa.Select.show({
            title: 'Filmix',
            items: items,
            onSelect: function (a) {
                if (a.path.indexOf('g/') === 0) {
                    var p = a.path.split('/');
                    Lampa.Activity.push({
                        url: p[1] === 'tv' ? 'discover/tv' : 'discover/movie',
                        title: a.title,
                        component: 'category_full',
                        source: 'tmdb',
                        genres: p[2],
                        page: 1
                    });
                } else {
                    Lampa.Activity.push({
                        url: a.path,
                        title: a.title,
                        component: 'category_full',
                        source: 'tmdb',
                        page: 1
                    });
                }
            },
            onBack: function () {
                Lampa.Controller.toggle('content');
            }
        });
    }

    function addSettings() {
        if (!Lampa.SettingsApi) return;

        try {
            Lampa.SettingsApi.addComponent({
                component: 'filmix_full',
                name: 'Filmix',
                icon: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M18 4l2 4h-3l-2-4h-2l2 4h-3l-2-4H8l2 4H7L5 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V4h-4z"/></svg>'
            });
        } catch (e) {}

        function param(cfg) {
            try { Lampa.SettingsApi.addParam(cfg); } catch (e) {}
        }

        param({
            component: 'filmix_full',
            param: { name: 'fxf_auth', type: 'button' },
            field: {
                name: token() ? 'Выйти из Filmix' : 'Авторизация Filmix',
                description: token() ? 'Токен сохранён' : 'Привязка по коду'
            },
            onChange: function () {
                if (token()) logout();
                else startAuth();
            }
        });

        param({
            component: 'filmix_full',
            param: {
                name: 'fxf_proxy',
                type: 'input',
                values: '',
                default: PROXY,
                placeholder: 'https://...'
            },
            field: { name: 'Прокси', description: 'CORS proxy' },
            onChange: function (v) { storageSet('proxy', v); }
        });

        param({
            component: 'filmix_full',
            param: { name: 'fxf_auto_voice', type: 'trigger', default: true },
            field: { name: 'Автовыбор озвучки' },
            onChange: function (v) { storageSet('auto_voice', v); }
        });

        param({
            component: 'filmix_full',
            param: {
                name: 'fxf_pref_voice',
                type: 'input',
                values: '',
                default: '',
                placeholder: 'LostFilm, NewStudio'
            },
            field: { name: 'Предпочитаемая озвучка' },
            onChange: function (v) { storageSet('pref_voice', v); }
        });

        param({
            component: 'filmix_full',
            param: { name: 'fxf_save_q', type: 'trigger', default: true },
            field: { name: 'Запоминать качество' },
            onChange: function (v) { storageSet('save_quality', v); }
        });
    }

    function addMenu() {
        try {
            if (Lampa.Menu && Lampa.Menu.addButton) {
                Lampa.Menu.addButton(
                    '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M18 4l2 4h-3l-2-4h-2l2 4h-3l-2-4H8l2 4H7L5 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V4h-4z"/></svg>',
                    'Filmix',
                    openCatalog
                );
                return;
            }
        } catch (e) {}

        try {
            var li = document.createElement('li');
            li.className = 'menu__item selector';
            li.innerHTML = '<div class="menu__text">Filmix</div>';
            $(li).on('hover:enter', openCatalog);
            var list = document.querySelector('.menu .menu__list');
            if (list) list.appendChild(li);
        } catch (e) {}
    }

    function register() {
        try {
            if (Lampa.Component && Lampa.Component.add) {
                Lampa.Component.add('filmix_full', Balancer);
            }
        } catch (e) {}

        window.filmix_full_balancer = Balancer;

        try {
            var m = {
                type: 'video',
                version: VERSION,
                name: 'Filmix',
                onContextMenu: function () {
                    return { name: 'Filmix', description: '' };
                },
                onContextLauch: function (card) {
                    Lampa.Activity.push({
                        url: '',
                        title: card.title || card.name || 'Filmix',
                        component: 'online',
                        search: card.title || card.name,
                        search_two: card.original_title || card.original_name,
                        movie: card,
                        page: 1
                    });
                }
            };
            Lampa.Manifest = Lampa.Manifest || {};
            if (Array.isArray(Lampa.Manifest.plugins)) Lampa.Manifest.plugins.push(m);
            else Lampa.Manifest.plugins = m;
        } catch (e) {}
    }

    function init() {
        try {
            Lampa.Lang.add({ filmix_full_name: { ru: 'Filmix', en: 'Filmix' } });
        } catch (e) {}

        uid();
        addSettings();
        register();
        addMenu();
        if (token()) loadProfile();

        try { console.log('[Filmix] v' + VERSION + ' loaded'); } catch (e) {}
    }

    if (window.appready) init();
    else {
        try {
            Lampa.Listener.follow('app', function (e) {
                if (e.type === 'ready') init();
            });
        } catch (e) {
            var n = 0;
            var t = setInterval(function () {
                n++;
                if (window.appready) {
                    clearInterval(t);
                    init();
                } else if (n > 50) clearInterval(t);
            }, 200);
        }
    }
})();

/**
 * Lampa Filmix — полноценный плагин v1.0.1
 * Каталог: TMDB | Видео/озвучки/сезоны: Filmix API
 * Авторизация, избранное, память озвучки/качества, авто-next
 */
(function () {
    'use strict';

    if (window.lampa_filmix_full) return;
    window.lampa_filmix_full = true;

    var VERSION = '1.0.1';
    var PREFIX = 'filmix_';

    var API_HOSTS = [
        'http://filmixapp.cyou',
        'http://fxapp.biz',
        'http://filmixapp.vip'
    ];
    var PROXY_DEFAULT = 'https://cors.jacred.stream/';
    var APK_DEFAULT = '2.2.13';
    var REQUEST_TIMEOUT = 12000;
    var HOST_TIMEOUT = 4500;

    var state = {
        max_quality: 720,
        profile: null,
        deviceId: null
    };

    // ---------- helpers (без Lampa до init) ----------
    function log() {
        try {
            var args = Array.prototype.slice.call(arguments);
            args.unshift('[Filmix]');
            console.log.apply(console, args);
        } catch (e) {}
    }

    function sGet(key, def) {
        try {
            return Lampa.Storage.get(PREFIX + key, def);
        } catch (e) {
            return def;
        }
    }

    function sSet(key, val) {
        try {
            Lampa.Storage.set(PREFIX + key, val);
        } catch (e) {}
    }

    function getToken() {
        return sGet('token', '') || '';
    }

    function setToken(t) {
        sSet('token', t || '');
    }

    function getProxy() {
        var p = sGet('proxy', PROXY_DEFAULT) || PROXY_DEFAULT;
        if (p.slice(-1) !== '/') p += '/';
        return p;
    }

    function isTrue(v) {
        return v === true || v === 1 || v === '1' || String(v).toLowerCase() === 'true';
    }

    function ensureDeviceId() {
        if (state.deviceId) return state.deviceId;
        var id = sGet('uid', '');
        if (!id) {
            try {
                id = Lampa.Utils.uid(16);
            } catch (e) {
                id = 'lampa' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
            }
            sSet('uid', id);
        }
        state.deviceId = id;
        return id;
    }

    function devToken(token) {
        token = typeof token === 'string' ? token : getToken();
        return 'app_lang=ru_RU' +
            '&user_dev_apk=' + encodeURIComponent(sGet('apk', APK_DEFAULT)) +
            '&user_dev_id=' + ensureDeviceId() +
            '&user_dev_name=LampaDevice' +
            '&user_dev_os=12' +
            '&user_dev_token=' + (token || '') +
            '&user_dev_vendor=Lampa';
    }

    function apiHosts() {
        var last = sGet('host', '');
        var list = API_HOSTS.slice();
        if (last) {
            list.sort(function (a, b) {
                return (b === last ? 1 : 0) - (a === last ? 1 : 0);
            });
        }
        return list;
    }

    function apiGet(network, path, query, ok, fail) {
        var hosts = apiHosts();
        var i = 0;

        (function next() {
            try {
                network.timeout(i < hosts.length - 1 ? HOST_TIMEOUT : REQUEST_TIMEOUT);
            } catch (e) {}

            var url = getProxy() + hosts[i] + '/api/v2/' + path;
            if (query) {
                try {
                    url = Lampa.Utils.addUrlComponent(url, query);
                } catch (e) {
                    url += (url.indexOf('?') >= 0 ? '&' : '?') + query;
                }
            }
            try {
                url = Lampa.Utils.addUrlComponent(url, devToken());
            } catch (e) {
                url += (url.indexOf('?') >= 0 ? '&' : '?') + devToken();
            }

            network.silent(url, function (json) {
                sSet('host', hosts[i]);
                if (ok) ok(json);
            }, function (a, c) {
                if (++i < hosts.length) next();
                else if (fail) fail(a, c);
            });
        })();
    }

    function proxyPhoto(url) {
        if (!url) return '';
        if (url.indexOf('//') === 0) url = 'https:' + url;
        if (url.indexOf('http://') === 0) url = 'https://' + url.substring(7);
        if (url.indexOf('filmix') > -1 || url.indexOf('thumbs.') > -1) {
            return getProxy() + url;
        }
        return url;
    }

    // ---------- профиль ----------
    function normalizeProfile(raw) {
        if (!raw || typeof raw !== 'object') return null;
        var user = raw.user_data || raw;
        if (!user || typeof user !== 'object') return null;

        var login = user.login || user.user_login || '';
        var name = user.display_name || user.name || user.username || login;
        if (!login && !name) return null;

        var isPro = isTrue(user.is_pro);
        var isProPlus = isTrue(user.is_pro_plus);

        return {
            login: login,
            name: name,
            photo: proxyPhoto(user.avatar || user.photo || user.avatar_url || ''),
            is_pro: isPro,
            is_pro_plus: isProPlus,
            quality: isProPlus ? 2160 : (isPro ? 1080 : 720)
        };
    }

    function loadProfile(cb) {
        if (!getToken()) {
            if (cb) cb(null);
            return;
        }
        var network = new Lampa.Reguest();
        apiGet(network, 'user_profile', '', function (json) {
            var profile = normalizeProfile(json);
            if (profile) {
                state.profile = profile;
                state.max_quality = profile.quality;
            }
            if (cb) cb(profile);
        }, function () {
            if (cb) cb(null);
        });
    }

    // ---------- авторизация ----------
    function startAuth() {
        var network = new Lampa.Reguest();
        var checkTimer = null;
        var code = '';

        function stopCheck() {
            if (checkTimer) {
                clearInterval(checkTimer);
                checkTimer = null;
            }
        }

        apiGet(network, 'user_dev_reg', 'user_dev_name=LampaDevice', function (json) {
            if (!(json && json.code)) {
                Lampa.Noty.show('Ошибка получения кода');
                return;
            }
            code = json.code;

            var html = $('<div class="about">' +
                '<div style="text-align:center;margin-bottom:1.2em">' +
                '<div style="font-size:2em;font-weight:bold;letter-spacing:0.12em;margin:0.4em 0">' + code + '</div>' +
                '<div style="opacity:0.75">Откройте filmix.ac → Профиль → Устройства<br>и введите этот код</div>' +
                '</div>' +
                '<div style="text-align:center;opacity:0.5">Ожидание подтверждения…</div>' +
                '</div>');

            Lampa.Modal.open({
                title: 'Авторизация Filmix',
                html: html,
                size: 'medium',
                onBack: function () {
                    stopCheck();
                    Lampa.Modal.close();
                    Lampa.Controller.toggle('settings');
                }
            });

            checkTimer = setInterval(function () {
                apiGet(network, 'user_dev_chk', 'code=' + encodeURIComponent(code), function (res) {
                    if (res && (res.auth === 1 || res.auth === true) && res.token) {
                        stopCheck();
                        setToken(res.token);
                        Lampa.Modal.close();
                        loadProfile(function (p) {
                            Lampa.Noty.show('Filmix: успешно' + (p ? ' (' + p.name + ')' : ''));
                            try { Lampa.Settings.update(); } catch (e) {}
                        });
                    }
                }, function () {});
            }, 4000);
        }, function () {
            Lampa.Noty.show('Ошибка авторизации Filmix');
        });
    }

    function logout() {
        setToken('');
        state.profile = null;
        state.max_quality = 720;
        Lampa.Noty.show('Вы вышли из Filmix');
        try { Lampa.Settings.update(); } catch (e) {}
    }

    // ---------- поиск filmix id ----------
    function searchFilmixId(movie, cb) {
        var network = new Lampa.Reguest();
        var title = movie.title || movie.name || '';
        var orig = movie.original_title || movie.original_name || '';
        var year = parseInt(String(movie.release_date || movie.first_air_date || '0000').slice(0, 4), 10) || 0;

        var cacheKey = 'id_' + (movie.id || '') + '_' + (movie.imdb_id || '');
        var cached = sGet(cacheKey, null);
        if (cached) {
            cb(cached);
            return;
        }

        function pickBest(list) {
            if (!list || !list.length) {
                cb(null);
                return;
            }
            list.forEach(function (c) {
                if (c.alt_name) {
                    var parts = String(c.alt_name).split('-');
                    c._year = parseInt(parts[parts.length - 1], 10) || 0;
                } else {
                    c._year = parseInt(c.year, 10) || 0;
                }
            });

            var card = list.find(function (c) { return c._year === year; });
            if (!card && orig) {
                card = list.find(function (c) {
                    return String(c.original_title || '').toLowerCase() === String(orig).toLowerCase();
                });
            }
            if (!card) {
                card = list.find(function (c) { return Math.abs(c._year - year) <= 1; });
            }
            if (!card && list.length === 1) card = list[0];

            if (card && card.id) {
                sSet(cacheKey, card.id);
                cb(card.id);
            } else {
                cb(null, list);
            }
        }

        apiGet(network, 'search', 'story=' + encodeURIComponent(title), function (json) {
            if (json && json.length) {
                pickBest(json);
                return;
            }
            if (orig && orig !== title) {
                apiGet(network, 'search', 'story=' + encodeURIComponent(orig), function (json2) {
                    pickBest(json2);
                }, function () { cb(null); });
            } else {
                cb(null);
            }
        }, function () {
            cb(null);
        });
    }

    // ---------- разбор player_links ----------
    function parsePlayerLinks(data, maxQ) {
        maxQ = maxQ || state.max_quality || 720;
        var result = [];
        var pl = (data && data.player_links) || {};

        // фильм
        if (pl.movie && Array.isArray(pl.movie)) {
            pl.movie.forEach(function (item, idx) {
                var voice = {
                    id: idx,
                    name: item.translation || item.name || ('Озвучка ' + (idx + 1)),
                    files: []
                };
                var quals = item.qualities || item.files || null;
                if (quals && typeof quals === 'object') {
                    Object.keys(quals).forEach(function (q) {
                        var qNum = parseInt(q, 10);
                        if (!isNaN(qNum) && qNum <= maxQ && typeof quals[q] === 'string') {
                            voice.files.push({ quality: qNum, url: quals[q], season: 0, episode: 0 });
                        }
                    });
                }
                if (item.link || item.url) {
                    voice.files.push({ quality: maxQ, url: item.link || item.url, season: 0, episode: 0 });
                }
                if (voice.files.length) {
                    voice.files.sort(function (a, b) { return b.quality - a.quality; });
                    result.push(voice);
                }
            });
        }

        // сериал
        var playlist = pl.playlist;
        if (playlist) {
            var seasonEntries = [];
            if (Array.isArray(playlist)) {
                playlist.forEach(function (s, i) {
                    seasonEntries.push({ key: String(i + 1), episodes: s });
                });
            } else if (typeof playlist === 'object') {
                Object.keys(playlist).sort(function (a, b) {
                    return parseInt(a, 10) - parseInt(b, 10);
                }).forEach(function (k) {
                    seasonEntries.push({ key: k === '-1' ? '1' : k, episodes: playlist[k] });
                });
            }

            var voiceMap = {};
            seasonEntries.forEach(function (sk) {
                var seasonNum = parseInt(sk.key, 10) || 1;
                var eps = sk.episodes;
                if (!Array.isArray(eps)) return;

                eps.forEach(function (ep, epIdx) {
                    var voiceName = ep.translation || ep.name || 'Озвучка';
                    if (!voiceMap[voiceName]) {
                        voiceMap[voiceName] = {
                            id: Object.keys(voiceMap).length,
                            name: voiceName,
                            files: []
                        };
                    }
                    var episodeNum = ep.episode || ep.ep || (epIdx + 1);
                    var quals = ep.qualities || ep.files || null;

                    if (quals && typeof quals === 'object' && !Array.isArray(quals)) {
                        Object.keys(quals).forEach(function (q) {
                            var qNum = parseInt(q, 10);
                            if (!isNaN(qNum) && qNum <= maxQ && typeof quals[q] === 'string') {
                                voiceMap[voiceName].files.push({
                                    quality: qNum,
                                    url: quals[q],
                                    season: seasonNum,
                                    episode: episodeNum
                                });
                            }
                        });
                    }
                    if (ep.link || ep.url) {
                        voiceMap[voiceName].files.push({
                            quality: maxQ,
                            url: ep.link || ep.url,
                            season: seasonNum,
                            episode: episodeNum
                        });
                    }
                });
            });

            Object.keys(voiceMap).forEach(function (k) {
                var v = voiceMap[k];
                if (v.files.length) {
                    v.files.sort(function (a, b) {
                        if (a.season !== b.season) return a.season - b.season;
                        if (a.episode !== b.episode) return a.episode - b.episode;
                        return b.quality - a.quality;
                    });
                    result.push(v);
                }
            });
        }

        return result;
    }

    function pickVoice(voices, movieId) {
        if (!voices || !voices.length) return null;
        if (!sGet('auto_voice', true)) return voices[0];

        var pref = String(sGet('pref_voice', '') || '')
            .toLowerCase()
            .split(',')
            .map(function (s) { return s.trim(); })
            .filter(Boolean);

        var last = sGet('voice_' + movieId, '');
        if (last) {
            var found = voices.find(function (v) { return v.name === last; });
            if (found) return found;
        }
        for (var i = 0; i < pref.length; i++) {
            var p = pref[i];
            var foundPref = voices.find(function (v) {
                return v.name.toLowerCase().indexOf(p) !== -1;
            });
            if (foundPref) return foundPref;
        }
        return voices[0];
    }

    function pickQuality(files, movieId, season, episode) {
        if (!files || !files.length) return null;
        var save = sGet('save_quality', true);
        var key = 'qual_' + movieId + (season ? '_' + season + 'x' + episode : '');
        var lastQ = save ? parseInt(sGet(key, 0), 10) : 0;

        if (lastQ) {
            var exact = files.find(function (f) { return f.quality === lastQ; });
            if (exact) return exact;
            var lower = files.filter(function (f) { return f.quality <= lastQ; });
            if (lower.length) return lower[0];
        }
        return files[0];
    }

    function rememberVoice(movieId, name) {
        if (movieId && name) sSet('voice_' + movieId, name);
    }

    function rememberQuality(movieId, quality, season, episode) {
        if (!sGet('save_quality', true)) return;
        var key = 'qual_' + movieId + (season ? '_' + season + 'x' + episode : '');
        sSet(key, quality);
    }

    function getPost(filmixId, cb, fail) {
        var network = new Lampa.Reguest();
        function fetchPost() {
            apiGet(network, 'post/' + filmixId, '', function (data) {
                if (data && data.player_links) cb(data);
                else if (fail) fail();
            }, function (a, c) {
                if (fail) fail(a, c);
            });
        }
        if (getToken() && !state.profile) {
            loadProfile(function () { fetchPost(); });
        } else {
            fetchPost();
        }
    }

    // ---------- балансер (online) ----------
    function FilmixBalancer(component, object) {
        var self = this;
        var choice = { season: 0, voice: 0, voice_name: '' };
        var voices = [];
        var movie = (object && object.movie) ? object.movie : (object || {});
        var movieId = movie.id || movie.imdb_id || '';

        this.search = function (_object, data) {
            if (_object) {
                object = _object;
                movie = object.movie || object;
                movieId = movie.id || movie.imdb_id || '';
            }
            try { component.loading(true); } catch (e) {}

            searchFilmixId(movie, function (id, similars) {
                if (id) {
                    self.find(id);
                } else if (similars && similars.length) {
                    try {
                        component.similars(similars.map(function (c) {
                            return {
                                id: c.id,
                                title: c.title || c.name,
                                original_title: c.original_title,
                                year: c._year || c.year,
                                poster: proxyPhoto(c.poster)
                            };
                        }));
                        component.loading(false);
                    } catch (e) {
                        component.emptyForQuery(movie.title || movie.name || '');
                    }
                } else {
                    try {
                        component.emptyForQuery(movie.title || movie.name || '');
                    } catch (e) {
                        try { component.empty('Ничего не найдено на Filmix'); } catch (e2) {}
                    }
                }
            });
        };

        this.find = function (id) {
            getPost(id, function (data) {
                voices = parsePlayerLinks(data);
                if (!voices.length) {
                    try { component.empty('Ничего не найдено на Filmix'); } catch (e) {}
                    return;
                }

                var voice = pickVoice(voices, movieId);
                choice.voice = Math.max(0, voices.indexOf(voice));
                choice.voice_name = voice.name;

                var seasons = {};
                voice.files.forEach(function (f) {
                    if (f.season) seasons[f.season] = true;
                });
                var seasonList = Object.keys(seasons).map(Number).sort(function (a, b) { return a - b; });

                if (seasonList.length) {
                    choice.season = seasonList[0];
                    appendSerial(voice, seasonList);
                } else {
                    appendMovie(voice);
                }
            }, function () {
                try { component.empty('Ошибка загрузки Filmix'); } catch (e) {}
            });
        };

        function appendMovie(voice) {
            var files = voice.files.filter(function (f) { return !f.season; });
            var file = pickQuality(files, movieId);

            try { component.reset(); } catch (e) {}
            try {
                component.filter({
                    voice: voices.map(function (v) { return v.name; }),
                    voice_sel: choice.voice
                }, choice);
            } catch (e) {}

            if (file) {
                try {
                    component.append({
                        title: voice.name,
                        quality: file.quality + 'p',
                        info: '',
                        url: file.url,
                        timeline: object && object.timeline,
                        callback: function () {
                            rememberVoice(movieId, voice.name);
                            rememberQuality(movieId, file.quality);
                        }
                    });
                } catch (e) {}
            }

            try {
                component.loading(false);
                component.end();
            } catch (e) {}
        }

        function appendSerial(voice, seasonList) {
            try { component.reset(); } catch (e) {}
            try {
                component.filter({
                    season: seasonList.map(function (s) { return 'Сезон ' + s; }),
                    voice: voices.map(function (v) { return v.name; }),
                    season_sel: Math.max(0, seasonList.indexOf(choice.season)),
                    voice_sel: choice.voice
                }, choice);
            } catch (e) {}

            var episodes = voice.files.filter(function (f) { return f.season === choice.season; });
            var epMap = {};
            episodes.forEach(function (f) {
                if (!epMap[f.episode] || epMap[f.episode].quality < f.quality) {
                    epMap[f.episode] = f;
                }
            });

            Object.keys(epMap).map(Number).sort(function (a, b) { return a - b; }).forEach(function (ep) {
                var variants = voice.files.filter(function (x) {
                    return x.season === choice.season && x.episode === ep;
                });
                var preferred = pickQuality(variants, movieId, choice.season, ep) || epMap[ep];

                try {
                    component.append({
                        title: 'Серия ' + ep,
                        quality: preferred.quality + 'p',
                        info: voice.name,
                        season: choice.season,
                        episode: ep,
                        url: preferred.url,
                        timeline: object && object.timeline,
                        callback: function () {
                            rememberVoice(movieId, voice.name);
                            rememberQuality(movieId, preferred.quality, choice.season, ep);
                        }
                    });
                } catch (e) {}
            });

            try {
                component.loading(false);
                component.end();
            } catch (e) {}
        }

        this.filter = function (type, data) {
            if (type === 'voice') {
                choice.voice = data;
                choice.voice_name = voices[data] ? voices[data].name : '';
                var v = voices[data];
                if (!v) return;

                var seasons = {};
                v.files.forEach(function (f) {
                    if (f.season) seasons[f.season] = true;
                });
                var seasonList = Object.keys(seasons).map(Number).sort(function (a, b) { return a - b; });
                if (seasonList.length) {
                    if (seasonList.indexOf(choice.season) === -1) choice.season = seasonList[0];
                    appendSerial(v, seasonList);
                } else {
                    appendMovie(v);
                }
            } else if (type === 'season') {
                var v2 = voices[choice.voice];
                if (!v2) return;
                var seasons2 = {};
                v2.files.forEach(function (f) {
                    if (f.season) seasons2[f.season] = true;
                });
                var seasonList2 = Object.keys(seasons2).map(Number).sort(function (a, b) { return a - b; });
                choice.season = seasonList2[data] || seasonList2[0];
                appendSerial(v2, seasonList2);
            }
        };

        this.destroy = function () {};
    }

    // ---------- каталог TMDB ----------
    function openCatalog() {
        var items = [
            { title: 'Популярные фильмы', path: 'movie/popular' },
            { title: 'Популярные сериалы', path: 'tv/popular' },
            { title: 'Новинки — фильмы', path: 'movie/now_playing' },
            { title: 'Новинки — сериалы', path: 'tv/on_the_air' },
            { title: 'Топ рейтинг — фильмы', path: 'movie/top_rated' },
            { title: 'Топ рейтинг — сериалы', path: 'tv/top_rated' },
            { title: 'Боевики', path: 'genre/movie/28' },
            { title: 'Комедии', path: 'genre/movie/35' },
            { title: 'Драмы', path: 'genre/movie/18' },
            { title: 'Ужасы', path: 'genre/movie/27' },
            { title: 'Фантастика', path: 'genre/movie/878' },
            { title: 'Триллеры', path: 'genre/movie/53' },
            { title: 'Мультфильмы', path: 'genre/movie/16' },
            { title: 'Мелодрамы', path: 'genre/movie/10749' }
        ];

        Lampa.Select.show({
            title: 'Filmix',
            items: items.map(function (it) {
                return { title: it.title, path: it.path };
            }),
            onSelect: function (a) {
                openTmdb(a.path, a.title);
            },
            onBack: function () {
                Lampa.Controller.toggle('content');
            }
        });
    }

    function openTmdb(path, title) {
        if (path.indexOf('genre/') === 0) {
            var parts = path.split('/');
            var type = parts[1];
            var gid = parts[2];
            Lampa.Activity.push({
                url: type === 'tv' ? 'discover/tv' : 'discover/movie',
                title: title,
                component: 'category_full',
                source: 'tmdb',
                genres: gid,
                page: 1
            });
        } else {
            Lampa.Activity.push({
                url: path,
                title: title,
                component: 'category_full',
                source: 'tmdb',
                page: 1
            });
        }
    }

    function openFavorites() {
        if (!getToken()) {
            Lampa.Noty.show('Сначала авторизуйтесь в Filmix');
            startAuth();
            return;
        }
        var network = new Lampa.Reguest();
        try { Lampa.Loading.start(); } catch (e) {}

        apiGet(network, 'favourites', 'page=1&orderby=date&orderdir=desc', function (json) {
            try { Lampa.Loading.stop(); } catch (e) {}
            var list = Array.isArray(json) ? json : ((json && (json.items || json.list)) || []);
            if (!list.length) {
                Lampa.Noty.show('Избранное пусто');
                return;
            }
            var cards = list.map(function (c) {
                return {
                    id: c.id,
                    title: c.title || c.name,
                    original_title: c.original_title,
                    poster: proxyPhoto(c.poster || c.poster_path),
                    year: c.year,
                    source: 'filmix'
                };
            });
            Lampa.Activity.push({
                component: 'category_full',
                title: 'Избранное Filmix',
                cards: cards,
                page: 1
            });
        }, function () {
            try { Lampa.Loading.stop(); } catch (e) {}
            Lampa.Noty.show('Не удалось загрузить избранное');
        });
    }

    // ---------- настройки ----------
    function addSettings() {
        if (!Lampa.SettingsApi) return;

        try {
            Lampa.SettingsApi.addComponent({
                component: 'filmix_full',
                name: 'Filmix',
                icon: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M18 4l2 4h-3l-2-4h-2l2 4h-3l-2-4H8l2 4H7L5 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V4h-4z"/></svg>'
            });
        } catch (e) {
            log('addComponent failed', e);
        }

        function addParam(cfg) {
            try {
                Lampa.SettingsApi.addParam(cfg);
            } catch (e) {
                log('addParam failed', cfg && cfg.param && cfg.param.name, e);
            }
        }

        addParam({
            component: 'filmix_full',
            param: { name: 'filmix_full_auth', type: 'button' },
            field: {
                name: getToken() ? 'Выйти из Filmix' : 'Авторизация Filmix',
                description: getToken()
                    ? ((state.profile && state.profile.name) ? state.profile.name : 'Токен сохранён')
                    : 'Привязка устройства по коду'
            },
            onChange: function () {
                if (getToken()) logout();
                else startAuth();
            }
        });

        addParam({
            component: 'filmix_full',
            param: { name: 'filmix_full_fav', type: 'button' },
            field: {
                name: 'Избранное Filmix',
                description: 'Список избранного с аккаунта'
            },
            onChange: function () {
                openFavorites();
            }
        });

        addParam({
            component: 'filmix_full',
            param: {
                name: 'filmix_proxy',
                type: 'input',
                default: PROXY_DEFAULT,
                placeholder: 'https://cors...'
            },
            field: {
                name: 'Прокси',
                description: 'CORS-прокси для API Filmix'
            },
            onChange: function (v) {
                sSet('proxy', v);
            }
        });

        addParam({
            component: 'filmix_full',
            param: { name: 'filmix_auto_voice', type: 'trigger', default: true },
            field: {
                name: 'Автовыбор озвучки',
                description: 'Брать последнюю или предпочитаемую'
            },
            onChange: function (v) {
                sSet('auto_voice', v);
            }
        });

        addParam({
            component: 'filmix_full',
            param: {
                name: 'filmix_pref_voice',
                type: 'input',
                default: '',
                placeholder: 'LostFilm, NewStudio'
            },
            field: {
                name: 'Предпочитаемая озвучка',
                description: 'Через запятую, по приоритету'
            },
            onChange: function (v) {
                sSet('pref_voice', v);
            }
        });

        addParam({
            component: 'filmix_full',
            param: { name: 'filmix_save_quality', type: 'trigger', default: true },
            field: {
                name: 'Запоминать качество',
                description: 'Сохранять выбранное качество'
            },
            onChange: function (v) {
                sSet('save_quality', v);
            }
        });

        addParam({
            component: 'filmix_full',
            param: { name: 'filmix_auto_next', type: 'trigger', default: true },
            field: {
                name: 'Автопереход к серии',
                description: 'Следующая серия после окончания'
            },
            onChange: function (v) {
                sSet('auto_next', v);
            }
        });
    }

    // ---------- меню ----------
    function addMenu() {
        // Современный API
        try {
            if (Lampa.Menu && typeof Lampa.Menu.addButton === 'function') {
                Lampa.Menu.addButton(
                    '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M18 4l2 4h-3l-2-4h-2l2 4h-3l-2-4H8l2 4H7L5 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V4h-4z"/></svg>',
                    'Filmix',
                    function () { openCatalog(); }
                );
                return;
            }
        } catch (e) {
            log('Menu.addButton failed', e);
        }

        // Fallback: DOM
        try {
            var btn = $('<li class="menu__item selector"><div class="menu__ico"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M18 4l2 4h-3l-2-4h-2l2 4h-3l-2-4H8l2 4H7L5 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V4h-4z"/></svg></div><div class="menu__text">Filmix</div></li>');
            btn.on('hover:enter', function () {
                openCatalog();
            });
            var list = $('.menu .menu__list').eq(0);
            if (list.length) list.append(btn);
        } catch (e) {
            log('menu DOM fallback failed', e);
        }
    }

    // ---------- регистрация online-источника ----------
    function registerOnline() {
        // Как компонент
        try {
            if (Lampa.Component && Lampa.Component.add) {
                Lampa.Component.add('filmix_full', FilmixBalancer);
            }
        } catch (e) {
            log('Component.add failed', e);
        }

        // Глобальная ссылка для prestige/online
        window.filmix_full_balancer = FilmixBalancer;

        // Manifest (контекстное меню карточки)
        try {
            var manifest = {
                type: 'video',
                version: VERSION,
                name: 'Filmix',
                description: 'Filmix online source',
                onContextMenu: function () {
                    return {
                        name: 'Filmix',
                        description: 'Смотреть через Filmix'
                    };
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
            // Некоторые сборки ждут массив, некоторые — один объект
            if (Array.isArray(Lampa.Manifest.plugins)) {
                Lampa.Manifest.plugins.push(manifest);
            } else {
                Lampa.Manifest.plugins = manifest;
            }
        } catch (e) {
            log('Manifest failed', e);
        }
    }

    // ---------- init ----------
    function init() {
        try {
            Lampa.Lang.add({
                filmix_menu: { ru: 'Filmix', en: 'Filmix', uk: 'Filmix' }
            });
        } catch (e) {}

        ensureDeviceId();
        addSettings();
        registerOnline();
        addMenu();

        if (getToken()) {
            loadProfile();
        }

        log('v' + VERSION + ' ready');
    }

    if (window.appready) {
        init();
    } else if (window.Lampa && Lampa.Listener) {
        Lampa.Listener.follow('app', function (e) {
            if (e && e.type === 'ready') init();
        });
    } else {
        // самый поздний fallback
        var tries = 0;
        var t = setInterval(function () {
            tries++;
            if (window.appready || (window.Lampa && Lampa.SettingsApi)) {
                clearInterval(t);
                init();
            } else if (tries > 40) {
                clearInterval(t);
                log('init timeout');
            }
        }, 250);
    }
})();

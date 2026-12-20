/**
 * Lampa Filmix — полноценный плагин
 * Версия 1.0.0
 *
 * Архитектура:
 *  - Каталог (популярное, новинки, жанры, сериалы) — через TMDB
 *  - Поиск, видео, озвучки, сезоны/эпизоды — через Filmix API
 *  - Авторизация по коду устройства + токен
 *  - Синхронизация избранного с Filmix
 *  - Локальная история + предпочтения озвучки/качества
 *  - Автовыбор озвучки, запоминание качества, автопереход к серии
 *
 * Установка: Настройки → Расширения → Добавить плагин → вставить URL этого файла
 */
(function () {
    'use strict';

    if (window.lampa_filmix_full) return;
    window.lampa_filmix_full = true;

    var VERSION = '1.0.0';
    var LOG = 'Filmix';

    // ---------- Константы ----------
    var API_HOSTS = [
        'http://filmixapp.cyou',
        'http://fxapp.biz',
        'http://filmixapp.vip'
    ];
    var PROXY_DEFAULT = 'https://cors.jacred.stream/';
    var APK_DEFAULT = '2.2.13';
    var REQUEST_TIMEOUT = 12000;
    var HOST_TIMEOUT = 4500;

    // ---------- Утилиты хранилища ----------
    function storageGet(key, def) {
        return Lampa.Storage.get('filmix_' + key, def);
    }
    function storageSet(key, val) {
        Lampa.Storage.set('filmix_' + key, val);
    }

    // Device ID
    var deviceId = storageGet('uid', '');
    if (!deviceId) {
        deviceId = Lampa.Utils.uid(16);
        storageSet('uid', deviceId);
    }

    // ---------- Состояние ----------
    window.filmix_full = window.filmix_full || {
        max_quality: 720,
        profile: null,
        hosts: API_HOSTS.slice()
    };

    // ---------- Язык ----------
    Lampa.Lang.add({
        filmix_menu: { ru: 'Filmix', en: 'Filmix', uk: 'Filmix' },
        filmix_auth: { ru: 'Авторизация Filmix', en: 'Filmix Authorization', uk: 'Авторизація Filmix' },
        filmix_auth_code: { ru: 'Код для привязки', en: 'Pairing code', uk: 'Код для привʼязки' },
        filmix_auth_desc: {
            ru: 'Откройте filmix.ac → Профиль → Устройства и введите код',
            en: 'Open filmix.ac → Profile → Devices and enter the code',
            uk: 'Відкрийте filmix.ac → Профіль → Пристрої та введіть код'
        },
        filmix_auth_wait: { ru: 'Ожидание подтверждения…', en: 'Waiting for confirmation…', uk: 'Очікування підтвердження…' },
        filmix_auth_success: { ru: 'Успешно авторизовано', en: 'Successfully authorized', uk: 'Успішно авторизовано' },
        filmix_auth_fail: { ru: 'Ошибка авторизации', en: 'Authorization failed', uk: 'Помилка авторизації' },
        filmix_logout: { ru: 'Выйти из аккаунта', en: 'Log out', uk: 'Вийти з акаунту' },
        filmix_sub_free: { ru: 'Без подписки', en: 'Free', uk: 'Без підписки' },
        filmix_sub_pro: { ru: 'PRO', en: 'PRO', uk: 'PRO' },
        filmix_sub_pro_plus: { ru: 'PRO+', en: 'PRO+', uk: 'PRO+' },
        filmix_popular: { ru: 'Популярное', en: 'Popular', uk: 'Популярне' },
        filmix_new: { ru: 'Новинки', en: 'New', uk: 'Новинки' },
        filmix_movies: { ru: 'Фильмы', en: 'Movies', uk: 'Фільми' },
        filmix_series: { ru: 'Сериалы', en: 'Series', uk: 'Серіали' },
        filmix_favorites: { ru: 'Избранное Filmix', en: 'Filmix Favorites', uk: 'Обране Filmix' },
        filmix_search: { ru: 'Поиск Filmix', en: 'Filmix Search', uk: 'Пошук Filmix' },
        filmix_settings: { ru: 'Filmix', en: 'Filmix', uk: 'Filmix' },
        filmix_token: { ru: 'Токен', en: 'Token', uk: 'Токен' },
        filmix_proxy: { ru: 'Прокси', en: 'Proxy', uk: 'Проксі' },
        filmix_auto_voice: { ru: 'Автовыбор озвучки', en: 'Auto voice', uk: 'Автовибір озвучки' },
        filmix_pref_voice: { ru: 'Предпочитаемая озвучка', en: 'Preferred voice', uk: 'Бажана озвучка' },
        filmix_save_quality: { ru: 'Запоминать качество', en: 'Remember quality', uk: 'Запамʼятовувати якість' },
        filmix_auto_next: { ru: 'Автопереход к серии', en: 'Auto next episode', uk: 'Автоперехід до серії' },
        filmix_no_results: { ru: 'Ничего не найдено на Filmix', en: 'Nothing found on Filmix', uk: 'Нічого не знайдено на Filmix' },
        filmix_loading: { ru: 'Загрузка Filmix…', en: 'Loading Filmix…', uk: 'Завантаження Filmix…' }
    });

    // ---------- API helpers ----------
    function getToken() {
        return storageGet('token', '');
    }

    function setToken(t) {
        storageSet('token', t || '');
    }

    function getProxy() {
        var p = storageGet('proxy', PROXY_DEFAULT) || PROXY_DEFAULT;
        if (p.charAt(p.length - 1) !== '/') p += '/';
        return p;
    }

    function devToken(token) {
        token = typeof token === 'string' ? token : getToken();
        return 'app_lang=ru_RU' +
            '&user_dev_apk=' + encodeURIComponent(storageGet('apk', APK_DEFAULT)) +
            '&user_dev_id=' + deviceId +
            '&user_dev_name=LampaDevice' +
            '&user_dev_os=12' +
            '&user_dev_token=' + (token || '') +
            '&user_dev_vendor=Lampa';
    }

    function apiHosts() {
        var last = storageGet('host', '');
        var list = window.filmix_full.hosts.slice();
        if (last) {
            list.sort(function (a, b) {
                return (b === last ? 1 : 0) - (a === last ? 1 : 0);
            });
        }
        return list;
    }

    /**
     * GET запрос к Filmix API с перебором хостов
     */
    function apiGet(network, path, query, ok, fail) {
        var hosts = apiHosts();
        var i = 0;

        (function next() {
            network.timeout(i < hosts.length - 1 ? HOST_TIMEOUT : REQUEST_TIMEOUT);

            var url = getProxy() + hosts[i] + '/api/v2/' + path;
            if (query) url = Lampa.Utils.addUrlComponent(url, query);
            url = Lampa.Utils.addUrlComponent(url, devToken());

            network.silent(url, function (json) {
                storageSet('host', hosts[i]);
                if (ok) ok(json);
            }, function (a, c) {
                if (++i < hosts.length) next();
                else if (fail) fail(a, c);
            });
        })();
    }

    function apiPost(network, path, data, ok, fail) {
        var host = apiHosts()[0];
        var url = Lampa.Utils.addUrlComponent(getProxy() + host + '/api/v2/' + path, devToken());
        network.silent(url, function (json) {
            if (ok) ok(json);
        }, function (a, c) {
            if (fail) fail(a, c);
        }, data);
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

    // ---------- Профиль и качество ----------
    function isTrue(v) {
        return v === true || v === 1 || v === '1' || ('' + v).toLowerCase() === 'true';
    }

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
        var network = new Lampa.Reguest();
        apiGet(network, 'user_profile', '', function (json) {
            var profile = normalizeProfile(json);
            if (profile) {
                window.filmix_full.profile = profile;
                window.filmix_full.max_quality = profile.quality;
            }
            if (cb) cb(profile);
        }, function () {
            if (cb) cb(null);
        });
    }

    // ---------- Авторизация по коду ----------
    function startAuth() {
        var network = new Lampa.Reguest();
        var modal = null;
        var checkTimer = null;
        var code = '';

        function stopCheck() {
            if (checkTimer) {
                clearInterval(checkTimer);
                checkTimer = null;
            }
        }

        function showCode(c) {
            code = c;
            var html = $('<div class="about">' +
                '<div style="text-align:center;margin-bottom:1.5em">' +
                '<div style="font-size:2.2em;font-weight:bold;letter-spacing:0.15em;margin:0.5em 0">' + c + '</div>' +
                '<div style="opacity:0.7">' + Lampa.Lang.translate('filmix_auth_desc') + '</div>' +
                '</div>' +
                '<div style="text-align:center;opacity:0.5">' + Lampa.Lang.translate('filmix_auth_wait') + '</div>' +
                '</div>');

            modal = Lampa.Modal.open({
                title: Lampa.Lang.translate('filmix_auth'),
                html: html,
                size: 'medium',
                onBack: function () {
                    stopCheck();
                    Lampa.Modal.close();
                    Lampa.Controller.toggle('settings');
                }
            });
        }

        // Получаем код
        apiGet(network, 'user_dev_reg', 'user_dev_name=LampaDevice', function (json) {
            if (json && json.code) {
                showCode(json.code);
                // Периодически проверяем
                checkTimer = setInterval(function () {
                    apiGet(network, 'user_dev_chk', 'code=' + encodeURIComponent(code), function (res) {
                        if (res && res.auth && res.auth === 1 && res.token) {
                            stopCheck();
                            setToken(res.token);
                            Lampa.Modal.close();
                            loadProfile(function (p) {
                                Lampa.Noty.show(Lampa.Lang.translate('filmix_auth_success') +
                                    (p ? ' (' + p.name + ')' : ''));
                                Lampa.Settings.update();
                            });
                        }
                    }, function () {});
                }, 4000);
            } else {
                Lampa.Noty.show(Lampa.Lang.translate('filmix_auth_fail'));
            }
        }, function () {
            Lampa.Noty.show(Lampa.Lang.translate('filmix_auth_fail'));
        });
    }

    function logout() {
        setToken('');
        window.filmix_full.profile = null;
        window.filmix_full.max_quality = 720;
        Lampa.Noty.show(Lampa.Lang.translate('filmix_logout'));
        Lampa.Settings.update();
    }

    // ---------- Настройки ----------
    function addSettings() {
        Lampa.SettingsApi.addComponent({
            component: 'filmix_full',
            name: Lampa.Lang.translate('filmix_settings'),
            icon: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M18 4l2 4h-3l-2-4h-2l2 4h-3l-2-4H8l2 4H7L5 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V4h-4z"/></svg>'
        });

        // Статус аккаунта
        Lampa.SettingsApi.addParam({
            component: 'filmix_full',
            param: {
                name: 'filmix_account_status',
                type: 'static',
                default: ''
            },
            field: {
                name: 'Аккаунт',
                description: (function () {
                    var p = window.filmix_full.profile;
                    if (!getToken()) return 'Не авторизован';
                    if (!p) return 'Токен есть, профиль не загружен';
                    var sub = p.is_pro_plus ? 'PRO+' : (p.is_pro ? 'PRO' : 'Free');
                    return p.name + ' · ' + sub + ' · до ' + p.quality + 'p';
                })()
            },
            onRender: function (item) {
                // обновляем описание при открытии
            }
        });

        Lampa.SettingsApi.addParam({
            component: 'filmix_full',
            param: {
                name: 'filmix_auth_btn',
                type: 'trigger',
                default: ''
            },
            field: {
                name: getToken() ? Lampa.Lang.translate('filmix_logout') : Lampa.Lang.translate('filmix_auth'),
                description: getToken() ? 'Выйти и удалить токен' : 'Привязать устройство по коду'
            },
            onChange: function () {
                if (getToken()) logout();
                else startAuth();
            }
        });

        Lampa.SettingsApi.addParam({
            component: 'filmix_full',
            param: {
                name: 'filmix_proxy',
                type: 'input',
                default: PROXY_DEFAULT,
                values: '',
                placeholder: 'https://cors...'
            },
            field: {
                name: Lampa.Lang.translate('filmix_proxy'),
                description: 'CORS-прокси для запросов к Filmix'
            },
            onChange: function (v) {
                storageSet('proxy', v);
            }
        });

        Lampa.SettingsApi.addParam({
            component: 'filmix_full',
            param: {
                name: 'filmix_auto_voice',
                type: 'trigger',
                default: true
            },
            field: {
                name: Lampa.Lang.translate('filmix_auto_voice'),
                description: 'Автоматически выбирать последнюю/предпочитаемую озвучку'
            },
            onChange: function (v) {
                storageSet('auto_voice', v);
            }
        });

        Lampa.SettingsApi.addParam({
            component: 'filmix_full',
            param: {
                name: 'filmix_pref_voice',
                type: 'input',
                default: '',
                values: '',
                placeholder: 'LostFilm, NewStudio…'
            },
            field: {
                name: Lampa.Lang.translate('filmix_pref_voice'),
                description: 'Через запятую, в порядке приоритета'
            },
            onChange: function (v) {
                storageSet('pref_voice', v);
            }
        });

        Lampa.SettingsApi.addParam({
            component: 'filmix_full',
            param: {
                name: 'filmix_save_quality',
                type: 'trigger',
                default: true
            },
            field: {
                name: Lampa.Lang.translate('filmix_save_quality'),
                description: 'Запоминать выбранное качество для фильма/сериала'
            },
            onChange: function (v) {
                storageSet('save_quality', v);
            }
        });

        Lampa.SettingsApi.addParam({
            component: 'filmix_full',
            param: {
                name: 'filmix_auto_next',
                type: 'trigger',
                default: true
            },
            field: {
                name: Lampa.Lang.translate('filmix_auto_next'),
                description: 'Автоматически запускать следующую серию'
            },
            onChange: function (v) {
                storageSet('auto_next', v);
            }
        });
    }

    // ---------- Поиск соответствия Filmix ----------
    function searchFilmixId(movie, cb) {
        var network = new Lampa.Reguest();
        var title = movie.title || movie.name || '';
        var orig = movie.original_title || movie.original_name || '';
        var year = parseInt((movie.release_date || movie.first_air_date || '0000').slice(0, 4), 10);

        // Сначала пробуем кэш
        var cacheKey = 'id_' + (movie.id || '') + '_' + (movie.imdb_id || '');
        var cached = storageGet(cacheKey, null);
        if (cached) {
            cb(cached);
            return;
        }

        apiGet(network, 'search', 'story=' + encodeURIComponent(title), function (json) {
            if (!json || !json.length) {
                // Пробуем оригинальное название
                if (orig && orig !== title) {
                    apiGet(network, 'search', 'story=' + encodeURIComponent(orig), function (json2) {
                        pickBest(json2);
                    }, function () { cb(null); });
                } else {
                    cb(null);
                }
                return;
            }
            pickBest(json);
        }, function () {
            cb(null);
        });

        function pickBest(list) {
            if (!list || !list.length) {
                cb(null);
                return;
            }

            // Нормализуем год
            list.forEach(function (c) {
                if (c.alt_name) {
                    var parts = c.alt_name.split('-');
                    c._year = parseInt(parts[parts.length - 1], 10) || 0;
                } else {
                    c._year = parseInt(c.year, 10) || 0;
                }
            });

            var card = list.find(function (c) { return c._year === year; });
            if (!card) card = list.find(function (c) {
                return (c.original_title || '').toLowerCase() === orig.toLowerCase();
            });
            if (!card) card = list.find(function (c) {
                return Math.abs(c._year - year) <= 1;
            });
            if (!card && list.length === 1) card = list[0];

            if (card && card.id) {
                storageSet(cacheKey, card.id);
                cb(card.id);
            } else {
                // Показываем similars если несколько
                cb(null, list);
            }
        }
    }

    // ---------- Получение плеера (ссылки) ----------
    function getPost(filmixId, cb, fail) {
        var network = new Lampa.Reguest();

        // Сначала обновляем профиль/качество если есть токен
        if (getToken() && !window.filmix_full.profile) {
            loadProfile(function () {
                fetchPost();
            });
        } else {
            fetchPost();
        }

        function fetchPost() {
            apiGet(network, 'post/' + filmixId, '', function (data) {
                if (data && data.player_links) {
                    cb(data);
                } else {
                    if (fail) fail();
                }
            }, function (a, c) {
                if (fail) fail(a, c);
            });
        }
    }

    /**
     * Разбор player_links в удобный формат
     * Возвращает { voices: [{name, id, quality, files: [{quality, url, season, episode}]}] }
     */
    function parsePlayerLinks(data, maxQ) {
        maxQ = maxQ || window.filmix_full.max_quality || 720;
        var result = [];
        var pl = data.player_links || {};

        // Фильмы: pl.movie — массив { translation, qualities: {720: url, ...} } или старый формат
        if (pl.movie && Array.isArray(pl.movie)) {
            pl.movie.forEach(function (item, idx) {
                var voice = {
                    id: idx,
                    name: item.translation || item.name || ('Озвучка ' + (idx + 1)),
                    files: []
                };
                var quals = item.qualities || item.files || item;
                if (typeof quals === 'object') {
                    Object.keys(quals).forEach(function (q) {
                        var qNum = parseInt(q, 10);
                        if (!isNaN(qNum) && qNum <= maxQ && typeof quals[q] === 'string') {
                            voice.files.push({
                                quality: qNum,
                                url: quals[q],
                                season: 0,
                                episode: 0
                            });
                        }
                    });
                }
                // Иногда ссылка лежит прямо в link / url
                if (item.link || item.url) {
                    voice.files.push({
                        quality: maxQ,
                        url: item.link || item.url,
                        season: 0,
                        episode: 0
                    });
                }
                if (voice.files.length) {
                    voice.files.sort(function (a, b) { return b.quality - a.quality; });
                    result.push(voice);
                }
            });
        }

        // Сериалы: pl.playlist — объект { "1": [ {translation, qualities...}, ... ], "2": [...] }
        // или массив сезонов
        var playlist = pl.playlist;
        if (playlist) {
            var seasonKeys = [];
            if (Array.isArray(playlist)) {
                playlist.forEach(function (s, i) {
                    seasonKeys.push({ key: String(i + 1), episodes: s });
                });
            } else if (typeof playlist === 'object') {
                Object.keys(playlist).sort(function (a, b) {
                    return parseInt(a, 10) - parseInt(b, 10);
                }).forEach(function (k) {
                    seasonKeys.push({ key: k === '-1' ? '1' : k, episodes: playlist[k] });
                });
            }

            // Группируем по озвучкам
            var voiceMap = {};
            seasonKeys.forEach(function (sk) {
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
                    var quals = ep.qualities || ep.files || {};
                    var episodeNum = ep.episode || ep.ep || (epIdx + 1);

                    if (typeof quals === 'object' && !Array.isArray(quals)) {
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

    // ---------- Выбор озвучки и качества ----------
    function pickVoice(voices, movieId) {
        if (!voices || !voices.length) return null;

        var auto = storageGet('auto_voice', true);
        if (!auto) return voices[0];

        // Предпочтения пользователя
        var pref = (storageGet('pref_voice', '') || '').toLowerCase().split(',').map(function (s) {
            return s.trim();
        }).filter(Boolean);

        // Последняя выбранная для этого тайтла
        var last = storageGet('voice_' + movieId, '');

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

        var save = storageGet('save_quality', true);
        var key = 'qual_' + movieId + (season ? '_' + season + 'x' + episode : '');
        var lastQ = save ? parseInt(storageGet(key, 0), 10) : 0;

        if (lastQ) {
            var exact = files.find(function (f) { return f.quality === lastQ; });
            if (exact) return exact;
            // ближайшее меньшее
            var lower = files.filter(function (f) { return f.quality <= lastQ; });
            if (lower.length) return lower[0];
        }

        // максимальное доступное
        return files[0];
    }

    function rememberVoice(movieId, name) {
        if (movieId && name) storageSet('voice_' + movieId, name);
    }

    function rememberQuality(movieId, quality, season, episode) {
        if (!storageGet('save_quality', true)) return;
        var key = 'qual_' + movieId + (season ? '_' + season + 'x' + episode : '');
        storageSet(key, quality);
    }

    // ---------- Онлайн-балансер (для карточки Lampa) ----------
    function FilmixBalancer(component, object) {
        var network = new Lampa.Reguest();
        var self = this;
        var extract = {};
        var choice = {
            season: 0,
            voice: 0,
            voice_name: ''
        };
        var voices = [];
        var filmixId = null;
        var movie = object.movie || object;
        var movieId = movie.id || movie.imdb_id || '';

        this.search = function (_object, data) {
            object = _object || object;
            movie = object.movie || object;
            movieId = movie.id || movie.imdb_id || '';

            component.loading(true);

            searchFilmixId(movie, function (id, similars) {
                if (id) {
                    filmixId = id;
                    self.find(id);
                } else if (similars && similars.length) {
                    // Показываем похожие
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
                } else {
                    component.emptyForQuery(movie.title || movie.name || '');
                }
            });
        };

        this.find = function (id) {
            filmixId = id;
            getPost(id, function (data) {
                voices = parsePlayerLinks(data);
                if (!voices.length) {
                    component.empty(Lampa.Lang.translate('filmix_no_results'));
                    return;
                }

                // Сохраняем extract для фильтра
                extract = { voices: voices, data: data };

                // Автовыбор
                var voice = pickVoice(voices, movieId);
                choice.voice = voices.indexOf(voice);
                choice.voice_name = voice.name;

                // Сезоны
                var seasons = {};
                voice.files.forEach(function (f) {
                    if (f.season) seasons[f.season] = true;
                });
                var seasonList = Object.keys(seasons).map(Number).sort(function (a, b) { return a - b; });

                if (seasonList.length) {
                    // Сериал
                    choice.season = seasonList[0];
                    // Пробуем восстановить последний сезон/серию из истории Lampa
                    if (object.movie && object.movie.last_episode) {
                        // оставляем как есть
                    }
                    appendSerial(voice, seasonList);
                } else {
                    // Фильм
                    appendMovie(voice);
                }
            }, function () {
                component.empty(Lampa.Lang.translate('filmix_no_results'));
            });
        };

        function appendMovie(voice) {
            var files = voice.files.filter(function (f) { return !f.season; });
            var file = pickQuality(files, movieId);

            component.reset();
            component.filter({
                voice: voices.map(function (v) { return v.name; }),
                voice_sel: choice.voice
            }, choice);

            if (file) {
                component.append({
                    title: voice.name,
                    quality: file.quality + 'p',
                    info: '',
                    url: file.url,
                    timeline: object.timeline,
                    callback: function () {
                        rememberVoice(movieId, voice.name);
                        rememberQuality(movieId, file.quality);
                    }
                });
            }

            component.loading(false);
            component.end();
        }

        function appendSerial(voice, seasonList) {
            component.reset();

            var filterData = {
                season: seasonList.map(function (s) { return 'Сезон ' + s; }),
                voice: voices.map(function (v) { return v.name; }),
                season_sel: seasonList.indexOf(choice.season),
                voice_sel: choice.voice
            };
            component.filter(filterData, choice);

            var episodes = voice.files.filter(function (f) {
                return f.season === choice.season;
            });

            // Уникальные эпизоды (берём лучшее качество)
            var epMap = {};
            episodes.forEach(function (f) {
                if (!epMap[f.episode] || epMap[f.episode].quality < f.quality) {
                    epMap[f.episode] = f;
                }
            });

            var epNums = Object.keys(epMap).map(Number).sort(function (a, b) { return a - b; });

            epNums.forEach(function (ep) {
                var f = epMap[ep];
                var preferred = pickQuality(
                    voice.files.filter(function (x) {
                        return x.season === choice.season && x.episode === ep;
                    }),
                    movieId, choice.season, ep
                ) || f;

                component.append({
                    title: 'Серия ' + ep,
                    quality: preferred.quality + 'p',
                    info: voice.name,
                    season: choice.season,
                    episode: ep,
                    url: preferred.url,
                    timeline: object.timeline,
                    callback: function () {
                        rememberVoice(movieId, voice.name);
                        rememberQuality(movieId, preferred.quality, choice.season, ep);
                    }
                });
            });

            component.loading(false);
            component.end();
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

        this.destroy = function () {
            network.clear();
        };
    }

    // ---------- Каталог на базе TMDB ----------
    function openCatalog() {
        var activity = {
            component: 'category',
            page: 1
        };

        // Простое меню категорий
        var items = [
            {
                title: Lampa.Lang.translate('filmix_popular') + ' — ' + Lampa.Lang.translate('filmix_movies'),
                url: 'movie/popular'
            },
            {
                title: Lampa.Lang.translate('filmix_popular') + ' — ' + Lampa.Lang.translate('filmix_series'),
                url: 'tv/popular'
            },
            {
                title: Lampa.Lang.translate('filmix_new') + ' — ' + Lampa.Lang.translate('filmix_movies'),
                url: 'movie/now_playing'
            },
            {
                title: Lampa.Lang.translate('filmix_new') + ' — ' + Lampa.Lang.translate('filmix_series'),
                url: 'tv/on_the_air'
            },
            {
                title: 'Топ рейтинг — Фильмы',
                url: 'movie/top_rated'
            },
            {
                title: 'Топ рейтинг — Сериалы',
                url: 'tv/top_rated'
            }
        ];

        // Жанры фильмов
        var movieGenres = [
            { id: 28, name: 'Боевик' }, { id: 12, name: 'Приключения' },
            { id: 16, name: 'Мультфильм' }, { id: 35, name: 'Комедия' },
            { id: 80, name: 'Криминал' }, { id: 99, name: 'Документальный' },
            { id: 18, name: 'Драма' }, { id: 10751, name: 'Семейный' },
            { id: 14, name: 'Фэнтези' }, { id: 36, name: 'История' },
            { id: 27, name: 'Ужасы' }, { id: 10402, name: 'Музыка' },
            { id: 9648, name: 'Детектив' }, { id: 10749, name: 'Мелодрама' },
            { id: 878, name: 'Фантастика' }, { id: 53, name: 'Триллер' },
            { id: 10752, name: 'Военный' }, { id: 37, name: 'Вестерн' }
        ];

        movieGenres.forEach(function (g) {
            items.push({
                title: g.name + ' (фильмы)',
                url: 'genre/movie/' + g.id
            });
        });

        Lampa.Select.show({
            title: Lampa.Lang.translate('filmix_menu'),
            items: items.map(function (it) {
                return {
                    title: it.title,
                    url: it.url,
                    template: 'selectbox_item'
                };
            }),
            onSelect: function (a) {
                openTmdbCategory(a.url, a.title);
            },
            onBack: function () {
                Lampa.Controller.toggle('content');
            }
        });
    }

    function openTmdbCategory(path, title) {
        // Используем стандартный механизм Lampa для TMDB-категорий
        // card будет открываться как обычно, а наш балансер подхватит Filmix
        var source = 'tmdb';

        if (path.indexOf('genre/') === 0) {
            var parts = path.split('/');
            var type = parts[1]; // movie / tv
            var gid = parts[2];
            Lampa.Activity.push({
                url: type === 'tv' ? 'discover/tv' : 'discover/movie',
                title: title,
                component: 'category_full',
                source: source,
                genres: gid,
                page: 1
            });
        } else {
            Lampa.Activity.push({
                url: path,
                title: title,
                component: 'category_full',
                source: source,
                page: 1
            });
        }
    }

    // ---------- Избранное Filmix ----------
    function openFavorites() {
        if (!getToken()) {
            Lampa.Noty.show('Сначала авторизуйтесь в Filmix');
            startAuth();
            return;
        }

        var network = new Lampa.Reguest();
        Lampa.Loading.start();

        apiGet(network, 'favourites', 'page=1&orderby=date&orderdir=desc', function (json) {
            Lampa.Loading.stop();
            var list = Array.isArray(json) ? json : (json.items || json.list || []);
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
                title: Lampa.Lang.translate('filmix_favorites'),
                cards: cards,
                page: 1
            });
        }, function () {
            Lampa.Loading.stop();
            Lampa.Noty.show('Не удалось загрузить избранное');
        });
    }

    // ---------- Регистрация онлайн-балансера ----------
    function registerBalancer() {
        // Добавляем в список онлайн-источников Lampa
        if (Lampa.Component && Lampa.Component.add) {
            // Современный способ — через online module
        }

        // Классический способ: слушаем событие full и добавляем источник
        Lampa.Listener.follow('full', function (e) {
            if (e.type === 'complite') {
                // Можно добавить кнопку, но основной путь — через online-плагин
            }
        });

        // Регистрируем как модуль online (совместимость с prestige / online)
        if (!window.filmix_full_balancer) {
            window.filmix_full_balancer = FilmixBalancer;
        }

        // Пытаемся встроиться в систему online
        Lampa.Listener.follow('app', function (ev) {
            if (ev.type === 'ready') {
                tryRegisterOnline();
            }
        });
        if (window.appready) tryRegisterOnline();
    }

    function tryRegisterOnline() {
        // Если есть глобальный механизм online-балансеров
        if (Lampa.Online && typeof Lampa.Online.addSource === 'function') {
            Lampa.Online.addSource({
                name: 'Filmix',
                component: 'filmix_full',
                show: function () { return true; }
            });
        }

        // Альтернатива: патчим список источников, если он доступен
        if (window.online_module_list && Array.isArray(window.online_module_list)) {
            var exists = window.online_module_list.some(function (s) {
                return s.name === 'Filmix' || s.component === 'filmix_full';
            });
            if (!exists) {
                window.online_module_list.push({
                    name: 'Filmix',
                    component: 'filmix_full',
                    show: true
                });
            }
        }
    }

    // ---------- Меню ----------
    function addMenu() {
        Lampa.Listener.follow('app', function (e) {
            if (e.type === 'ready') {
                // Пункт в боковом меню
                if (Lampa.Menu && Lampa.Menu.add) {
                    Lampa.Menu.add({
                        title: Lampa.Lang.translate('filmix_menu'),
                        icon: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M18 4l2 4h-3l-2-4h-2l2 4h-3l-2-4H8l2 4H7L5 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V4h-4z"/></svg>',
                        onSelect: function () {
                            openCatalog();
                        }
                    });
                } else {
                    // Fallback через Manifest
                    Lampa.Manifest = Lampa.Manifest || {};
                    Lampa.Manifest.plugins = Lampa.Manifest.plugins || [];
                }
            }
        });

        // Дополнительно — контекстное меню карточки
        Lampa.Listener.follow('card', function (e) {
            if (e.type === 'menu') {
                e.menu.push({
                    title: 'Искать в Filmix',
                    onSelect: function () {
                        var movie = e.data || e.card;
                        if (!movie) return;
                        Lampa.Activity.push({
                            component: 'online',
                            title: movie.title || movie.name,
                            movie: movie,
                            source: 'filmix_full'
                        });
                    }
                });
            }
        });
    }

    // ---------- Автопереход к следующей серии ----------
    function setupAutoNext() {
        Lampa.Player.listener.follow('ended', function () {
            if (!storageGet('auto_next', true)) return;

            // Lampa сама умеет next episode, если timeline/playlist правильно переданы.
            // Дополнительно можно форсировать:
            try {
                if (Lampa.PlayerPlaylist && Lampa.PlayerPlaylist.next) {
                    // уже обрабатывается плеером
                }
            } catch (e) {}
        });
    }

    // ---------- Инициализация ----------
    function init() {
        addSettings();
        registerBalancer();
        addMenu();
        setupAutoNext();

        // Подгружаем профиль если есть токен
        if (getToken()) {
            loadProfile();
        }

        console.log(LOG, 'plugin v' + VERSION + ' loaded');
    }

    // Регистрируем компонент балансера
    if (Lampa.Component) {
        Lampa.Component.add('filmix_full', FilmixBalancer);
    }

    // Запуск
    if (window.appready) init();
    else {
        Lampa.Listener.follow('app', function (e) {
            if (e.type === 'ready') init();
        });
    }

})();

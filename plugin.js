/* Lampa Filmix — development scaffold
 * Target: Lampa Android / Android TV
 * Compatibility: ES5 syntax
 *
 * IMPORTANT:
 * This is a bootstrap scaffold, not a working Filmix integration yet.
 * API host discovery, device-flow polling, catalogue schema and playback
 * payloads must be verified against the currently working Filmix API before
 * enabling network calls. No credentials are sent by this scaffold.
 */
(function (window) {
    'use strict';

    var PLUGIN_KEY = 'lampa_filmix_dev';
    var TOKEN_KEY = 'lampa_filmix_token';
    var DEVICE_ID_KEY = 'lampa_filmix_device_id';

    if (window[PLUGIN_KEY]) return;
    window[PLUGIN_KEY] = true;

    function log(message) {
        if (window.console && console.log) {
            console.log('[Lampa Filmix] ' + message);
        }
    }

    function notify(message) {
        if (window.Lampa && Lampa.Noty && Lampa.Noty.show) {
            Lampa.Noty.show(message);
        } else {
            log(message);
        }
    }

    function storageGet(key, fallback) {
        try {
            return Lampa.Storage.get(key, fallback);
        } catch (e) {
            return fallback;
        }
    }

    function storageSet(key, value) {
        try {
            Lampa.Storage.set(key, value);
            return true;
        } catch (e) {
            log('Storage unavailable');
            return false;
        }
    }

    function getToken() {
        return storageGet(TOKEN_KEY, '') || '';
    }

    function saveToken(token) {
        token = String(token || '').replace(/^\s+|\s+$/g, '');
        if (!token) {
            notify('Filmix: токен пустой');
            return false;
        }
        if (/[&\s]/.test(token)) {
            notify('Filmix: проверь формат токена');
            return false;
        }
        if (storageSet(TOKEN_KEY, token)) {
            notify('Filmix: токен сохранён локально');
            return true;
        }
        notify('Filmix: не удалось сохранить токен');
        return false;
    }

    function clearToken() {
        storageSet(TOKEN_KEY, '');
        notify('Filmix: токен удалён');
    }

    function makeDeviceId() {
        var id = storageGet(DEVICE_ID_KEY, '');
        if (!id) {
            id = 'lfx' + String(new Date().getTime()) +
                String(Math.floor(Math.random() * 1000000));
            storageSet(DEVICE_ID_KEY, id);
        }
        return id;
    }

    function status() {
        return {
            initialized: true,
            hasToken: !!getToken(),
            deviceId: makeDeviceId()
        };
    }

    function init() {
        if (!window.Lampa || !Lampa.Storage || !Lampa.Listener) {
            log('Waiting for Lampa API');
            return;
        }

        makeDeviceId();

        /* Temporary developer API for testing from the browser console.
         * Never prints or returns the token itself.
         */
        window.LampaFilmixDev = {
            status: status,
            saveToken: saveToken,
            clearToken: clearToken
        };

        log('Scaffold initialized; token present: ' + (!!getToken()));
        notify('Lampa Filmix: тестовая основа загружена');
    }

    if (window.appready) {
        init();
    } else if (window.Lampa && Lampa.Listener) {
        Lampa.Listener.follow('app', function (event) {
            if (event.type === 'ready') init();
        });
    } else {
        var attempts = 0;
        var wait = setInterval(function () {
            attempts++;
            if (window.Lampa && Lampa.Listener) {
                clearInterval(wait);
                if (window.appready) init();
                else Lampa.Listener.follow('app', function (event) {
                    if (event.type === 'ready') init();
                });
            }
            if (attempts > 40) clearInterval(wait);
        }, 250);
    }
})(window);

// ==UserScript==
// @name        Open Apple Music links in Music App
// @author      Matthew Daniel Murphy
// @description Clicking an Apple Music web link opens it in Muzak if that's installed (muzak://), otherwise in the Music app (music://). Cmd/Ctrl/Shift/Alt and middle clicks keep the normal browser behaviour.
// @version     2.0
// @match       *://*/*
// @grant       none
// ==/UserScript==

(() => {
    'use strict';

    const HOSTS = /^(geo\.)?music\.apple\.com$/i;
    // A web page can't ask what's installed. It opens muzak://, and if the page keeps focus and stays visible for
    // this long, nothing took the link, so it opens music:// (the Music app) instead.
    const WAIT_MS = 1000;
    let muzakMissing = false; // this page already saw muzak:// do nothing: go straight to music://

    const appleLink = (event) => {
        for (const node of event.composedPath()) {
            if (node instanceof HTMLAnchorElement && node.href) {
                try {
                    const u = new URL(node.href);
                    return u.protocol === 'https:' && HOSTS.test(u.hostname) ? u : null;
                } catch (e) { return null; }
            }
        }
        return null;
    };

    const launch = (url) => {
        // A hidden frame, so a scheme nothing handles never turns the page into an error.
        const frame = document.createElement('iframe');
        frame.style.display = 'none';
        frame.src = url;
        document.documentElement.appendChild(frame);
        setTimeout(() => frame.remove(), 3000);
    };

    const openInApp = (link) => {
        const music = link.href.replace(/^https:\/\//, 'music://');
        if (muzakMissing) { location.href = music; return; }
        let left = false;
        const gone = () => { left = true; };
        const hidden = () => { if (document.visibilityState === 'hidden') left = true; };
        window.addEventListener('blur', gone);
        window.addEventListener('pagehide', gone);
        document.addEventListener('visibilitychange', hidden);
        launch('muzak://open?url=' + encodeURIComponent(link.href));
        setTimeout(() => {
            window.removeEventListener('blur', gone);
            window.removeEventListener('pagehide', gone);
            document.removeEventListener('visibilitychange', hidden);
            if (left) return;
            muzakMissing = true;
            location.href = music;
        }, WAIT_MS);
    };

    document.addEventListener('click', (event) => {
        if (event.defaultPrevented || event.button !== 0) return;
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        const link = appleLink(event);
        if (!link) return;
        event.preventDefault();
        openInApp(link);
    }, true);
})();

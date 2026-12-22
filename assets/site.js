/* 네고치오 디 루소 — 상품·안내 문구 렌더러
   data/site-content.json 을 읽어 상품 카드와 상단 문구를 다시 그린다.
   불러오기에 실패하면 index.html 안의 정적 카드가 그대로 남는다. */
(function () {
    'use strict';

    var CONTENT_URL = 'data/site-content.json';
    var state = { data: null };
    var readyResolve;
    var ready = new Promise(function (resolve) { readyResolve = resolve; });

    function esc(value) {
        return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
        });
    }

    /* 가격 안내 문구만은 <s> 같은 간단한 서식만 허용한다 */
    function safeHtml(value) {
        if (!value) return '';
        return String(value)
            .replace(/<\s*(script|iframe|object|embed|style)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
            .replace(/ on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
            .replace(/javascript:/gi, '');
    }

    function priceText(value) {
        if (value === null || value === undefined || value === '') return '';
        var num = typeof value === 'number' ? value : Number(String(value).replace(/[^0-9.-]/g, ''));
        if (!isFinite(num) || num === 0) return '';
        return num.toLocaleString('ko-KR') + '원';
    }

    function badgeHtml(p) {
        return p.status === 'soldout'
            ? '<span class="soldout-badge"><strong>SOLD OUT</strong><em>품절</em></span>'
            : '';
    }

    function mediaHtml(p) {
        var images = (p.images || []).filter(function (im) { return im && im.src; });
        var video = p.video && p.video.src ? p.video : null;
        var poster = video ? (video.poster || '') : '';
        var name = p.name || '';
        var badge = badgeHtml(p);

        if (!video && images.length === 0) {
            return '<div class="product-img ngl-noimg"><span>사진 준비 중</span></div>';
        }

        /* 영상만 있는 상품은 갤러리 없이 영상 하나로 보여 준다 (품절 카드 원형과 동일) */
        if (video && images.length === 0) {
            return '<div class="product-img has-video">'
                + '<video class="product-video" loop muted playsinline webkit-playsinline preload="metadata"'
                + ' poster="' + esc(poster) + '" width="1400" height="602" disablepictureinpicture'
                + ' aria-label="' + esc(video.alt || name) + ' 쇼케이스 영상">'
                + '<source src="' + esc(video.src) + '" type="video/mp4">'
                + '<img src="' + esc(poster) + '" alt="' + esc(video.alt || name) + '">'
                + '</video>'
                + badge
                + '</div>';
        }

        /* 사진 한 장짜리 상품은 갤러리 없이 크게 보여 준다 */
        if (!video && images.length === 1) {
            return '<div class="product-img">'
                + '<img src="' + esc(images[0].src) + '" alt="' + esc(images[0].alt || name) + '" loading="lazy" decoding="async">'
                + badge
                + '</div>';
        }

        var slides = [];
        var thumbs = [];
        var total = 0;

        /* 영상은 기본으로 첫 슬라이드. 상품에 videoIndex(0부터)가 있으면 그 위치에 끼워 넣는다. */
        var videoPos = 0;
        if (video && typeof p.videoIndex === 'number' && isFinite(p.videoIndex)) {
            videoPos = Math.max(0, Math.min(images.length, Math.floor(p.videoIndex)));
        }
        var videoAdded = false;

        function pushVideo() {
            var vAlt = video.alt || name;
            slides.push(
                '<div class="gallery-slide' + (total === 0 ? ' is-active' : '') + '" data-kind="video" style="--bg:url(\'' + esc(poster) + '\')">'
                + '<video class="product-video" loop muted playsinline webkit-playsinline preload="metadata"'
                + ' poster="' + esc(poster) + '" width="1400" height="602" disablepictureinpicture'
                + ' aria-label="' + esc(vAlt) + ' 쇼케이스 영상">'
                + '<source src="' + esc(video.src) + '" type="video/mp4">'
                + '<img src="' + esc(poster) + '" alt="' + esc(vAlt) + '">'
                + '</video>'
                + '</div>'
            );
            thumbs.push(
                '<button type="button" class="gallery-thumb gallery-thumb-movie' + (total === 0 ? ' is-active' : '') + '" data-index="' + total + '" aria-label="쇼케이스 영상 보기">'
                + '<img src="' + esc(poster) + '" alt="" loading="lazy">'
                + '<span class="thumb-play">▶</span>'
                + '</button>'
            );
            total += 1;
            videoAdded = true;
        }

        images.forEach(function (im, idx) {
            if (video && !videoAdded && idx === videoPos) pushVideo();
            var alt = im.alt || name;
            slides.push(
                '<div class="gallery-slide' + (total === 0 ? ' is-active' : '') + '" data-kind="image" style="--bg:url(\'' + esc(im.src) + '\')">'
                + '<img src="' + esc(im.src) + '" alt="' + esc(alt) + '" loading="lazy" decoding="async">'
                + '</div>'
            );
            thumbs.push(
                '<button type="button" class="gallery-thumb' + (total === 0 ? ' is-active' : '') + '" data-index="' + total + '" aria-label="' + esc(alt) + ' 사진 보기">'
                + '<img src="' + esc(im.src) + '" alt="" loading="lazy">'
                + '</button>'
            );
            total += 1;
        });
        if (video && !videoAdded) pushVideo();

        return '<div class="product-img has-gallery">'
            + '<div class="gallery" data-gallery>'
            + '<div class="gallery-stage">'
            + slides.join('')
            + '<button type="button" class="gallery-nav gallery-prev" aria-label="이전 사진">‹</button>'
            + '<button type="button" class="gallery-nav gallery-next" aria-label="다음 사진">›</button>'
            + '<span class="gallery-count" aria-hidden="true"><b>1</b>/' + total + '</span>'
            + badge
            + '</div>'
            + '<div class="gallery-thumbs" role="group" aria-label="상품 미디어 선택">'
            + thumbs.join('')
            + '</div>'
            + '</div>'
            + '</div>';
    }

    function infoHtml(p) {
        var sold = p.status === 'soldout';
        var out = '<div class="product-info">';
        out += '<div class="product-brand">' + esc(p.brand || '') + '</div>';
        out += '<div class="product-name">' + esc(p.name || '')
            + (p.code ? '<span class="product-code">' + esc(p.code) + '</span>' : '')
            + '</div>';
        if (p.subEn) {
            out += '<p style="margin:0 0 5px;font-size:11px;line-height:1.4;color:#6e7d75;letter-spacing:0.4px;">'
                + esc(p.subEn) + '</p>';
        }
        if (p.spec) {
            out += '<p style="margin:2px 0 0;font-size:12px;line-height:1.55;color:#8fa196;letter-spacing:0.2px;">'
                + esc(p.spec) + '</p>';
        }
        if (p.size) {
            out += '<p style="margin:4px 0 0;font-size:12px;line-height:1.55;color:#7f9188;letter-spacing:0.2px;">'
                + esc(p.size) + '</p>';
        }
        var price = priceText(p.price);
        if (price) {
            out += '<div class="product-price-box">'
                + '<span class="price-label">' + esc(p.priceLabel || '판매가') + '</span>'
                + '<span class="price-val">' + price + '</span>'
                + '</div>';
        }
        if (p.priceNote) {
            out += '<p style="margin:6px 0 0;font-size:11px;line-height:1.5;color:#7f9188;letter-spacing:0.2px;">'
                + safeHtml(p.priceNote) + '</p>';
        }
        out += '<div class="product-actions">';
        if (sold) {
            out += '<span class="pa-btn pa-disabled">품절 · SOLD OUT</span>';
        } else {
            out += '<a class="pa-btn pa-kakao" href="https://open.kakao.com/o/sI350XWi" target="_blank">💬 1:1 문의하기</a>';
            out += '<a class="pa-btn pa-store" href="https://smartstore.naver.com/halinstore" target="_blank">🛍️ 구매하기</a>';
        }
        out += '</div>';
        if (sold) {
            out += '<p class="soldout-note">재입고 문의는 <a href="https://open.kakao.com/o/sI350XWi" target="_blank">카카오톡 1:1</a>로 받습니다.</p>';
        }
        out += '</div>';
        return out;
    }

    function productHtml(p) {
        var sold = p.status === 'soldout';
        return '<div class="product-card' + (sold ? ' sold-out' : '') + '" data-pid="' + esc(p.id || '') + '">'
            + mediaHtml(p)
            + infoHtml(p)
            + '</div>';
    }

    function productsHtml(products) {
        var on = products.filter(function (p) { return p.status !== 'soldout'; });
        var sold = products.filter(function (p) { return p.status === 'soldout'; });
        var html = on.map(productHtml).join('');
        if (sold.length) {
            html += '<div class="soldout-divider"><span>' + esc((state.data && state.data.settings && state.data.settings.soldoutDivider) || 'SOLD OUT · 품절') + '</span></div>';
            html += sold.map(productHtml).join('');
        }
        return html;
    }

    function applySettings(settings) {
        if (!settings) return;
        var map = {
            heroBadge: 'nglHeroBadge',
            heroTitle: 'nglHeroTitle',
            heroSub: 'nglHeroSub',
            collectionSub: 'nglCollectionSub',
            collectionTitle: 'nglCollectionTitle'
        };
        Object.keys(map).forEach(function (key) {
            var el = document.getElementById(map[key]);
            if (!el || settings[key] == null) return;
            el.innerHTML = safeHtml(settings[key]);
        });
        var notice = document.getElementById('nglNotice');
        if (notice) {
            if (settings.notice) {
                notice.innerHTML = safeHtml(settings.notice);
                notice.hidden = false;
            } else {
                notice.innerHTML = '';
                notice.hidden = true;
            }
        }
    }

    function render(data) {
        if (!data || !data.products) return false;
        state.data = data;
        var holder = document.getElementById('nglStaticProducts');
        if (!holder) {
            var section = document.getElementById('products');
            if (!section) return false;
            holder = document.createElement('div');
            holder.id = 'nglStaticProducts';
            section.appendChild(holder);
        }
        applySettings(data.settings);
        holder.innerHTML = productsHtml(data.products);
        if (window.NGL && window.NGL.initGalleries) {
            window.NGL.initGalleries(holder);
        }
        return true;
    }

    function load() {
        return fetch(CONTENT_URL + '?t=' + Date.now(), { cache: 'no-cache' })
            .then(function (res) {
                if (!res.ok) throw new Error('HTTP ' + res.status);
                return res.json();
            })
            .then(function (data) {
                render(data);
                readyResolve(data);
                return data;
            })
            .catch(function (err) {
                if (window.console) console.warn('[NGL] site-content.json 을 불러오지 못해 정적 카드를 그대로 표시합니다.', err);
                readyResolve(null);
                return null;
            });
    }

    window.NGL = window.NGL || {};
    window.NGL.contentUrl = CONTENT_URL;
    window.NGL.render = render;
    window.NGL.getData = function () { return state.data; };
    window.NGL.ready = ready;
    window.NGL.load = load;

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', load);
    } else {
        load();
    }
})();

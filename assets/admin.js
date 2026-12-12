/* 관리자 편집 패널 — 주소에 ?admin=1 이 붙었을 때만 열린다.
   · 사이트 데이터는 data/site-content.json 하나로 관리한다.
   · "저장하고 바로 반영" 은 브라우저에 저장해 둔 GitHub 토큰으로 그 파일을 커밋한다.
   · 토큰은 localStorage 에만 두고 코드에는 절대 넣지 않는다. */
(function () {
    'use strict';

    if (new URLSearchParams(location.search).get('admin') !== '1') return;

    var REPO = '21901150-gfc/negozio-di-lusso';
    var CONTENT_PATH = 'data/site-content.json';
    var TOKEN_KEY = 'ngl_gh_token';
    var TOKEN_HINT_KEY = 'ngl_gh_token_tail';
    var PAGE_URL = 'https://21901150-gfc.github.io/negozio-di-lusso/';

    var original = null;
    var draft = null;
    var tab = 'products';
    var openIds = {};
    var pendingUploadIdx = null;
    var busy = false;

    var root = null;
    var pane = null;
    var statusBox = null;
    var footSave = null;
    var fileInput = null;

    function $(sel, el) { return (el || document).querySelector(sel); }

    function deepClone(obj) { return obj ? JSON.parse(JSON.stringify(obj)) : obj; }

    function esc(value) {
        return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
        });
    }

    function won(value) {
        var n = Number(String(value == null ? '' : value).replace(/[^0-9.-]/g, ''));
        return isFinite(n) && n ? n.toLocaleString('ko-KR') + '원' : '';
    }

    function token() { return localStorage.getItem(TOKEN_KEY) || ''; }
    function tokenTail() { return localStorage.getItem(TOKEN_HINT_KEY) || ''; }

    /* ---------- 화면 뼈대 ---------- */
    function buildShell() {
        root = document.createElement('div');
        root.id = 'nglAdmin';
        root.innerHTML =
            '<div class="ngl-adm-head">'
            + '<h2>관리자 편집</h2>'
            + '<span id="nglAdmTokenState" style="font-size:12px;color:#9aa79d;"></span>'
            + '<div class="ngl-adm-spacer"></div>'
            + '<button type="button" class="ngl-btn ngl-ghost ngl-mini" data-act="close">닫기</button>'
            + '</div>'
            + '<div class="ngl-adm-body">'
            + '<div class="ngl-tabs">'
            + '<button type="button" class="ngl-tab" data-tab="products">상품</button>'
            + '<button type="button" class="ngl-tab" data-tab="text">안내 문구</button>'
            + '<button type="button" class="ngl-tab" data-tab="publish">저장·토큰</button>'
            + '</div>'
            + '<div id="nglAdmPane"></div>'
            + '</div>'
            + '<div class="ngl-adm-foot">'
            + '<button type="button" class="ngl-btn" data-act="preview">미리보기</button>'
            + '<button type="button" class="ngl-btn ngl-ghost" data-act="revert">되돌리기</button>'
            + '<div class="ngl-adm-spacer"></div>'
            + '<button type="button" class="ngl-btn ngl-primary" data-act="save">저장하고 바로 반영</button>'
            + '</div>'
            + '<input type="file" accept="image/*" id="nglAdmFile" style="display:none">';
        document.body.appendChild(root);
        document.body.style.overflow = 'hidden';

        pane = $('#nglAdmPane', root);
        fileInput = $('#nglAdmFile', root);
        footSave = $('[data-act="save"]', root);

        root.addEventListener('click', onClick);
        root.addEventListener('input', onInput);
        root.addEventListener('change', onChange);
        fileInput.addEventListener('change', onFilePicked);

        window.addEventListener('beforeunload', function (e) {
            if (!dirty()) return;
            e.preventDefault();
            e.returnValue = '';
        });

        updateTokenState();
    }

    function updateTokenState() {
        var el = $('#nglAdmTokenState');
        if (!el) return;
        if (token()) {
            el.innerHTML = '<span class="ngl-adm-dot on"></span>토큰 연결됨' + (tokenTail() ? ' (…' + esc(tokenTail()) + ')' : '');
            if (footSave) footSave.disabled = false;
        } else {
            el.innerHTML = '<span class="ngl-adm-dot"></span>토큰 없음 · 미리보기만 가능';
            if (footSave) footSave.disabled = false; /* 눌렀을 때 안내를 보여 준다 */
        }
    }

    function dirty() {
        if (!draft || !original) return false;
        return JSON.stringify(draft) !== JSON.stringify(original);
    }

    function setStatus(msg, kind) {
        if (!statusBox) return;
        statusBox.className = 'ngl-status' + (kind ? ' ' + kind : '');
        statusBox.innerHTML = msg;
        statusBox.hidden = false;
    }

    /* ---------- 본문 그리기 ---------- */
    function renderAll() {
        if (!draft) {
            pane.innerHTML = '<div class="ngl-box"><h3>데이터를 불러오지 못했습니다</h3>'
                + '<p class="ngl-hint">data/site-content.json 을 읽지 못해 편집을 시작할 수 없습니다. 새로고침한 뒤 다시 시도해 주세요.</p>'
                + '<button type="button" class="ngl-btn" data-act="reload" style="margin-top:10px;">새로고침</button></div>';
            return;
        }
        Array.prototype.forEach.call(root.querySelectorAll('.ngl-tab'), function (b) {
            b.classList.toggle('is-active', b.getAttribute('data-tab') === tab);
        });
        statusBox = null;
        if (tab === 'products') renderProducts();
        else if (tab === 'text') renderText();
        else renderPublish();
        updateTokenState();
    }

    function renderProducts() {
        var list = draft.products || [];
        var onCount = list.filter(function (p) { return p.status !== 'soldout'; }).length;
        var html = '<div class="ngl-box">'
            + '<h3>상품 (' + list.length + '개 · 판매중 ' + onCount + ')</h3>'
            + '<p class="ngl-hint">카드를 눌러 값을 고치고, <b>저장하고 바로 반영</b>을 누르면 홈페이지에 바로 적용됩니다. '
            + '판매중 상품이 위에, 품절 상품이 아래에 순서대로 나옵니다.</p>'
            + '<button type="button" class="ngl-btn" data-act="add-product" style="margin-top:10px;">+ 새 상품 추가</button>'
            + '</div>';

        html += list.map(function (p, i) { return productEditor(p, i); }).join('');
        pane.innerHTML = html;
        statusBox = ensureStatus();
    }

    function productEditor(p, i) {
        var open = openIds[p.id] || openIds['idx' + i];
        var sold = p.status === 'soldout';
        var imgs = (p.images || []).map(function (im, j) {
            return '<div class="ngl-img-row">'
                + '<img src="' + esc(im.src || '') + '" alt="">'
                + '<div class="ngl-img-fields">'
                + '<input type="text" data-i="' + i + '" data-j="' + j + '" data-k="src" value="' + esc(im.src || '') + '" placeholder="images/사진.jpg">'
                + '<input type="text" data-i="' + i + '" data-j="' + j + '" data-k="alt" value="' + esc(im.alt || '') + '" placeholder="사진 설명" style="width:100%;margin:4px 0 0;">'
                + '</div>'
                + '<button type="button" class="ngl-btn ngl-danger ngl-mini" data-act="del-image" data-i="' + i + '" data-j="' + j + '">삭제</button>'
                + '</div>';
        }).join('');

        return '<details class="ngl-prod" data-idx="' + i + '"' + (open ? ' open' : '') + '>'
            + '<summary data-act="toggle" data-i="' + i + '">'
            + '<span class="ngl-sum-txt">' + esc(p.brand || '') + ' · ' + esc(p.name || '(이름 없음)')
            + (won(p.price) ? ' · ' + won(p.price) : '') + '</span>'
            + '<span class="ngl-tag' + (sold ? ' sold' : '') + '">' + (sold ? '품절' : '판매중') + '</span>'
            + '</summary>'
            + '<div class="ngl-prod-body">'
            + '<div class="ngl-row2">'
            + field('상태', '<select data-i="' + i + '" data-k="status">'
                + '<option value="on"' + (sold ? '' : ' selected') + '>판매중</option>'
                + '<option value="soldout"' + (sold ? ' selected' : '') + '>품절(SOLD OUT)</option>'
                + '</select>')
            + field('판매가(원)', '<input type="number" inputmode="numeric" data-i="' + i + '" data-k="price" value="' + esc(p.price == null ? '' : p.price) + '" placeholder="예: 350000">')
            + '</div>'
            + field('브랜드', '<input type="text" data-i="' + i + '" data-k="brand" value="' + esc(p.brand || '') + '" placeholder="예: POLO RALPH LAUREN">')
            + field('상품명', '<input type="text" data-i="' + i + '" data-k="name" value="' + esc(p.name || '') + '">')
            + '<div class="ngl-row2">'
            + field('상품코드', '<input type="text" data-i="' + i + '" data-k="code" value="' + esc(p.code || '') + '">')
            + field('가격 라벨', '<input type="text" data-i="' + i + '" data-k="priceLabel" value="' + esc(p.priceLabel || '판매가') + '">')
            + '</div>'
            + field('설명 (소재·색상 등)', '<textarea data-i="' + i + '" data-k="spec">' + esc(p.spec || '') + '</textarea>')
            + field('사이즈·옵션·발송 문구', '<input type="text" data-i="' + i + '" data-k="size" value="' + esc(p.size || '') + '" placeholder="예: 사이즈 M / L · 남성 · 국내 보유 · 무료배송">')
            + field('가격 안내 문구', '<input type="text" data-i="' + i + '" data-k="priceNote" value="' + esc(p.priceNote || '') + '" placeholder="예: 부티크 직수입 정품 · 무료배송">')
            + '<p class="ngl-hint" style="margin:-6px 0 10px;">가격 안내 문구에는 <b>&lt;s&gt;</b> 취소선만 쓸 수 있습니다. 매입 원가·구매 시점 할인가는 넣지 마세요.</p>'
            + '<h4 style="margin:14px 0 6px;font-size:12px;color:#d9c49b;">사진 ' + (p.images || []).length + '장</h4>'
            + '<div class="ngl-imgs">' + (imgs || '<p class="ngl-hint">사진이 없습니다.</p>') + '</div>'
            + '<div style="display:flex;gap:8px;flex-wrap:wrap;">'
            + '<button type="button" class="ngl-btn ngl-mini" data-act="upload-image" data-i="' + i + '">📷 사진 올리기</button>'
            + '<button type="button" class="ngl-btn ngl-mini" data-act="add-image" data-i="' + i + '">+ 경로로 추가</button>'
            + '</div>'
            + '<p class="ngl-hint">사진을 올리면 images/ 폴더에 저장되고 이 상품 갤러리에 자동으로 들어갑니다. 첫 사진이 대표 사진입니다.</p>'
            + '<details style="margin-top:12px;">'
            + '<summary style="cursor:pointer;font-size:12px;color:#a9b6ac;">쇼케이스 영상 (선택)</summary>'
            + field('영상 경로', '<input type="text" data-i="' + i + '" data-k="video.src" value="' + esc((p.video && p.video.src) || '') + '" placeholder="videos/파일.mp4">', true)
            + field('영상 포스터', '<input type="text" data-i="' + i + '" data-k="video.poster" value="' + esc((p.video && p.video.poster) || '') + '" placeholder="videos/포스터.jpg">', true)
            + '</details>'
            + '<div style="display:flex;gap:8px;margin-top:14px;flex-wrap:wrap;">'
            + '<button type="button" class="ngl-btn ngl-mini" data-act="up" data-i="' + i + '">↑ 위로</button>'
            + '<button type="button" class="ngl-btn ngl-mini" data-act="down" data-i="' + i + '">↓ 아래로</button>'
            + '<div class="ngl-adm-spacer" style="flex:1;"></div>'
            + '<button type="button" class="ngl-btn ngl-danger ngl-mini" data-act="del-product" data-i="' + i + '">상품 삭제</button>'
            + '</div>'
            + '</div>'
            + '</details>';
    }

    function field(label, input, plain) {
        return '<label class="ngl-field"' + (plain ? ' style="margin-top:8px;"' : '') + '><span>' + label + '</span>' + input + '</label>';
    }

    function renderText() {
        var s = draft.settings || {};
        pane.innerHTML = '<div class="ngl-box">'
            + '<h3>상단 공지</h3>'
            + field('공지 내용 (비우면 표시되지 않습니다)', '<textarea data-s="notice" placeholder="예: 12/20까지 주문 시 연휴 전 발송됩니다.">' + esc(s.notice || '') + '</textarea>')
            + '</div>'
            + '<div class="ngl-box">'
            + '<h3>첫 화면 문구</h3>'
            + field('상단 배지', '<input type="text" data-s="heroBadge" value="' + esc(s.heroBadge || '') + '">')
            + field('큰 제목', '<textarea data-s="heroTitle">' + esc(s.heroTitle || '') + '</textarea>')
            + field('소개 문단', '<textarea data-s="heroSub">' + esc(s.heroSub || '') + '</textarea>')
            + '<p class="ngl-hint">줄바꿈은 &lt;br&gt;, 강조는 &lt;span&gt;…&lt;/span&gt; 으로 표시합니다.</p>'
            + '</div>'
            + '<div class="ngl-box">'
            + '<h3>상품 묶음 제목</h3>'
            + field('영문 소제목', '<input type="text" data-s="collectionSub" value="' + esc(s.collectionSub || '') + '">')
            + field('제목', '<input type="text" data-s="collectionTitle" value="' + esc(s.collectionTitle || '') + '">')
            + field('품절 구분선 문구', '<input type="text" data-s="soldoutDivider" value="' + esc(s.soldoutDivider || '') + '">')
            + '</div>';
        statusBox = ensureStatus();
    }

    function renderPublish() {
        var hasToken = !!token();
        pane.innerHTML = '<div class="ngl-box">'
            + '<h3>GitHub 토큰</h3>'
            + '<p class="ngl-hint">한 번만 넣어 두면 이 브라우저에만 저장되고, 이후에는 <b>저장하고 바로 반영</b> 버튼으로 홈페이지 내용을 직접 고칠 수 있습니다. '
            + '토큰은 코드나 홈페이지에 올라가지 않습니다.</p>'
            + '<p class="ngl-hint" style="margin-top:8px;">발급: <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">github.com/settings/personal-access-tokens/new</a><br>'
            + '· Repository access → Only select repositories → <b>21901150-gfc/negozio-di-lusso</b><br>'
            + '· Permissions → Repository permissions → <b>Contents: Read and write</b><br>'
            + '· 만료일은 원하는 기간(예: 90일)으로 정하고, 만료되면 새 토큰을 넣으면 됩니다.</p>'
            + (hasToken
                ? '<div class="ngl-status ok">토큰이 저장되어 있습니다' + (tokenTail() ? ' (끝자리 ' + esc(tokenTail()) + ')' : '') + '</div>'
                    + '<button type="button" class="ngl-btn ngl-danger ngl-mini" data-act="clear-token" style="margin-top:10px;">토큰 삭제</button>'
                : '<label class="ngl-field" style="margin-top:10px;"><span>토큰 붙여넣기 (github_pat_…)</span>'
                    + '<input type="password" id="nglAdmTokenInput" autocomplete="off" spellcheck="false" placeholder="github_pat_..."></label>'
                    + '<button type="button" class="ngl-btn" data-act="save-token">토큰 저장</button>')
            + '</div>'
            + '<div class="ngl-box">'
            + '<h3>지금 바로 반영</h3>'
            + '<p class="ngl-hint">저장하면 GitHub에 커밋되고 홈페이지에 1~2분 안에 반영됩니다. 저장 전에 <b>미리보기</b>로 화면을 확인할 수 있습니다.</p>'
            + '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;">'
            + '<button type="button" class="ngl-btn" data-act="preview">미리보기</button>'
            + '<button type="button" class="ngl-btn ngl-primary" data-act="save">저장하고 바로 반영</button>'
            + '</div>'
            + '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;">'
            + '<button type="button" class="ngl-btn ngl-ghost ngl-mini" data-act="download">JSON 내려받기</button>'
            + '<button type="button" class="ngl-btn ngl-ghost ngl-mini" data-act="copy">JSON 복사</button>'
            + '</div>'
            + '<p class="ngl-hint">토큰 없이도 미리보기·JSON 내려받기·복사는 됩니다. JSON을 직접 GitHub에서 붙여넣어도 같은 결과가 됩니다.</p>'
            + '</div>';
        statusBox = ensureStatus();
    }

    function ensureStatus() {
        var box = document.createElement('div');
        box.className = 'ngl-status';
        box.hidden = true;
        pane.appendChild(box);
        return box;
    }

    /* ---------- 입력 반영 ---------- */
    function onInput(e) {
        var el = e.target;
        if (!el || !el.getAttribute) return;
        var i = el.getAttribute('data-i');
        var j = el.getAttribute('data-j');
        var k = el.getAttribute('data-k');
        var sk = el.getAttribute('data-s');

        if (sk) {
            draft.settings = draft.settings || {};
            draft.settings[sk] = el.value;
            return;
        }
        if (i == null || !k) return;
        var p = draft.products[Number(i)];
        if (!p) return;
        if (j != null) {
            p.images = p.images || [];
            var im = p.images[Number(j)];
            if (!im) return;
            im[k] = el.value;
            return;
        }
        if (k.indexOf('video.') === 0) {
            p.video = p.video || {};
            p.video[k.slice(6)] = el.value;
            if (!p.video.src && !p.video.poster) p.video = null;
            return;
        }
        if (k === 'price') {
            var digits = String(el.value).replace(/[^0-9]/g, '');
            p.price = digits ? Number(digits) : null;
            refreshSummary(el, p);
            return;
        }
        p[k] = el.value;
        if (k === 'brand' || k === 'name') refreshSummary(el, p);
    }

    /* 접힌 카드의 요약 줄도 입력하는 즉시 맞춰 준다 */
    function refreshSummary(el, p) {
        var det = el.closest ? el.closest('details') : null;
        if (!det) return;
        var sum = det.querySelector('.ngl-sum-txt');
        if (!sum) return;
        sum.textContent = (p.brand || '') + ' · ' + (p.name || '(이름 없음)') + (won(p.price) ? ' · ' + won(p.price) : '');
    }

    function onChange(e) {
        var el = e.target;
        if (!el || !el.getAttribute) return;
        if (el.getAttribute('data-k') === 'status') {
            var p = draft.products[Number(el.getAttribute('data-i'))];
            if (p) p.status = el.value;
            var scroll = root.querySelector('.ngl-adm-body').scrollTop;
            renderProducts();
            root.querySelector('.ngl-adm-body').scrollTop = scroll;
        }
    }

    /* ---------- 동작 ---------- */
    function onClick(e) {
        /* 탭 전환 */
        var tabBtn = e.target.closest('[data-tab]');
        if (tabBtn) {
            tab = tabBtn.getAttribute('data-tab');
            renderAll();
            return;
        }
        var btn = e.target.closest('[data-act]');
        if (!btn) return;
        var act = btn.getAttribute('data-act');

        if (act === 'toggle') {
            /* details 는 브라우저가 직접 열고 닫는다. 열린 상태만 기억해 둔다. */
            var sum = btn.closest('details');
            var idx = btn.getAttribute('data-i');
            setTimeout(function () { openIds['idx' + idx] = sum.open; }, 0);
            return;
        }
        if (act === 'close') {
            if (dirty() && !confirm('저장하지 않은 수정이 있습니다. 편집을 닫을까요?')) return;
            location.href = PAGE_URL;
            return;
        }
        if (act === 'reload') { location.reload(); return; }

        e.preventDefault();

        var i = btn.getAttribute('data-i') != null ? Number(btn.getAttribute('data-i')) : null;
        var j = btn.getAttribute('data-j') != null ? Number(btn.getAttribute('data-j')) : null;

        if (act === 'add-product') {
            var n = (draft.products || []).length + 1;
            var id = 'new-' + Date.now().toString(36);
            draft.products.unshift({
                id: id, status: 'on', brand: '', name: '', code: '', subEn: '', spec: '', size: '',
                price: null, priceLabel: '판매가', priceNote: '부티크 직수입 정품 · 무료배송',
                video: null, images: []
            });
            openIds[id] = true;
            renderProducts();
            var body = root.querySelector('.ngl-adm-body');
            body.scrollTop = 0;
            return;
        }
        if (act === 'del-product') {
            var pd = draft.products[i];
            if (!pd) return;
            if (!confirm('"' + (pd.name || '이 상품') + '" 카드를 홈페이지에서 없앨까요?')) return;
            draft.products.splice(i, 1);
            renderProducts();
            return;
        }
        if (act === 'up' || act === 'down') {
            var to = act === 'up' ? i - 1 : i + 1;
            if (to < 0 || to >= draft.products.length) return;
            var moved = draft.products.splice(i, 1)[0];
            draft.products.splice(to, 0, moved);
            openIds[moved.id] = true;
            renderProducts();
            return;
        }
        if (act === 'add-image') {
            var pr = draft.products[i];
            pr.images = pr.images || [];
            pr.images.push({ src: '', alt: (pr.name || '') + ' 사진' });
            openIds[pr.id] = true;
            renderProducts();
            return;
        }
        if (act === 'del-image') {
            draft.products[i].images.splice(j, 1);
            openIds[draft.products[i].id] = true;
            renderProducts();
            return;
        }
        if (act === 'upload-image') {
            pendingUploadIdx = i;
            fileInput.value = '';
            fileInput.click();
            return;
        }
        if (act === 'preview') { doPreview(); return; }
        if (act === 'revert') { doRevert(); return; }
        if (act === 'save') { doSave(); return; }
        if (act === 'save-token') {
            var input = $('#nglAdmTokenInput');
            var v = input ? input.value.trim() : '';
            if (!v || v.length < 20) { alert('토큰을 정확히 붙여넣어 주세요.'); return; }
            localStorage.setItem(TOKEN_KEY, v);
            localStorage.setItem(TOKEN_HINT_KEY, v.slice(-4));
            renderPublish();
            updateTokenState();
            setStatus('토큰을 이 브라우저에 저장했습니다.', 'ok');
            return;
        }
        if (act === 'clear-token') {
            localStorage.removeItem(TOKEN_KEY);
            localStorage.removeItem(TOKEN_HINT_KEY);
            renderPublish();
            updateTokenState();
            setStatus('토큰을 삭제했습니다.', 'ok');
            return;
        }
        if (act === 'download') { downloadJson(); return; }
        if (act === 'copy') { copyJson(); return; }
    }

    function doPreview() {
        if (!window.NGL || !window.NGL.render) return;
        window.NGL.render(deepClone(draft));
        hidePanelForPreview();
    }

    var keepBtn = null;

    function hidePanelForPreview() {
        root.style.display = 'none';
        document.body.style.overflow = '';
        if (!keepBtn) {
            keepBtn = document.createElement('button');
            keepBtn.type = 'button';
            keepBtn.textContent = '✎ 편집 계속';
            keepBtn.style.cssText = 'position:fixed;right:14px;bottom:18px;z-index:99999;padding:12px 16px;border-radius:24px;border:1px solid #d8c199;background:linear-gradient(135deg,#c5a880,#9d8154);color:#10100c;font-weight:700;font-size:13px;box-shadow:0 6px 20px rgba(0,0,0,0.4);';
            keepBtn.addEventListener('click', function () {
                root.style.display = '';
                document.body.style.overflow = 'hidden';
                keepBtn.style.display = 'none';
            });
            document.body.appendChild(keepBtn);
        }
        keepBtn.style.display = '';
        window.scrollTo(0, 0);
    }

    function doRevert() {
        if (!confirm('저장하지 않은 수정을 모두 되돌릴까요?')) return;
        draft = deepClone(original);
        openIds = {};
        if (window.NGL && window.NGL.render) window.NGL.render(deepClone(original));
        renderAll();
        setStatus('마지막으로 저장된 내용으로 되돌렸습니다.', 'ok');
    }

    function downloadJson() {
        var blob = new Blob([JSON.stringify(payload(), null, 2) + '\n'], { type: 'application/json' });
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'site-content.json';
        document.body.appendChild(a);
        a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    }

    function copyJson() {
        var text = JSON.stringify(payload(), null, 2);
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(function () {
                setStatus('JSON을 클립보드에 복사했습니다.', 'ok');
            }, function () {
                setStatus('복사에 실패했습니다. JSON 내려받기를 이용해 주세요.', 'err');
            });
        } else {
            setStatus('이 브라우저에서는 복사가 지원되지 않습니다. JSON 내려받기를 이용해 주세요.', 'err');
        }
    }

    function payload() {
        var out = deepClone(draft);
        out.updatedAt = new Date().toISOString();
        return out;
    }

    /* ---------- 사진 올리기 ---------- */
    function onFilePicked() {
        var file = fileInput.files && fileInput.files[0];
        var idx = pendingUploadIdx;
        pendingUploadIdx = null;
        if (!file || idx == null) return;
        if (!token()) {
            alert('사진을 올리려면 먼저 저장·토큰 탭에서 GitHub 토큰을 넣어 주세요.');
            tab = 'publish';
            renderAll();
            return;
        }
        busy = true;
        setStatus('사진을 준비하는 중…');
        shrinkImage(file).then(function (blob) {
            return blobToBase64(blob).then(function (b64) {
                var name = 'images/admin-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6) + '.jpg';
                setStatus('사진을 올리는 중…');
                return putFile(name, b64, '상품 사진 추가 (관리자 편집)').then(function () {
                    var p = draft.products[idx];
                    p.images = p.images || [];
                    p.images.push({ src: name, alt: (p.name || '상품') + ' 사진' });
                    openIds[p.id] = true;
                    renderProducts();
                    setStatus('사진을 올렸습니다. 화면에서 확인한 뒤 저장해 주세요.', 'ok');
                });
            });
        }).catch(function (err) {
            setStatus('사진 올리기에 실패했습니다: ' + esc(err.message || err), 'err');
        }).then(function () { busy = false; });
    }

    function shrinkImage(file) {
        return new Promise(function (resolve, reject) {
            var url = URL.createObjectURL(file);
            var img = new Image();
            img.onload = function () {
                try {
                    var max = 1400;
                    var w = img.naturalWidth;
                    var h = img.naturalHeight;
                    if (Math.max(w, h) > max) {
                        var r = max / Math.max(w, h);
                        w = Math.round(w * r);
                        h = Math.round(h * r);
                    }
                    var c = document.createElement('canvas');
                    c.width = w; c.height = h;
                    var ctx = c.getContext('2d');
                    ctx.fillStyle = '#0a110d';
                    ctx.fillRect(0, 0, w, h);
                    ctx.drawImage(img, 0, 0, w, h);
                    URL.revokeObjectURL(url);
                    c.toBlob(function (blob) {
                        blob ? resolve(blob) : reject(new Error('사진 변환에 실패했습니다.'));
                    }, 'image/jpeg', 0.86);
                } catch (err) { reject(err); }
            };
            img.onerror = function () {
                URL.revokeObjectURL(url);
                reject(new Error('사진을 읽지 못했습니다.'));
            };
            img.src = url;
        });
    }

    function blobToBase64(blob) {
        return new Promise(function (resolve, reject) {
            var fr = new FileReader();
            fr.onload = function () { resolve(String(fr.result).split(',')[1]); };
            fr.onerror = function () { reject(new Error('사진을 읽지 못했습니다.')); };
            fr.readAsDataURL(blob);
        });
    }

    /* ---------- GitHub ---------- */
    function api(path, method, body) {
        var headers = {
            'Authorization': 'Bearer ' + token(),
            'Accept': 'application/vnd.github+json'
        };
        if (body) headers['Content-Type'] = 'application/json';
        return fetch('https://api.github.com/repos/' + REPO + '/contents/' + path, {
            method: method,
            headers: headers,
            body: body ? JSON.stringify(body) : undefined,
            cache: 'no-store'
        }).then(function (res) {
            return res.json().catch(function () { return null; }).then(function (data) {
                if (!res.ok) {
                    var msg = (data && data.message) || ('HTTP ' + res.status);
                    if (res.status === 401) msg = '토큰이 올바르지 않습니다. 토큰을 다시 넣어 주세요.';
                    if (res.status === 403) msg = '토큰 권한이 부족합니다(Contents: Read and write 필요).';
                    if (res.status === 404) msg = '저장소나 파일을 찾지 못했습니다. 토큰의 저장소 권한을 확인해 주세요.';
                    var err = new Error(msg);
                    err.status = res.status;
                    throw err;
                }
                return data;
            });
        });
    }

    function getSha(path) {
        return api(path, 'GET').then(function (d) { return d && d.sha; }).catch(function (err) {
            if (err.status === 404) return null;
            throw err;
        });
    }

    function putFile(path, base64, message, retried) {
        return getSha(path).then(function (sha) {
            var body = { message: message, content: base64, branch: 'main' };
            if (sha) body.sha = sha;
            return api(path, 'PUT', body);
        }).catch(function (err) {
            var m = String(err.message || '');
            if (!retried && (err.status === 409 || /does not match|conflict/i.test(m))) {
                return putFile(path, base64, message, true);
            }
            throw err;
        });
    }

    function bytesToBase64(bytes) {
        var bin = '';
        for (var i = 0; i < bytes.length; i += 0x8000) {
            bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
        }
        return btoa(bin);
    }

    function doSave() {
        if (busy) return;
        if (!token()) {
            tab = 'publish';
            renderAll();
            setStatus('저장하려면 먼저 GitHub 토큰을 넣어 주세요. (토큰 없이도 미리보기·JSON 내려받기는 됩니다)', 'err');
            return;
        }
        if (!confirm('지금 수정한 내용을 홈페이지에 바로 반영할까요?')) return;
        busy = true;
        var data = payload();
        var b64 = bytesToBase64(new TextEncoder().encode(JSON.stringify(data, null, 2) + '\n'));
        if (footSave) footSave.disabled = true;
        setStatus('저장하는 중…');
        putFile(CONTENT_PATH, b64, '홈페이지 내용 수정 (관리자 편집 ' + new Date().toLocaleString('ko-KR') + ')')
            .then(function (res) {
                original = deepClone(draft);
                var commit = res && res.commit ? res.commit.sha : '';
                var link = commit ? 'https://github.com/' + REPO + '/commit/' + commit : 'https://github.com/' + REPO + '/commits/main';
                setStatus('저장했습니다. 1~2분 안에 홈페이지에 반영됩니다.<br><a href="' + link + '" target="_blank" rel="noopener">커밋 보기</a> · '
                    + '<a href="' + PAGE_URL + '" target="_blank" rel="noopener">홈페이지 열기</a>'
                    + '<br><span style="font-size:11px;color:#9aa79d;">반영 확인: 홈페이지를 새로 열어 가격·사진이 바뀌었는지 봐 주세요. 안 바뀌면 1분 뒤 새로고침하면 됩니다.</span>', 'ok');
            })
            .catch(function (err) {
                setStatus('저장하지 못했습니다: ' + esc(err.message || err), 'err');
            })
            .then(function () {
                busy = false;
                if (footSave) footSave.disabled = false;
                updateTokenState();
            });
    }

    /* ---------- 시작 ---------- */
    function start() {
        var wait = (window.NGL && window.NGL.ready) ? window.NGL.ready : Promise.resolve(window.NGL && window.NGL.getData ? window.NGL.getData() : null);
        wait.then(function (data) {
            if (!data) {
                buildShell();
                draft = null;
                renderAll();
                return;
            }
            original = deepClone(data);
            draft = deepClone(data);
            buildShell();
            renderAll();
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', start);
    } else {
        start();
    }
})();

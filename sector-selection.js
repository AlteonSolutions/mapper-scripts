/* APPROVED */
(function() {
    'use strict';
    // Same scheme as mapper.js, and bumped with it. The two files are served and
    // cached separately, so the pair a visitor ends up with is not guaranteed to be
    // the pair that was deployed - see the check at the end of this file.
    var VERSION = '11.5.2026 STANDALONE s35';
    var BUILD   = '2026-11-05 18:21 UTC';
    window.SECTOR_SELECTION_VERSION = VERSION;

    // ── BRAND CONFIG ─────────────────────────────────────────────────────────
    var brands = {
        alford: {
            formId: '5GIq2FyRJrWJv32C9avI',
            icons: {
                arts_culture:       'https://storage.googleapis.com/msgsndr/CwIkkwa8MTjmkcKkZaGX/media/6978f3a89511711212fc4e39.svg',
                environmental:      'https://storage.googleapis.com/msgsndr/CwIkkwa8MTjmkcKkZaGX/media/6978f3a8480ea4de5ac8772a.svg',
                education:          'https://storage.googleapis.com/msgsndr/CwIkkwa8MTjmkcKkZaGX/media/6978f3a85e933b4a1f6909d9.svg',
                family_foundation:  'https://storage.googleapis.com/msgsndr/CwIkkwa8MTjmkcKkZaGX/media/69948e0fd614c9b315f2d7d1.svg',
                healthcare:         'https://storage.googleapis.com/msgsndr/CwIkkwa8MTjmkcKkZaGX/media/6978f3a8951171bc3cfc4e3a.svg',
                human_services:     'https://storage.googleapis.com/msgsndr/CwIkkwa8MTjmkcKkZaGX/media/6978f3a8d119a5a3fe4cc554.svg',
                religion:           'https://storage.googleapis.com/msgsndr/CwIkkwa8MTjmkcKkZaGX/media/6978f3a8fa89c784f91527c0.svg',
                associations:       'https://assets.cdn.filesafe.space/CwIkkwa8MTjmkcKkZaGX/media/6a83d551255b571c8eb1e3e0.svg'
            },
            headers: {
                arts_culture:       'https://storage.googleapis.com/msgsndr/CwIkkwa8MTjmkcKkZaGX/media/698f7cf114c429b831563a0b.svg',
                environmental:      'https://storage.googleapis.com/msgsndr/CwIkkwa8MTjmkcKkZaGX/media/698f7cf11afc8e28899f9864.svg',
                education:          'https://storage.googleapis.com/msgsndr/CwIkkwa8MTjmkcKkZaGX/media/698f7cf1c086659960b05414.svg',
                family_foundation:  'https://storage.googleapis.com/msgsndr/CwIkkwa8MTjmkcKkZaGX/media/698f7cf17d68773312cb2d98.svg',
                healthcare:         'https://storage.googleapis.com/msgsndr/CwIkkwa8MTjmkcKkZaGX/media/698f7cf1899b88812265c07d.svg',
                human_services:     'https://storage.googleapis.com/msgsndr/CwIkkwa8MTjmkcKkZaGX/media/698f7cf1c086655a26b05413.svg',
                religion:           'https://storage.googleapis.com/msgsndr/CwIkkwa8MTjmkcKkZaGX/media/698f7cf1899b881f8965c07c.svg',
                associations:       'https://assets.cdn.filesafe.space/CwIkkwa8MTjmkcKkZaGX/media/6a83d551255b571c8eb1e3e0.svg'
            }
        },
        sw: {
            formId: '5GIq2FyRJrWJv32C9avI',
            icons: {
                arts_culture:       'https://storage.googleapis.com/msgsndr/CwIkkwa8MTjmkcKkZaGX/media/69962931b3d5f8724c61fde2.svg',
                environmental:      'https://storage.googleapis.com/msgsndr/CwIkkwa8MTjmkcKkZaGX/media/69962932f02fa40f576301c2.svg',
                education:          'https://storage.googleapis.com/msgsndr/CwIkkwa8MTjmkcKkZaGX/media/69962931d614c91a00646632.svg',
                family_foundation:  'https://storage.googleapis.com/msgsndr/CwIkkwa8MTjmkcKkZaGX/media/69962931905d476dbdbf20b2.svg',
                healthcare:         'https://storage.googleapis.com/msgsndr/CwIkkwa8MTjmkcKkZaGX/media/699629313fd420c9de4da557.svg',
                human_services:     'https://storage.googleapis.com/msgsndr/CwIkkwa8MTjmkcKkZaGX/media/69962931f02fa478206301b5.svg',
                religion:           'https://storage.googleapis.com/msgsndr/CwIkkwa8MTjmkcKkZaGX/media/69962931419632499471805b.svg',
                associations:       'https://assets.cdn.filesafe.space/CwIkkwa8MTjmkcKkZaGX/media/6a83d5841082d64877fcbb54.svg'
            },
            headers: {
                arts_culture:       'https://storage.googleapis.com/msgsndr/CwIkkwa8MTjmkcKkZaGX/media/69962931f02fa4784e6301b4.svg',
                environmental:      'https://storage.googleapis.com/msgsndr/CwIkkwa8MTjmkcKkZaGX/media/699629313fd4203ade4da558.svg',
                education:          'https://storage.googleapis.com/msgsndr/CwIkkwa8MTjmkcKkZaGX/media/69962931dde40b5a52f767d7.svg',
                family_foundation:  'https://storage.googleapis.com/msgsndr/CwIkkwa8MTjmkcKkZaGX/media/69962931fa6b7b23a83ffae0.svg',
                healthcare:         'https://storage.googleapis.com/msgsndr/CwIkkwa8MTjmkcKkZaGX/media/69962931b3d5f8b11461fde4.svg',
                human_services:     'https://storage.googleapis.com/msgsndr/CwIkkwa8MTjmkcKkZaGX/media/69962931905d47e737bf20b4.svg',
                religion:           'https://storage.googleapis.com/msgsndr/CwIkkwa8MTjmkcKkZaGX/media/69962932905d47012fbf20b8.svg',
                associations:       'https://assets.cdn.filesafe.space/CwIkkwa8MTjmkcKkZaGX/media/6a83d5841082d64877fcbb54.svg'
            }
        },
        databasey: {
            formId: '5GIq2FyRJrWJv32C9avI',
            icons: {
                arts_culture:       'https://assets.cdn.filesafe.space/CwIkkwa8MTjmkcKkZaGX/media/6a1882988c6ee94929b7fa77.svg',
                environmental:      'https://assets.cdn.filesafe.space/CwIkkwa8MTjmkcKkZaGX/media/6a188298ff82912d6585539a.svg',
                education:          'https://assets.cdn.filesafe.space/CwIkkwa8MTjmkcKkZaGX/media/6a1882987b799e6777801fba.svg',
                family_foundation:  'https://assets.cdn.filesafe.space/CwIkkwa8MTjmkcKkZaGX/media/6a188299fedd58e234bc76b8.svg',
                healthcare:         'https://assets.cdn.filesafe.space/CwIkkwa8MTjmkcKkZaGX/media/6a188298fedd58e234bc7698.svg',
                human_services:     'https://assets.cdn.filesafe.space/CwIkkwa8MTjmkcKkZaGX/media/6a188298ff82912d6585539b.svg',
                religion:           'https://assets.cdn.filesafe.space/CwIkkwa8MTjmkcKkZaGX/media/6a1882993e043d8258f12989.svg',
                associations:       'https://assets.cdn.filesafe.space/CwIkkwa8MTjmkcKkZaGX/media/6a83d51f255b571c8eb1b971.svg'
            },
            headers: {
                arts_culture:       'https://assets.cdn.filesafe.space/CwIkkwa8MTjmkcKkZaGX/media/6a1882988c6ee94929b7fa77.svg',
                environmental:      'https://assets.cdn.filesafe.space/CwIkkwa8MTjmkcKkZaGX/media/6a188298ff82912d6585539a.svg',
                education:          'https://assets.cdn.filesafe.space/CwIkkwa8MTjmkcKkZaGX/media/6a1882987b799e6777801fba.svg',
                family_foundation:  'https://assets.cdn.filesafe.space/CwIkkwa8MTjmkcKkZaGX/media/6a188299fedd58e234bc76b8.svg',
                healthcare:         'https://assets.cdn.filesafe.space/CwIkkwa8MTjmkcKkZaGX/media/6a188298fedd58e234bc7698.svg',
                human_services:     'https://assets.cdn.filesafe.space/CwIkkwa8MTjmkcKkZaGX/media/6a188298ff82912d6585539b.svg',
                religion:           'https://assets.cdn.filesafe.space/CwIkkwa8MTjmkcKkZaGX/media/6a1882993e043d8258f12989.svg',
                associations:       'https://assets.cdn.filesafe.space/CwIkkwa8MTjmkcKkZaGX/media/6a83d51f255b571c8eb1b971.svg'
            }
        },
        // Same form/flow as Databasey, but with its own custom-colored icon/header artwork
        // (accent color #56153C) rather than reusing Databasey's.
        hf: {
            formId: '5GIq2FyRJrWJv32C9avI',
            icons: {
                arts_culture:       'https://assets.cdn.filesafe.space/CwIkkwa8MTjmkcKkZaGX/media/6a84b7684aaffc55cdde4e80.svg',
                environmental:      'https://assets.cdn.filesafe.space/CwIkkwa8MTjmkcKkZaGX/media/6a84b7684aaffc55cdde4e6b.svg',
                education:          'https://assets.cdn.filesafe.space/CwIkkwa8MTjmkcKkZaGX/media/6a84b76862d4d706d453f872.svg',
                family_foundation:  'https://assets.cdn.filesafe.space/CwIkkwa8MTjmkcKkZaGX/media/6a84b7684edffa1875e64cd2.svg',
                healthcare:         'https://assets.cdn.filesafe.space/CwIkkwa8MTjmkcKkZaGX/media/6a84b76877487c5374cde5f9.svg',
                human_services:     'https://assets.cdn.filesafe.space/CwIkkwa8MTjmkcKkZaGX/media/6a84b769b71315ed5275e3e9.svg',
                religion:           'https://assets.cdn.filesafe.space/CwIkkwa8MTjmkcKkZaGX/media/6a84b769817be99d83a59edd.svg',
                associations:       'https://assets.cdn.filesafe.space/CwIkkwa8MTjmkcKkZaGX/media/6a84b76862d4d706d453f86d.svg'
            },
            headers: {
                arts_culture:       'https://assets.cdn.filesafe.space/CwIkkwa8MTjmkcKkZaGX/media/6a84b7684aaffc55cdde4e80.svg',
                environmental:      'https://assets.cdn.filesafe.space/CwIkkwa8MTjmkcKkZaGX/media/6a84b7684aaffc55cdde4e6b.svg',
                education:          'https://assets.cdn.filesafe.space/CwIkkwa8MTjmkcKkZaGX/media/6a84b76862d4d706d453f872.svg',
                family_foundation:  'https://assets.cdn.filesafe.space/CwIkkwa8MTjmkcKkZaGX/media/6a84b7684edffa1875e64cd2.svg',
                healthcare:         'https://assets.cdn.filesafe.space/CwIkkwa8MTjmkcKkZaGX/media/6a84b76877487c5374cde5f9.svg',
                human_services:     'https://assets.cdn.filesafe.space/CwIkkwa8MTjmkcKkZaGX/media/6a84b769b71315ed5275e3e9.svg',
                religion:           'https://assets.cdn.filesafe.space/CwIkkwa8MTjmkcKkZaGX/media/6a84b769817be99d83a59edd.svg',
                associations:       'https://assets.cdn.filesafe.space/CwIkkwa8MTjmkcKkZaGX/media/6a84b76862d4d706d453f86d.svg'
            }
        }
    };

    // ── INDUSTRY DEFINITIONS ──────────────────────────────────────────────────
    var industries = [
        { key: 'arts_culture',      mapperKey: 'arts',                label: 'Arts & Culture',       row: 1 },
        { key: 'associations',      mapperKey: 'associations',        label: 'Associations & National Organizations', row: 1 },
        { key: 'family_foundation', mapperKey: 'communityfoundation', label: 'Community Foundation', row: 1 },
        { key: 'education',         mapperKey: 'education',           label: 'Education',            row: 1 },
        { key: 'environmental',     mapperKey: 'environmental',       label: 'Environmental',        row: 2 },
        { key: 'healthcare',        mapperKey: 'healthcare',          label: 'Healthcare',           row: 2 },
        { key: 'human_services',    mapperKey: 'humanservices',       label: 'Human Services',       row: 2 },
        { key: 'religion',          mapperKey: 'religion',            label: 'Religion',             row: 2 }
    ];

    // ── BRAND DETECTION ───────────────────────────────────────────────────────
    var isSW = window.location.href.includes('getdatabasey.com/sw');
    var isDatabasey = window.location.href.includes('getdatabasey.com/analytics');
    var isHF = window.location.href.includes('getdatabasey.com/heyfundraiser');
    var isAlford = window.location.href.includes('getdatabasey.com/alfordanalytics');
    var isStaffing = window.location.href.includes('getdatabasey.com/sw/staffing');
    var isDevelopmentAssessment = window.location.href.includes('getdatabasey.com/sw/developmentassessment');
    var isCampaignCounsel = window.location.href.includes('getdatabasey.com/sw/campaigncounsel');
    // Databasey is now the default/fallback brand; Alford and HF require an explicit URL match.
    // Kellogg has been retired (removed as a brand entirely, not just for this sector).
    var brand = isSW ? brands.sw : isHF ? brands.hf : isAlford ? brands.alford : brands.databasey;
    var themeColor = isSW ? '#00386c' : isHF ? '#56153C' : isAlford ? '#2c5f5d' : '#4F788D';

    // Announce itself the way mapper.js does, in the same brand colour, so the two
    // lines sit together in the console and a stale copy of either is one glance
    // rather than something you have to go looking for.
    console.log('%csector-selection.js ' + VERSION + ' — built ' + BUILD,
                'background:' + themeColor + ';color:#fff;padding:2px 8px;border-radius:4px;font-weight:600;');

    // ── INIT ON DOM READY ────────────────────────────────────────────────────
    function init() {

    // ── BUILD ICON BUTTONS ────────────────────────────────────────────────────
    industries.forEach(function(ind) {
        var row = document.getElementById('row' + ind.row);
        if (!row) return;
        var btn = document.createElement('button');
        btn.className = 'category-btn-icon';
        btn.type = 'button';
        btn.onclick = function() { selectIndustry(ind.key, ind.mapperKey, ind.label); };
        btn.innerHTML = '<div class="category-icon"><img src="' + brand.icons[ind.key] + '" alt="' + ind.label + '"></div>'
                      + '<div class="category-label">' + ind.label + '</div>';
        row.appendChild(btn);
    });

    // ── TEMPLATE DOWNLOAD LINK ───────────────────────────────────────────────
    // Served from the repository by GitHub Pages, beside this file. mapper.js carries
    // the same lines: it offers the same download once the mapper is on screen, and
    // it has to work without this file on the test pages. Keep them in step - and
    // see mapper.js for why a cloud-deck run gets its own template: each asks only
    // for the columns its run reads.
    var cloudDeck = (isAlford || isHF) && new URLSearchParams(window.location.search).get('clouddeck') === '1';
    var TEMPLATE_BASE = 'https://alteonsolutions.github.io/mapper-scripts/templates/';
    var templateUrl = TEMPLATE_BASE + (isStaffing ? 'SW-Interim-Staffing'
        : isDevelopmentAssessment ? 'SW-Development-Assessment'
        : isCampaignCounsel ? 'SW-Campaign-Counsel'
        : cloudDeck && isAlford ? 'Alford-Cloud'
        : cloudDeck && isHF ? 'HF-Cloud'
        : 'Analytics') + '-Data-Upload-Template.xlsx';
    var dlWrap = document.createElement('div');
    dlWrap.id = 'template-download-wrap';
    dlWrap.style.cssText = 'text-align:center;margin-top:14px;';
    var dlLink = document.createElement('a');
    dlLink.href = templateUrl;
    dlLink.download = 'Data Upload Template.xlsx';
    dlLink.textContent = 'Download Data Template';
    dlLink.style.cssText = 'display:inline-block;font-family:Roboto,sans-serif;font-size:14px;font-weight:400;color:' + themeColor + ';border:1px solid ' + themeColor + ';border-radius:8px;padding:9px 28px;text-decoration:none;cursor:pointer;background:#fff;transition:transform 0.3s ease;';
    dlLink.onmouseover = function() { this.style.transform = 'translateY(-3px)'; };
    dlLink.onmouseout  = function() { this.style.transform = 'translateY(0)'; };
    dlLink.addEventListener('click', function(e) {
        e.preventDefault();
        fetch(templateUrl)
            .then(function(r) { return r.blob(); })
            .then(function(blob) {
                var a = document.createElement('a');
                a.href = URL.createObjectURL(blob);
                a.download = 'Data Upload Template.xlsx';
                document.body.appendChild(a); a.click();
                document.body.removeChild(a); URL.revokeObjectURL(a.href);
            })
            .catch(function() { window.open(templateUrl, '_blank'); });
    });
    dlWrap.appendChild(dlLink);
    var row2 = document.getElementById('row2');
    if (row2 && row2.parentNode) row2.parentNode.insertBefore(dlWrap, row2.nextSibling);

    // ── SET IFRAME FORM ID ────────────────────────────────────────────────────
    var iframe = document.getElementById('ghl-form-iframe');
    var formBase = 'https://api.leadconnectorhq.com/widget/form/' + brand.formId;
    if (iframe) {
        iframe.setAttribute('data-layout-iframe-id', 'inline-' + brand.formId);
        iframe.setAttribute('data-form-id', brand.formId);
        // Do NOT rename the iframe id - GHL form_embed.js needs it as-is
    }

    // ── SELECTION HANDLER ─────────────────────────────────────────────────────
    window.selectIndustry = function(fileCategory, mapperKey, industryLabel) {
        var dlw = document.getElementById('template-download-wrap');
        if (dlw) dlw.style.display = 'none';
        var cc = document.querySelector('.category-container');
        var allBtns = cc ? cc.querySelectorAll('.category-btn-icon') : [];

        // Find the clicked button
        var clickedBtn = null;
        allBtns.forEach(function(btn) {
            var img = btn.querySelector('img');
            if (img && img.alt === industryLabel) clickedBtn = btn;
        });

        if (clickedBtn && cc) {
            // Snapshot ALL positions before touching anything
            var ccRect = cc.getBoundingClientRect();
            var clickedRect = clickedBtn.getBoundingClientRect();
            var btnW = clickedRect.width;
            var btnH = clickedRect.height;
            // Use ccRect.width (viewport-relative) for centering, not offsetWidth
            var endX = (ccRect.width / 2) - (btnW / 2);
            var endY = 10; // GHL column has 10px top padding

            var snapshots = [];
            allBtns.forEach(function(btn) {
                var r = btn.getBoundingClientRect();
                snapshots.push({
                    btn: btn,
                    left: r.left - ccRect.left,
                    top: r.top - ccRect.top,
                    width: r.width,
                    height: r.height
                });
            });

            // 1. Lock container height first (before any absolute positioning)
            cc.style.position = 'relative';
            cc.style.height = ccRect.height + 'px';
            cc.style.minHeight = ccRect.height + 'px';
            cc.style.overflow = 'visible';

            // 2. Now freeze all buttons using snapshots
            snapshots.forEach(function(s) {
                s.btn.style.position = 'absolute';
                s.btn.style.left = s.left + 'px';
                s.btn.style.top = s.top + 'px';
                s.btn.style.width = s.width + 'px';
                s.btn.style.height = s.height + 'px';
                s.btn.style.margin = '0';
                s.btn.style.flex = 'none';
            });

            // Disable hover animation on clicked button immediately
            clickedBtn.classList.add('selected');

            // 3. Fade out all except clicked
            allBtns.forEach(function(btn) {
                if (btn !== clickedBtn) {
                    btn.style.transition = 'opacity 0.6s ease';
                    btn.style.opacity = '0';
                    btn.style.pointerEvents = 'none';
                }
            });

            // 4. After fade, animate clicked to center
            setTimeout(function() {
                clickedBtn.style.transition = 'left 1.2s cubic-bezier(0.4,0,0.2,1), top 1.2s cubic-bezier(0.4,0,0.2,1)';
                clickedBtn.style.left = endX + 'px';
                clickedBtn.style.top = endY + 'px';
            }, 700);

            // 5. After animation: measure shift, correct it, then swap to normal flow
            setTimeout(function() {
                // Get icon's current viewport position while still absolute
                var currentViewportTop = clickedBtn.getBoundingClientRect().top;

                // Do the DOM swap
                var centerRow = document.createElement('div');
                centerRow.style.cssText = 'display:flex;justify-content:center;';
                clickedBtn.style.position = '';
                clickedBtn.style.left = '';
                clickedBtn.style.top = '';
                clickedBtn.style.width = '';
                clickedBtn.style.height = '';
                clickedBtn.style.margin = '';
                clickedBtn.style.flex = '0 0 auto';
                clickedBtn.style.zIndex = '';
                clickedBtn.style.transition = 'none';
                clickedBtn.style.pointerEvents = 'none';
                centerRow.appendChild(clickedBtn);
                cc.innerHTML = '';
                cc.style.cssText = '';
                cc.appendChild(centerRow);

                // Measure where icon landed after swap
                requestAnimationFrame(function() {
                    var newViewportTop = clickedBtn.getBoundingClientRect().top;
                    var shift = newViewportTop - currentViewportTop;

                    // If there's a shift, correct it instantly by adjusting scroll position
                    if (Math.abs(shift) > 1) {
                        window.scrollBy(0, shift);
                    }

                    // Show form
                    var fc = document.getElementById('form-container');
                    if (fc) fc.classList.add('show');

                    // Scroll 1: bring selected icon to top after form appears
                    setTimeout(function() {
                        var header = document.querySelector('.sticky-section') || document.querySelector('header') || document.querySelector('nav');
                        var headerH = header ? header.offsetHeight : 0;
                        var iconTop = clickedBtn.getBoundingClientRect().top + window.pageYOffset - headerH - 20;
                        window.scrollTo({ top: iconTop, behavior: 'smooth' });
                    }, 400);

                    // Scroll 2: after the file is processed, bring the mapper box to
                    // the top. Inline, the element is in this document and can be
                    // measured directly; framed, it still has to be asked across the
                    // boundary and answered by postMessage.
                    window.addEventListener('message', function onMapperReady(event) {
                        if (event.data && event.data.type === 'mapperBoxReady') {
                            window.removeEventListener('message', onMapperReady);
                            setTimeout(function() {
                                var header = document.querySelector('.sticky-section') || document.querySelector('header') || document.querySelector('nav');
                                var headerH = header ? header.offsetHeight : 0;
                                var iframe = document.getElementById('ghl-form-iframe');
                                if (iframe) {
                                    iframe.contentWindow.postMessage({ type: 'getMapperBoxTop' }, '*');
                                    return;
                                }
                                var box = document.getElementById('mappingBoxLabel') || document.getElementById('mappingBox');
                                if (!box) return;
                                var targetY = box.getBoundingClientRect().top + window.pageYOffset - headerH - 10;
                                window.scrollTo({ top: targetY, behavior: 'smooth' });
                            }, 200);
                        }
                    });

                    // Framed only: the iframe replies with the offset it measured.
                    window.addEventListener('message', function onMapperBoxTop(event) {
                        if (event.data && event.data.type === 'mapperBoxTop') {
                            window.removeEventListener('message', onMapperBoxTop);
                            var header = document.querySelector('.sticky-section') || document.querySelector('header') || document.querySelector('nav');
                            var headerH = header ? header.offsetHeight : 0;
                            var iframe = document.getElementById('ghl-form-iframe');
                            var iframeTop = iframe ? iframe.getBoundingClientRect().top + window.pageYOffset : 0;
                            var targetY = iframeTop + event.data.offsetTop - headerH - 10;
                            window.scrollTo({ top: targetY, behavior: 'smooth' });
                        }
                    });
                });
            }, 2000);
        }

        // Hand the choice to the mapper. Two shapes are supported so the page can be
        // moved off the GHL form without this file needing to change again:
        //
        //   iframe present  - the GHL form embed. Reload it with the choice in the
        //                     query string, as before.
        //   no iframe       - mapper.js is running inline in this document, so just
        //                     set the globals it already reads. detectIndustry()
        //                     checks window.selectedIndustryKey, and it runs again
        //                     when the file is uploaded, so this lands in time.
        window.selectedIndustryKey = mapperKey;
        window.selectedIndustryLabel = industryLabel;

        var iframeEl = document.getElementById('ghl-form-iframe');
        if (iframeEl) {
            var newSrc = formBase
                + '?industrytype=' + encodeURIComponent(industryLabel)
                + '&industry=' + encodeURIComponent(mapperKey)
                + (isSW ? '&brand=sw' : isDatabasey ? '&brand=databasey' : isHF ? '&brand=hf' : isAlford ? '&brand=alford' : '')
                + (isStaffing ? '&variant=staffing' : isDevelopmentAssessment ? '&variant=developmentassessment' : isCampaignCounsel ? '&variant=campaigncounsel' : '')
                // mapper.js reads the pilot flag from its own address, which in
                // the form embed is this iframe's, not the page's. Without this
                // the page offered the pilot's template and the run inside was
                // an ordinary production one. Only ever added on the pilot, so
                // every other address is exactly what it was.
                + (cloudDeck ? '&clouddeck=1' : '');
            iframeEl.src = newSrc;
        } else {
            // Same document, so tell mapper.js directly rather than across a frame.
            try {
                window.postMessage({ type: 'setIndustryType', value: industryLabel }, '*');
            } catch (e) {}
        }


    };

        // Version badge - shows briefly on load then fades
        var badge = document.createElement('div');
        badge.style.cssText = 'position:fixed;bottom:10px;right:10px;background:none;color:rgba(180,180,180,0.6);'
            + 'font-size:10px;padding:4px 8px;z-index:99999;line-height:1.8;text-align:right;'
            + 'opacity:1;transition:opacity 1s ease;font-family:monospace;pointer-events:none;';
        badge.innerHTML = 'sector-selection.js ' + VERSION + '<br>mapper.js —';
        document.body.appendChild(badge);
        var badgeFadeTimer = setTimeout(function() { badge.style.opacity = '0'; }, 8000);
        setTimeout(function() { if (badge.parentNode) badge.parentNode.removeChild(badge); }, 9000);

        // Listen for mapper.js version from iframe
        window.addEventListener('message', function onMapperVersion(event) {
            if (event.data && event.data.type === 'mapperReady' && event.data.mapperVersion) {
                badge.innerHTML = 'sector-selection.js ' + VERSION + '<br>mapper.js ' + event.data.mapperVersion;
            }
        });

        // Scroll to top on page load
        window.scrollTo({ top: 0, behavior: 'instant' });

        // Scroll to bottom of mapper iframe when sections transition
        window.addEventListener('message', function(event) {
            if (event.data && event.data.type === 'scrollToMapperBottom') {
                var iframe = document.getElementById('ghl-form-iframe');
                if (!iframe) return;
                setTimeout(function() {
                    var iframeBottom = iframe.getBoundingClientRect().bottom + window.pageYOffset;
                    var viewH = window.innerHeight;
                    var header = document.querySelector('.sticky-section') || document.querySelector('header') || document.querySelector('nav');
                    var headerH = header ? header.offsetHeight : 0;
                    // Scroll so the bottom of the iframe is at the bottom of the viewport
                    var targetY = iframeBottom - viewH + 40;
                    window.scrollTo({ top: targetY, behavior: 'smooth' });
                }, 200);
            }
        });

    } // end init

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

})();

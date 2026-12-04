/* ==========================================================================
   Cast Iron Men's Meeting — PWA Application Engine
   - Hydrates monthly host location, schedule & links from ./data/meeting.json
   - Timezone-accurate (America/New_York) 3rd-Thursday + overrideDate countdown
   - Dynamic Google Maps, Apple Maps, Google Calendar & RFC 5545 .ics export
   - Native-feeling view switcher, offline detection, PWA install & Web Share
   ========================================================================== */

(() => {
  'use strict';

  // Safe default fallback matching data/meeting.json (used immediately before fetch completes or on file://)
  const DEFAULT_CONFIG = {
    updatedAt: '2026-12-04',
    site: {
      title: "Cast Iron Men's Meeting",
      tagline: 'Faith • Brotherhood • Strength',
      shareUrl: 'https://profjoelnewman.github.io/castironmm/'
    },
    schedule: {
      rule: 'third-thursday',
      overrideDate: null,
      startTime: '18:00',
      endTime: '20:00',
      timeZone: 'America/New_York',
      cadenceLabel: 'Every 3rd Thursday • 6:00 PM – 8:00 PM'
    },
    location: {
      name: 'Life Fellowship Church',
      street: '1420 Courtland Blvd',
      city: 'Deltona',
      state: 'Florida',
      zip: '32738',
      notes: 'Free parking on site • Doors open at 5:45 PM',
      mapQuery: 'Life Fellowship Church, 1420 Courtland Blvd, Deltona, Florida 32738'
    },
    announcement: {
      enabled: false,
      badge: 'This Month',
      title: '',
      body: ''
    },
    links: {
      resourcesUrl: 'https://drive.google.com/drive/folders/1DGUwLsmP4dKDmwcjYfBI-5pBtCf_EoFa?usp=drive_link',
      rsvpUrl: 'https://docs.google.com/forms/d/e/1FAIpQLSfsXYoC61tC44UgHByUdbZaqpt4HgW8CUxPsPfNcjxkbWVCtg/viewform'
    },
    partners: [
      { name: 'Deltona Nazarene Church', url: 'https://deltonanaz.com' },
      { name: 'DeLand Nazarene Church', url: 'https://www.delandnaz.com' }
    ]
  };

  let state = {
    config: DEFAULT_CONFIG,
    nextMeeting: null,
    deferredInstallPrompt: null,
    countdownTimerId: null,
    toastTimerId: null
  };

  /* ---------- Timezone-Safe Date Math (America/New_York) ---------- */

  function parseHM(hm, fallbackH, fallbackM) {
    if (typeof hm !== 'string' || !hm.includes(':')) return { h: fallbackH, m: fallbackM };
    const [hStr, mStr] = hm.split(':');
    const h = Number.parseInt(hStr, 10);
    const m = Number.parseInt(mStr, 10);
    return {
      h: Number.isFinite(h) ? h : fallbackH,
      m: Number.isFinite(m) ? m : fallbackM
    };
  }

  function getPartsInTimeZone(date, timeZone) {
    const fmt = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23'
    });
    const parts = Object.fromEntries(fmt.formatToParts(date).map((p) => [p.type, p.value]));
    return {
      year: Number(parts.year),
      month: Number(parts.month),
      day: Number(parts.day),
      hour: Number(parts.hour),
      minute: Number(parts.minute),
      second: Number(parts.second)
    };
  }

  /**
   * Convert a wall-clock time in `timeZone` (e.g. 2026-12-17 18:00 America/New_York)
   * into an exact UTC Date instant, handling EST/EDT transitions cleanly.
   */
  function zonedWallTimeToUtc(year, month, day, hour, minute, timeZone) {
    const utcGuess = Date.UTC(year, month - 1, day, hour, minute, 0);
    const asTz = getPartsInTimeZone(new Date(utcGuess), timeZone);
    const tzWallAsUtc = Date.UTC(asTz.year, asTz.month - 1, asTz.day, asTz.hour, asTz.minute, asTz.second);
    const offsetMs = tzWallAsUtc - utcGuess;
    const adjusted = utcGuess - offsetMs;

    // One refinement pass handles DST boundary hours accurately
    const check = getPartsInTimeZone(new Date(adjusted), timeZone);
    const checkWallAsUtc = Date.UTC(check.year, check.month - 1, check.day, check.hour, check.minute, check.second);
    const desiredWallAsUtc = Date.UTC(year, month - 1, day, hour, minute, 0);
    return new Date(adjusted + (desiredWallAsUtc - checkWallAsUtc));
  }

  /** Return day-of-month (15..21) for the 3rd Thursday of (year, month 1..12). */
  function getThirdThursdayDay(year, month) {
    const firstDow = new Date(Date.UTC(year, month - 1, 1)).getUTCDay(); // 0=Sun..4=Thu
    const offsetToFirstThu = (4 - firstDow + 7) % 7;
    return 1 + offsetToFirstThu + 14;
  }

  function ordinalSuffix(day) {
    if (day > 3 && day < 21) return 'th';
    switch (day % 10) {
      case 1: return 'st';
      case 2: return 'nd';
      case 3: return 'rd';
      default: return 'th';
    }
  }

  function format12Hour(h, m) {
    const suffix = h >= 12 ? 'PM' : 'AM';
    const hour12 = h % 12 || 12;
    const minStr = String(m).padStart(2, '0');
    return `${hour12}:${minStr} ${suffix}`;
  }

  function formatLocalCompactStamp(year, month, day, h, m) {
    return (
      String(year) +
      String(month).padStart(2, '0') +
      String(day).padStart(2, '0') +
      'T' +
      String(h).padStart(2, '0') +
      String(m).padStart(2, '0') +
      '00'
    );
  }

  function computeNextMeeting(schedule, now = new Date()) {
    const tz = schedule.timeZone || 'America/New_York';
    const startHM = parseHM(schedule.startTime, 18, 0);
    const endHM = parseHM(schedule.endTime, 20, 0);

    let y, m, d;
    let isOverride = false;

    // Respect an explicit monthly date override if provided and not yet finished
    if (schedule.overrideDate && /^\d{4}-\d{2}-\d{2}$/.test(schedule.overrideDate)) {
      const [oy, om, od] = schedule.overrideDate.split('-').map(Number);
      const overrideEnd = zonedWallTimeToUtc(oy, om, od, endHM.h, endHM.m, tz);
      if (now.getTime() <= overrideEnd.getTime()) {
        y = oy;
        m = om;
        d = od;
        isOverride = true;
      }
    }

    if (!isOverride) {
      const nowTz = getPartsInTimeZone(now, tz);
      y = nowTz.year;
      m = nowTz.month;
      d = getThirdThursdayDay(y, m);
      const candidateEnd = zonedWallTimeToUtc(y, m, d, endHM.h, endHM.m, tz);
      if (now.getTime() > candidateEnd.getTime()) {
        m += 1;
        if (m > 12) {
          m = 1;
          y += 1;
        }
        d = getThirdThursdayDay(y, m);
      }
    }

    const startUtc = zonedWallTimeToUtc(y, m, d, startHM.h, startHM.m, tz);
    const endUtc = zonedWallTimeToUtc(y, m, d, endHM.h, endHM.m, tz);

    // Format weekday & month cleanly in UTC noon so day never shifts
    const labelAnchor = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
    const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'UTC' }).format(labelAnchor);
    const monthName = new Intl.DateTimeFormat('en-US', { month: 'long', timeZone: 'UTC' }).format(labelAnchor);

    const startLabel = format12Hour(startHM.h, startHM.m);
    const endLabel = format12Hour(endHM.h, endHM.m);

    return {
      year: y,
      month: m,
      day: d,
      startUtc,
      endUtc,
      timeZone: tz,
      isOverride,
      startStamp: formatLocalCompactStamp(y, m, d, startHM.h, startHM.m),
      endStamp: formatLocalCompactStamp(y, m, d, endHM.h, endHM.m),
      displayLine: `Next meeting: ${weekday}, ${monthName} ${d}${ordinalSuffix(d)}, ${y} at ${startLabel}`,
      shortDate: `${weekday}, ${monthName} ${d}${ordinalSuffix(d)} • ${startLabel} – ${endLabel}`
    };
  }

  /* ---------- Address & Calendar Builders ---------- */

  function getFullAddress(loc) {
    const cityStateZip = [loc.city, loc.state].filter(Boolean).join(', ') + (loc.zip ? ` ${loc.zip}` : '');
    return [loc.street, cityStateZip].filter(Boolean).join(', ');
  }

  function getMapQuery(loc) {
    if (loc.mapQuery && loc.mapQuery.trim()) return loc.mapQuery.trim();
    return [loc.name, getFullAddress(loc)].filter(Boolean).join(', ');
  }

  function buildGoogleMapsDirectionsUrl(loc) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(getMapQuery(loc))}`;
  }

  function buildAppleMapsUrl(loc) {
    const params = new URLSearchParams({
      q: loc.name || 'Cast Iron Men\'s Meeting',
      address: getFullAddress(loc)
    });
    return `https://maps.apple.com/?${params.toString()}`;
  }

  function buildGoogleMapEmbedUrl(loc) {
    return `https://maps.google.com/maps?q=${encodeURIComponent(getMapQuery(loc))}&t=m&z=16&ie=UTF8&iwloc=&output=embed`;
  }

  function buildGoogleCalendarUrl(cfg, meeting) {
    const params = new URLSearchParams({
      action: 'TEMPLATE',
      text: cfg.site?.title || "Cast Iron Men's Meeting",
      dates: `${meeting.startStamp}/${meeting.endStamp}`,
      ctz: meeting.timeZone,
      details: 'Join us for faith, brotherhood, encouragement, and spiritual sharpening. Proverbs 27:17 — Iron sharpens iron.',
      location: getMapQuery(cfg.location)
    });
    return `https://calendar.google.com/calendar/render?${params.toString()}`;
  }

  function escapeIcsText(str) {
    return String(str || '')
      .replace(/\\/g, '\\\\')
      .replace(/\n/g, '\\n')
      .replace(/,/g, '\\,')
      .replace(/;/g, '\\;');
  }

  function downloadIcsFile(cfg, meeting) {
    const nowStamp = new Date().toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
    const uid = `castironmm-${meeting.startStamp}@profjoelnewman.github.io`;
    const summary = escapeIcsText(cfg.site?.title || "Cast Iron Men's Meeting");
    const location = escapeIcsText(getMapQuery(cfg.location));
    const description = escapeIcsText(
      `Join us for faith, brotherhood, encouragement, and spiritual sharpening.\nResources & Updates: ${cfg.site?.shareUrl || window.location.href}`
    );

    const icsLines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Cast Iron Mens Meeting//PWA//EN',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      'BEGIN:VEVENT',
      `UID:${uid}`,
      `DTSTAMP:${nowStamp}`,
      `DTSTART;TZID=${meeting.timeZone}:${meeting.startStamp}`,
      `DTEND;TZID=${meeting.timeZone}:${meeting.endStamp}`,
      `SUMMARY:${summary}`,
      `LOCATION:${location}`,
      `DESCRIPTION:${description}`,
      'BEGIN:VALARM',
      'TRIGGER:-PT60M',
      'ACTION:DISPLAY',
      'DESCRIPTION:Cast Iron Men\'s Meeting starts in 1 hour',
      'END:VALARM',
      'END:VEVENT',
      'END:VCALENDAR'
    ];

    const blob = new Blob([icsLines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cast-iron-mens-meeting-${meeting.year}-${String(meeting.month).padStart(2, '0')}-${String(meeting.day).padStart(2, '0')}.ics`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2500);
    showToast('Calendar invite (.ics) downloaded');
  }

  /* ---------- UI Rendering ---------- */

  function $(id) {
    return document.getElementById(id);
  }

  function showToast(message) {
    const el = $('toast');
    if (!el) return;
    el.textContent = message;
    el.classList.add('is-visible');
    clearTimeout(state.toastTimerId);
    state.toastTimerId = setTimeout(() => {
      el.classList.remove('is-visible');
    }, 2800);
  }

  function renderConfig(cfg) {
    state.config = cfg;
    const loc = cfg.location || DEFAULT_CONFIG.location;
    const links = cfg.links || DEFAULT_CONFIG.links;
    const fullAddr = getFullAddress(loc);

    if ($('hero-eyebrow') && cfg.site?.tagline) {
      $('hero-eyebrow').textContent = cfg.site.tagline;
    }

    // Location text
    if ($('location-name')) $('location-name').textContent = loc.name;
    if ($('location-address')) $('location-address').textContent = `${loc.street} • ${loc.city}, ${loc.state} ${loc.zip}`.trim();
    if ($('location-notes')) {
      $('location-notes').textContent = loc.notes || '';
      $('location-notes').hidden = !loc.notes;
    }
    if ($('location-caption-text')) {
      $('location-caption-text').textContent = `${loc.name} — ${fullAddr}`;
    }
    if ($('fallback-location-name')) $('fallback-location-name').textContent = loc.name;
    if ($('fallback-location-address')) $('fallback-location-address').textContent = fullAddr;

    // Live Map Embed + Direction URLs
    const mapFrame = $('location-map-iframe');
    const newMapSrc = buildGoogleMapEmbedUrl(loc);
    if (mapFrame && mapFrame.getAttribute('src') !== newMapSrc) {
      mapFrame.setAttribute('src', newMapSrc);
      mapFrame.setAttribute('title', `Map showing ${loc.name} at ${fullAddr}`);
    }

    const dirUrl = buildGoogleMapsDirectionsUrl(loc);
    if ($('directions-link')) $('directions-link').href = dirUrl;
    if ($('apple-maps-link')) $('apple-maps-link').href = buildAppleMapsUrl(loc);

    // Resources & RSVP Links
    const resUrl = links.resourcesUrl || DEFAULT_CONFIG.links.resourcesUrl;
    const rsvpUrl = links.rsvpUrl || DEFAULT_CONFIG.links.rsvpUrl;
    ['resources-link', 'mobile-resources-tab'].forEach((id) => {
      if ($(id)) $(id).href = resUrl;
    });
    ['rsvp-link', 'hero-rsvp-btn', 'why-rsvp-link'].forEach((id) => {
      if ($(id)) $(id).href = rsvpUrl;
    });

    // Optional Monthly Announcement
    const ann = cfg.announcement || {};
    const annPanel = $('announcement-panel');
    if (annPanel) {
      const showAnn = Boolean(ann.enabled && (ann.title || ann.body));
      annPanel.classList.toggle('is-visible', showAnn);
      if (showAnn) {
        $('announcement-badge').textContent = ann.badge || 'This Month';
        $('announcement-title').textContent = ann.title || '';
        $('announcement-body').textContent = ann.body || '';
      }
    }

    // Partner Churches
    const partnersEl = $('partners-list');
    if (partnersEl && Array.isArray(cfg.partners) && cfg.partners.length) {
      partnersEl.innerHTML = '';
      cfg.partners.forEach((partner, idx) => {
        if (idx > 0) {
          const diamond = document.createElement('span');
          diamond.className = 'partner-diamond';
          diamond.setAttribute('aria-hidden', 'true');
          diamond.textContent = '◆';
          partnersEl.appendChild(diamond);
        }
        const a = document.createElement('a');
        a.className = 'partner-link';
        a.href = partner.url;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.textContent = partner.name;
        partnersEl.appendChild(a);
      });
    }

    // Footer & QR URL
    const shareUrl = cfg.site?.shareUrl || window.location.origin + window.location.pathname;
    if ($('qr-url-label')) $('qr-url-label').textContent = shareUrl;
    if ($('footer-year')) $('footer-year').textContent = String(Math.max(2026, new Date().getFullYear()));
    if ($('footer-sync-meta') && cfg.updatedAt) {
      $('footer-sync-meta').textContent = `Host location & schedule synced • Updated ${cfg.updatedAt}`;
    }

    // Update countdown & calendar links immediately
    tickCountdown();
  }

  function tickCountdown() {
    const cfg = state.config;
    const now = new Date();
    const meeting = computeNextMeeting(cfg.schedule || DEFAULT_CONFIG.schedule, now);
    state.nextMeeting = meeting;

    const timerBox = $('timer-container');
    const inProgressBox = $('in-progress-container');
    const dateEl = $('next-meeting-date');
    const statusBadge = $('meeting-status-badge');

    if (dateEl) dateEl.textContent = meeting.displayLine;

    // Update Google Calendar link dynamically for this meeting & location
    if ($('calendar-link')) {
      $('calendar-link').href = buildGoogleCalendarUrl(cfg, meeting);
    }

    // Update "Why a Men's Group" CTA summary
    if ($('why-next-summary')) {
      $('why-next-summary').textContent = `Next gathering: ${meeting.shortDate} at ${cfg.location.name}.`;
    }

    const nowMs = now.getTime();
    const startMs = meeting.startUtc.getTime();
    const endMs = meeting.endUtc.getTime();

    if (nowMs >= startMs && nowMs <= endMs) {
      if (timerBox) timerBox.style.display = 'none';
      if (inProgressBox) inProgressBox.classList.add('is-visible');
      if (statusBadge) statusBadge.textContent = 'LIVE NOW • JOIN US AT ' + (cfg.location?.name || 'THE FORGE').toUpperCase();
      return;
    }

    if (timerBox) timerBox.style.display = '';
    if (inProgressBox) inProgressBox.classList.remove('is-visible');

    const diffMs = Math.max(0, startMs - nowMs);
    const totalSecs = Math.floor(diffMs / 1000);
    const days = Math.floor(totalSecs / 86400);
    const hours = Math.floor((totalSecs % 86400) / 3600);
    const mins = Math.floor((totalSecs % 3600) / 60);
    const secs = totalSecs % 60;

    if ($('days')) $('days').textContent = String(days).padStart(2, '0');
    if ($('hours')) $('hours').textContent = String(hours).padStart(2, '0');
    if ($('minutes')) $('minutes').textContent = String(mins).padStart(2, '0');
    if ($('seconds')) $('seconds').textContent = String(secs).padStart(2, '0');

    if (statusBadge) {
      if (days === 0) {
        statusBadge.textContent = 'MEETING TONIGHT • 6:00 PM – 8:00 PM';
      } else if (days <= 6) {
        statusBadge.textContent = 'MEETING THIS WEEK • ' + (cfg.schedule?.cadenceLabel || '3rd Thursday • 6:00 PM');
      } else {
        statusBadge.textContent = cfg.schedule?.cadenceLabel || 'Every 3rd Thursday • 6:00 PM – 8:00 PM';
      }
    }
  }

  /* ---------- View Navigation (Home <-> Why a Men's Group) ---------- */

  function switchView(viewName, scrollTargetId = null, instant = false) {
    const targetView = viewName === 'why' ? 'why' : 'home';
    const homeEl = $('view-home');
    const whyEl = $('view-why');

    if (homeEl) homeEl.classList.toggle('is-active', targetView === 'home');
    if (whyEl) whyEl.classList.toggle('is-active', targetView === 'why');

    document.querySelectorAll('[data-nav-view]').forEach((btn) => {
      const isMatch = btn.getAttribute('data-nav-view') === targetView;
      if (btn.classList.contains('nav-pill') || btn.classList.contains('bottom-tab')) {
        btn.classList.toggle('is-active', isMatch);
        if (isMatch) {
          btn.setAttribute('aria-current', 'page');
        } else {
          btn.removeAttribute('aria-current');
        }
      }
    });

    // Update URL hash without jarring jump
    const desiredHash = scrollTargetId
      ? `#${scrollTargetId}`
      : targetView === 'why'
        ? '#why-a-mens-group'
        : '#home';
    if (window.location.hash !== desiredHash) {
      history.replaceState(null, '', desiredHash);
    }

    const behavior = instant ? 'auto' : 'smooth';
    if (scrollTargetId && $(scrollTargetId)) {
      $(scrollTargetId).scrollIntoView({ behavior, block: 'start' });
    } else if (!instant) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  function syncViewFromHash(instant = false) {
    const h = (window.location.hash || '').toLowerCase();
    if (h === '#why' || h === '#why-a-mens-group') {
      switchView('why', null, instant);
    } else if (h === '#location' || h === '#action-cards') {
      switchView('home', h.slice(1), instant);
    } else {
      switchView('home', null, instant);
    }
  }

  /* ---------- Offline & Map Fallback Detection ---------- */

  function updateOnlineStatus() {
    const online = navigator.onLine !== false;
    const banner = $('offline-banner');
    const fallback = $('map-offline-fallback');
    const iframe = $('location-map-iframe');

    if (banner) banner.classList.toggle('is-visible', !online);
    if (fallback) fallback.classList.toggle('is-visible', !online);
    if (iframe) iframe.style.visibility = online ? 'visible' : 'hidden';
  }

  /* ---------- PWA Install & Share Modal ---------- */

  function isStandaloneMode() {
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      window.navigator.standalone === true
    );
  }

  function isIosSafari() {
    const ua = window.navigator.userAgent || '';
    return /iphone|ipad|ipod/i.test(ua) && !/crios|fxios|edgios/i.test(ua);
  }

  function refreshInstallUi() {
    const nativeBtn = $('native-install-btn');
    const installedBadge = $('already-installed-badge');
    const iosGuide = $('ios-install-guide');
    const genericGuide = $('generic-install-guide');
    const headerLabel = $('header-install-label');

    const installed = isStandaloneMode();
    if (headerLabel) headerLabel.textContent = installed ? 'Share App' : 'Phone App';

    if (installed) {
      if (nativeBtn) nativeBtn.hidden = true;
      if (installedBadge) installedBadge.hidden = false;
      if (iosGuide) iosGuide.hidden = true;
      if (genericGuide) genericGuide.hidden = true;
      return;
    }

    if (installedBadge) installedBadge.hidden = true;

    if (state.deferredInstallPrompt) {
      if (nativeBtn) nativeBtn.hidden = false;
      if (iosGuide) iosGuide.hidden = true;
      if (genericGuide) genericGuide.hidden = true;
    } else if (isIosSafari()) {
      if (nativeBtn) nativeBtn.hidden = true;
      if (iosGuide) iosGuide.hidden = false;
      if (genericGuide) genericGuide.hidden = true;
    } else {
      if (nativeBtn) nativeBtn.hidden = true;
      if (iosGuide) iosGuide.hidden = true;
      if (genericGuide) genericGuide.hidden = false;
    }
  }

  function openModal() {
    const modal = $('app-modal');
    if (!modal) return;
    refreshInstallUi();
    modal.hidden = false;
    modal.classList.add('is-open');
    document.body.style.overflow = 'hidden';
  }

  function closeModal() {
    const modal = $('app-modal');
    if (!modal) return;
    modal.classList.remove('is-open');
    modal.hidden = true;
    document.body.style.overflow = '';
  }

  async function copyText(text, successMsg) {
    try {
      await navigator.clipboard.writeText(text);
      showToast(successMsg);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      showToast(successMsg);
    }
  }

  async function shareAppInvite() {
    const cfg = state.config;
    const url = cfg.site?.shareUrl || window.location.href;
    const loc = cfg.location || DEFAULT_CONFIG.location;
    const when = state.nextMeeting ? state.nextMeeting.shortDate : '3rd Thursday at 6:00 PM';
    const text = `Join us at Cast Iron Men's Meeting!\n${when}\n${loc.name} — ${getFullAddress(loc)}`;

    if (navigator.share) {
      try {
        await navigator.share({
          title: "Cast Iron Men's Meeting",
          text,
          url
        });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }
    await copyText(`${text}\n${url}`, 'Invite details copied to clipboard');
  }

  /* ---------- Load Live Monthly Config ---------- */

  async function loadMeetingConfig() {
    // Render built-in defaults right away so there is zero blank state
    renderConfig(DEFAULT_CONFIG);

    try {
      const res = await fetch(`./data/meeting.json?v=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const liveCfg = await res.json();
      if (liveCfg && liveCfg.location) {
        renderConfig(liveCfg);
      }
    } catch {
      // Offline or file:// preview — cached/default config stays smoothly active
    }
  }

  /* ---------- Service Worker Registration ---------- */

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    if (window.location.protocol !== 'https:' && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1') {
      return;
    }
    navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {
      // Non-fatal in private browsing or restricted previews
    });
  }

  /* ---------- Initialization & Event Listeners ---------- */

  function init() {
    // View navigation bindings
    document.querySelectorAll('[data-nav-view]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.preventDefault();
        switchView(el.getAttribute('data-nav-view'));
      });
    });

    if ($('hero-location-btn')) {
      $('hero-location-btn').addEventListener('click', (e) => {
        e.preventDefault();
        switchView('home', 'location');
      });
    }

    // Copy address & .ics calendar download
    if ($('copy-address-btn')) {
      $('copy-address-btn').addEventListener('click', () => {
        const loc = state.config.location || DEFAULT_CONFIG.location;
        copyText(`${loc.name}, ${getFullAddress(loc)}`, 'Church address copied to clipboard');
      });
    }

    if ($('ics-download-btn')) {
      $('ics-download-btn').addEventListener('click', () => {
        const meeting = state.nextMeeting || computeNextMeeting(state.config.schedule || DEFAULT_CONFIG.schedule);
        downloadIcsFile(state.config, meeting);
      });
    }

    // Modal triggers
    ['open-install-btn', 'mobile-app-tab'].forEach((id) => {
      if ($(id)) $(id).addEventListener('click', openModal);
    });
    if ($('close-modal-btn')) $('close-modal-btn').addEventListener('click', closeModal);
    if ($('app-modal')) {
      $('app-modal').addEventListener('click', (e) => {
        if (e.target === $('app-modal')) closeModal();
      });
    }
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeModal();
    });

    // Share & Copy App URL
    if ($('share-app-btn')) $('share-app-btn').addEventListener('click', shareAppInvite);
    if ($('copy-link-btn')) {
      $('copy-link-btn').addEventListener('click', () => {
        const url = state.config.site?.shareUrl || window.location.href;
        copyText(url, 'App link copied to clipboard');
      });
    }

    // Native PWA Install Prompt
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      state.deferredInstallPrompt = e;
      refreshInstallUi();
    });

    if ($('native-install-btn')) {
      $('native-install-btn').addEventListener('click', async () => {
        if (!state.deferredInstallPrompt) return;
        state.deferredInstallPrompt.prompt();
        const choice = await state.deferredInstallPrompt.userChoice;
        state.deferredInstallPrompt = null;
        refreshInstallUi();
        if (choice && choice.outcome === 'accepted') {
          showToast('Cast Iron installed on your device!');
          closeModal();
        }
      });
    }

    window.addEventListener('appinstalled', () => {
      state.deferredInstallPrompt = null;
      refreshInstallUi();
      showToast('Cast Iron added to your home screen!');
    });

    // Online / offline status
    window.addEventListener('online', () => {
      updateOnlineStatus();
      loadMeetingConfig();
    });
    window.addEventListener('offline', updateOnlineStatus);
    window.addEventListener('hashchange', () => syncViewFromHash(false));

    // Boot
    updateOnlineStatus();
    refreshInstallUi();
    syncViewFromHash(true);
    loadMeetingConfig();
    registerServiceWorker();

    // Live 1-second forge countdown ticker
    state.countdownTimerId = setInterval(tickCountdown, 1000);
  }

  document.addEventListener('DOMContentLoaded', init);
})();

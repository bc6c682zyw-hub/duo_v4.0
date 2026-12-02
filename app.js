/* Duo V4 — offline-first family language practice. All study content comes from local packs. */
(() => {
  'use strict';

  const $ = (selector, root) => (root || document).querySelector(selector);
  const esc = value => String(value == null ? '' : value).replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const STORAGE = 'duoV4_local_v1';
  const LANGS = {
    arz:{voice:'ar-EG',flag:'🇪🇬'}, arb:{voice:'ar-SA',flag:'🇸🇦'},
    ru:{voice:'ru-RU',flag:'🇷🇺'}, en:{voice:'en-GB',flag:'🇬🇧'},
    tg:{voice:'tg-TJ',flag:'🇹🇯'}, uz:{voice:'uz-UZ',flag:'🇺🇿'}
  };
  const LANGUAGE_ORDER = ['arz','arb','ru','en','tg','uz'];
  const UI_COPY = window.DUO_UI_COPY || {};
  const LANGUAGE_NAMES = window.DUO_LANGUAGE_NAMES || {};
  const shuffle = values => {
    const result = values.slice();
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  };
  const seededShuffle = (values, seed) => {
    const result = values.slice();
    let x = (seed >>> 0) || 1;
    const random = () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return (x >>> 0) / 4294967296; };
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  };
  const normalizeText = value => String(value || '').toLocaleLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '').replace(/[.,;:!?؟،؛()]/g, '').replace(/\s+/g, ' ').trim();

  let DATA = [];
  let itemById = new Map();
  let state = null;
  let page = 'home';
  let session = null;
  let matchSession = null;
  let lastErrors = [];
  let toastTimer = null;
  let voices = [];
  let cacheBusy = false;
  let cacheDone = false;
  let cacheError = false;
  let cacheLoaded = 0;
  let cacheTotal = 0;

  function t(key) {
    const lang = state && state.settings ? state.settings.uiLang : 'en';
    const table = UI_COPY[lang] || UI_COPY.en || {};
    return table[key] || (UI_COPY.en && UI_COPY.en[key]) || key;
  }
  function languageName(code) {
    const names = LANGUAGE_NAMES[state.settings.uiLang] || LANGUAGE_NAMES.en || {};
    return names[code] || code;
  }
  function pairLabel() { return languageName(state.settings.source) + ' → ' + languageName(state.settings.target); }
  function languageClass(code) { return code === 'arz' || code === 'arb' ? 'arabic' : ''; }
  function displayText(item, code) { return item && item[code] ? String(item[code]) : ''; }
  function sourceText(item) { return displayText(item, state.settings.source); }
  function targetText(item) { return displayText(item, state.settings.target); }
  function hasPair(item) { return !!(sourceText(item) && targetText(item)); }
  function pairPool() { return DATA.filter(hasPair); }
  function sessionTitle(active) {
    if (!active) return '';
    const titleKeys = {quiz:'quizTitle',dict:'quickTitle',picture:'picturesTitle',listen:'listeningTitle',errors:'mistakesTitle'};
    let title = t(titleKeys[active.kind] || 'quizTitle');
    if (active.deckNumber) title += ' · ' + t('variant') + ' ' + active.deckNumber;
    if (active.kind === 'listen') title = t('listeningTitle');
    return title;
  }
  function normalizeState(saved) {
    saved = saved || {};
    const settings = Object.assign({source:'arz',target:'ru',answerStyle:'translation',rate:0.70,uiLang:'en',theme:'light'}, saved.settings || {});
    if (!LANGS[settings.source]) settings.source = 'arz';
    if (!LANGS[settings.target] || settings.target === settings.source) settings.target = settings.source === 'ru' ? 'arz' : 'ru';
    if (!UI_COPY[settings.uiLang]) settings.uiLang = 'en';
    if (!['translation','picture','both'].includes(settings.answerStyle)) settings.answerStyle = 'translation';
    if (!['light','dark'].includes(settings.theme)) settings.theme = 'light';
    settings.rate = Math.min(1, Math.max(0.55, Number(settings.rate) || 0.70));
    return {
      version:4, userName:String(saved.userName || '').slice(0,32),
      items:saved.items && typeof saved.items === 'object' ? saved.items : {},
      answered:Number(saved.answered) || 0, correct:Number(saved.correct) || 0,
      matchCorrect:Number(saved.matchCorrect) || 0, listeningCorrect:Number(saved.listeningCorrect) || 0,
      settings, lastRound:saved.lastRound || null
    };
  }
  function loadState() {
    try {
      const current = JSON.parse(localStorage.getItem(STORAGE) || 'null');
      if (current) return normalizeState(current);
    } catch (_) {}
    /* Keep the learner's local name and preferences from V3; card IDs have changed, so old scores are not attached to new words. */
    try {
      const old = JSON.parse(localStorage.getItem('duoV3_local_v1') || 'null');
      if (old) return normalizeState({userName:old.userName,settings:Object.assign({},old.settings || {},{uiLang:'en'})});
    } catch (_) {}
    return normalizeState({});
  }
  function save() {
    try { localStorage.setItem(STORAGE, JSON.stringify(state)); }
    catch (_) { toast('Progress could not be saved in this browser.'); }
    updateStats();
  }
  function record(id, correct, kind) {
    if (!state.items[id]) state.items[id] = {c:0,w:0,streak:0,learned:false};
    const row = state.items[id];
    state.answered++;
    if (correct) {
      state.correct++; row.c++; row.streak++;
      if (row.streak >= 2) row.learned = true;
      if (kind === 'match') state.matchCorrect++;
      if (kind === 'listen') state.listeningCorrect++;
    } else { row.w++; row.streak = 0; row.learned = false; }
    save();
  }
  function recordFor(id) {
    return state.items[id] || {c:0,w:0,streak:0,learned:false};
  }
  function learnedCount() { return DATA.reduce((count,item) => count + (recordFor(item.id).learned ? 1 : 0), 0); }
  function errorItems() {
    return DATA.filter(item => recordFor(item.id).w > 0 && !recordFor(item.id).learned)
      .sort((a,b) => recordFor(b.id).w - recordFor(a.id).w || recordFor(a.id).c - recordFor(b.id).c);
  }
  function compatibleErrors() { return errorItems().filter(hasPair); }
  function itemImage(item, extraClass) {
    return '<img class="local-card-image ' + (extraClass || '') + '" src="' + esc(item.image) + '" alt="' + esc(item.en) + '" loading="lazy" decoding="async">';
  }
  function answerPicture(item, includeTranslation) {
    return '<span class="answer-picture">' + itemImage(item) + (includeTranslation ? '<span class="option-text ' + languageClass(state.settings.target) + '" data-keep-language>' + esc(targetText(item)) + '</span>' : '') + '</span>';
  }
  function selectedAnswer(item) {
    if (state.settings.answerStyle === 'picture') return answerPicture(item, false);
    if (state.settings.answerStyle === 'both') return answerPicture(item, true);
    return '<span class="option-text ' + languageClass(state.settings.target) + '" data-keep-language>' + esc(targetText(item)) + '</span>';
  }
  function translatedWordCard(item, showImage) {
    return '<article class="word-card">' + (showImage ? itemImage(item) : '') +
      '<button class="word-source ' + languageClass(state.settings.source) + '" data-speak-id="' + esc(item.id) + '" data-speak-lang="' + esc(state.settings.source) + '">' + esc(sourceText(item)) + ' 🔊</button>' +
      '<b class="word-target ' + languageClass(state.settings.target) + '" data-keep-language>' + esc(targetText(item)) + '</b>' +
      '<small>' + esc(languageName(state.settings.source)) + ' → ' + esc(languageName(state.settings.target)) + '</small></article>';
  }

  function setInterfaceLanguage(code) {
    if (!UI_COPY[code]) return;
    state.settings.uiLang = code;
    applyStaticUi();
    fillControls();
    render();
    save();
  }
  function applyStaticUi() {
    const lang = state.settings.uiLang;
    const arabic = lang === 'arz' || lang === 'arb';
    document.documentElement.lang = arabic ? 'ar' : lang;
    document.documentElement.dir = arabic ? 'rtl' : 'ltr';
    document.body.classList.toggle('ui-arabic', arabic);
    document.body.classList.toggle('theme-dark', state.settings.theme === 'dark');
    document.querySelectorAll('[data-ui]').forEach(node => { node.textContent = t(node.dataset.ui); });
    document.querySelectorAll('[data-ui-language]').forEach(button => {
      const active = button.dataset.uiLanguage === lang;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
      const localeName = languageName(button.dataset.uiLanguage);
      button.title = localeName; button.setAttribute('aria-label', localeName);
    });
    const tagline = $('#brandTagline');
    if (tagline) tagline.textContent = t('family');
    const theme = $('#themeToggle');
    if (theme) {
      theme.textContent = state.settings.theme === 'dark' ? '☀' : '☾';
      theme.title = t(state.settings.theme === 'dark' ? 'themeLight' : 'themeDark');
      theme.setAttribute('aria-label', theme.title);
    }
    const repeat = $('#audioRepeat');
    if (repeat) { repeat.title = t('repeat'); repeat.setAttribute('aria-label', t('repeat')); }
    const welcome = $('#welcomeOverlay');
    const nameInput = $('#userNameInput');
    if (welcome && nameInput) {
      welcome.classList.toggle('hide', !!state.userName);
      nameInput.placeholder = t('yourName');
      nameInput.setAttribute('aria-label', t('yourName'));
    }
    const welcomeTitle = $('#welcomeTitle'), welcomeText = $('#welcomeText'), submit = $('#welcomeSubmit');
    if (welcomeTitle) welcomeTitle.textContent = t('yourName');
    if (welcomeText) welcomeText.textContent = t('privacy');
    if (submit) submit.textContent = t('save');
    setConnection();
    updateCacheUi();
    document.title = 'Duo V4 · ' + t('family');
  }
  function showToast(message) {
    const node = $('#toast');
    if (!node) return;
    node.textContent = message;
    node.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => node.classList.remove('show'), 2600);
  }
  function toast(message) { showToast(message); }
  function setConnection() {
    const badge = $('#connectionState'), label = $('#connectionLabel');
    if (!badge || !label) return;
    const online = navigator.onLine;
    badge.classList.toggle('online', online);
    label.textContent = t(online ? 'online' : 'offline');
  }
  function fillControls() {
    const from = $('#sourceLanguage'), to = $('#targetLanguage');
    if (!from || !to) return;
    from.innerHTML = LANGUAGE_ORDER.map(code => '<option value="' + code + '">' + esc(languageName(code)) + '</option>').join('');
    to.innerHTML = LANGUAGE_ORDER.map(code => '<option value="' + code + '">' + esc(languageName(code)) + '</option>').join('');
    const style = $('#answerStyle');
    style.options[0].text = t('translation'); style.options[1].text = t('pictures'); style.options[2].text = t('both');
    from.value = state.settings.source; to.value = state.settings.target; style.value = state.settings.answerStyle;
    $('#speechRate').value = String(state.settings.rate);
    applyStaticUi();
    updateStats();
  }
  function updateStats() {
    if (!state || !DATA.length) return;
    const pool = pairPool();
    const note = $('#pairNote');
    if (note) note.textContent = t('available') + ': ' + pool.length + ' ' + t('cardsInPair') +
      ' · ' + pairLabel() + ' · ' + t('answerModeNote');
    const rate = $('#rateLabel');
    if (rate) rate.textContent = Number(state.settings.rate).toFixed(2) + '×';
  }
  function setPage(next) {
    page = next;
    render();
    document.querySelectorAll('#bottomNav button').forEach(button => button.classList.toggle('active', button.dataset.page === navTarget(next)));
    if (window.scrollTo) window.scrollTo({top:0,behavior:'smooth'});
  }
  function navTarget(current) {
    if (current === 'session') return session && ['dict','picture'].includes(session.kind) ? 'dictSetup' : 'quizSetup';
    if (current === 'match') return 'matchSetup';
    if (current === 'errors' || current === 'stats' || current === 'sources') return 'more';
    if (current === 'listenSetup') return 'quizSetup';
    return current;
  }
  function statsMarkup() {
    const pool = pairPool();
    const accuracy = state.answered ? Math.round(state.correct / state.answered * 100) : 0;
    return '<div class="stat-strip"><div class="stat"><b>' + pool.length + '</b><span>' + t('cardsInPair') + '</span></div>' +
      '<div class="stat"><b>' + learnedCount() + '</b><span>' + t('learned') + '</span></div>' +
      '<div class="stat"><b>' + accuracy + '%</b><span>' + t('accuracy') + '</span></div></div>';
  }
  function modeCard(icon, title, detail, pageName) {
    return '<button class="mode-card" data-open="' + pageName + '"><span class="mode-icon">' + icon +
      '</span><strong>' + title + '</strong><small>' + detail + '</small></button>';
  }
  function offlineSection() {
    return '<section class="offline-card"><div><b>' + t('offlineCacheStatus') + '</b><p id="offlineCacheDetails">' + cacheMessage() +
      '</p></div><button class="btn secondary" type="button" data-cache-images>' + t('cacheButton') + '</button>' +
      '<div class="offline-cache-track wide"><i id="offlineCacheBarBottom"></i></div></section>';
  }
  function renderHome() {
    const errors = errorItems().length;
    const accuracy = state.answered ? Math.round(state.correct / state.answered * 100) : 0;
    return '<section class="home-hero"><h1>' + t('learnAtPace') + '</h1><p>' + esc(pairLabel()) + ' · ' + t('pairHelp') + '</p>' +
      (state.userName ? '<div class="home-user">' + t('welcome') + ', ' + esc(state.userName) + '</div>' : '') +
      '<div class="stat-strip"><div class="stat"><b>' + pairPool().length + '</b><span>' + t('cardsInPair') + '</span></div>' +
      '<div class="stat"><b>' + learnedCount() + '</b><span>' + t('learned') + '</span></div>' +
      '<div class="stat"><b>' + accuracy + '%</b><span>' + t('accuracy') + '</span></div></div></section>' +
      '<div class="section-head"><h2>' + t('chooseActivity') + '</h2></div><div class="mode-grid">' +
      modeCard('🎧', t('quiz'), t('quizDescription'), 'quizSetup') +
      modeCard('⚡', t('quick'), t('quickDescription'), 'dictSetup') +
      modeCard('🖼️', t('pictureDictionary'), t('pictureDescription'), 'pictureSetup') +
      modeCard('🔊', t('listening'), t('listeningDescription'), 'listenSetup') +
      modeCard('🧩', t('matching'), t('matchingDescription'), 'matchSetup') +
      modeCard('📝', t('errors') + ' · ' + errors, t('errorsDescription'), 'errors') +
      modeCard('📈', t('progress'), t('progressDescription'), 'stats') + '</div>' +
      '<div class="note-box" style="margin-top:12px"><b>' + t('available') + ': ' + DATA.length + ' ' + t('loaded') + '.</b> ' + t('allTranslations') + '</div>' +
      offlineSection() +
      '<div class="home-links"><a class="telegram-link" href="https://t.me/duov3" target="_blank" rel="noopener">' + t('contact') + ' · t.me/duov3</a></div>' +
      '<div class="home-credit">' + t('special') + ' · <button type="button" class="link-button" data-edit-name>' + t('changeName') + '</button></div>';
  }
  function makeQuizDeck(pool, count, index) {
    if (!pool.length) return [];
    const ordered = seededShuffle(pool.slice().sort((a,b) => a.id.localeCompare(b.id)), 82453 + index * 997);
    const start = (Math.max(0, index - 1) * count) % ordered.length;
    return Array.from({length:Math.min(count,ordered.length)}, (_,i) => ordered[(start + i) % ordered.length]);
  }
  function makeQuickDecks() {
    const pool = pairPool().slice().sort((a,b) => a.id.localeCompare(b.id));
    if (!pool.length) return [];
    const decks = [];
    const firstTen = seededShuffle(pool, 82453);
    for (let i = 0; i < 10; i++) decks.push(firstTen.slice(i * 100, (i + 1) * 100));
    for (let i = 10; i < 40; i++) {
      const sample = seededShuffle(pool, 91973 + i * 101).slice(0, Math.min(100, pool.length));
      decks.push(sample);
    }
    return decks;
  }
  function renderQuizSetup() {
    const pool = pairPool();
    if (!pool.length) return emptyMarkup(t('noCards'), t('chooseLanguages'));
    return '<section class="setup-card"><h2>' + t('quizSetup') + '</h2><p>' + esc(pairLabel()) + ' · ' + t('quizDescription') + '.</p>' +
      '<div class="deck-list">' + Array.from({length:40}, (_,i) => '<button class="deck-button" data-start-quiz="' + i + '"><b>' + t('variant') + ' ' + (i+1) +
      '</b><small>' + Math.min(50,pool.length) + ' ' + t('questions') + '</small></button>').join('') + '</div>' +
      '<button class="btn secondary full" data-random-quiz="1" style="margin-top:10px">' + t('random50') + '</button></section>';
  }
  function renderDictionarySetup(isPicture) {
    const pool = pairPool(), decks = makeQuickDecks();
    if (!pool.length) return emptyMarkup(t('noCards'), t('chooseLanguages'));
    const title = isPicture ? t('pictureSetup') : t('dictionarySetup');
    const kind = isPicture ? 'picture' : 'dict';
    return '<section class="setup-card"><h2>' + title + '</h2><p>' + esc(pairLabel()) + ' · ' + (isPicture ? t('pictureDescription') : t('quickDescription')) + '</p>' +
      '<div class="hint">' + t('dictionaryCount') + ': <b>' + pool.length + ' ' + t('distinctCards') + '</b>. ' + t('chooseDeck') +
      '<br>' + t('repeatedNote') + '</div><div class="deck-list" style="margin-top:11px">' +
      decks.map((items,i) => '<button class="deck-button" data-start-' + kind + '="' + i + '"><b>' + t('variant') + ' ' + (i+1) + '</b><small>' +
        items.length + ' ' + t('cards') + (i >= 10 ? ' · ' + t('review') : '') + '</small></button>').join('') + '</div></section>';
  }
  function renderListenSetup() {
    return '<section class="setup-card"><h2>' + t('listening') + '</h2><p>' + t('listenFirst') + ': <b>' + esc(languageName(state.settings.source)) +
      '</b>. ' + t('correct') + '</p><div class="hint">' + t('dictionaryCount') + ': ' + pairPool().length + '</div>' +
      '<button class="btn full" data-start-listen="1" style="margin-top:14px">' + t('startListening') + '</button>' +
      '<button class="btn secondary full" data-listen-errors="1" style="margin-top:8px">' + t('listenMistakes') + '</button></section>';
  }
  function renderMatchSetup() {
    return '<section class="setup-card"><h2>' + t('matching') + '</h2><p>' + t('matchingDescription') + ' ' + t('chooseLeft') + '</p>' +
      '<div class="hint">' + esc(pairLabel()) + ' · ' + t('answerStyle') + ': ' + esc(t(state.settings.answerStyle === 'picture' ? 'pictures' : state.settings.answerStyle)) + '.</div>' +
      '<button class="btn full" data-start-match="1" style="margin-top:14px">' + t('startMatching') + '</button>' +
      '<button class="btn secondary full" data-match-errors="1" style="margin-top:8px">' + t('startErrorsMatching') + '</button></section>';
  }
  function emptyMarkup(title, message) {
    return '<div class="empty"><b>' + esc(title) + '</b>' + esc(message) + '</div>';
  }
  function choicesFor(item, count) {
    const pool = shuffle(pairPool().filter(candidate => candidate.id !== item.id));
    const seen = new Set([normalizeText(targetText(item))]), result = [];
    for (const candidate of pool) {
      const key = normalizeText(targetText(candidate));
      if (!key || seen.has(key)) continue;
      seen.add(key); result.push(candidate);
      if (result.length >= count - 1) break;
    }
    return shuffle([item].concat(result));
  }
  function promptMarkup(item) {
    const lang = state.settings.source;
    return '<button class="question-box" type="button" data-repeat="1"><span class="question-label">' + esc(languageName(lang)) + ' · ' +
      t('pronunciationHint') + '</span><span class="question-main ' + languageClass(lang) + '" data-keep-language>' + esc(sourceText(item)) +
      '</span><span class="listen-tip">' + t('listenFirst') + '</span></button>';
  }
  function imageInReveal(item, active) {
    const showImage = active.kind === 'picture' || state.settings.answerStyle !== 'translation';
    const showTranslation = active.kind === 'picture' || state.settings.answerStyle !== 'picture';
    return '<div class="answer-reveal good">' + (showImage ? itemImage(item) : '') +
      (showTranslation ? '<b class="word-target ' + languageClass(state.settings.target) + '" data-keep-language>' + esc(targetText(item)) + '</b>' : '') +
      '<small>' + esc(languageName(state.settings.target)) + '</small></div>';
  }
  function errorDetails(item) {
    return '<div class="error-box"><h3>✕ ' + t('errors') + '</h3>' +
      '<div class="error-parts"><div class="error-part"><small>' + esc(languageName(state.settings.source)) + '</small>' +
      '<span class="error-source ' + languageClass(state.settings.source) + '" data-keep-language data-speak-id="' + esc(item.id) + '" data-speak-lang="' + esc(state.settings.source) + '">' + esc(sourceText(item)) + ' 🔊</span></div>' +
      '<div class="error-part"><small>' + esc(languageName(state.settings.target)) + '</small><span class="error-target ' + languageClass(state.settings.target) + '" data-keep-language>' +
      esc(targetText(item)) + '</span></div></div></div>';
  }
  function renderSession() {
    if (!session) return emptyMarkup(t('sessionDone'), t('home'));
    const item = session.items[session.pos];
    if (!item) return renderResult();
    const total = session.items.length, percent = Math.round((session.pos / total) * 100);
    const selected = session.selected;
    if (session.kind === 'dict' || session.kind === 'picture') {
      return '<section class="quiz-card dictionary-card"><div class="quiz-top"><span>' + esc(sessionTitle(session)) + ' · ' +
        (session.pos+1) + ' / ' + total + '</span><span class="progress-track"><i style="width:' + percent + '%"></i></span></div>' +
        promptMarkup(item) + '<div class="answer-title">' + (selected == null ? t('revealHint') : t('answer')) + '</div>' +
        (selected != null ? imageInReveal(item, session) : '') +
        '<div class="question-actions"><button class="btn ' + (selected != null ? 'revealed-button' : '') + '" data-reveal-answer="1" ' +
        (selected != null ? 'disabled' : '') + '>' + (selected != null ? '✓ ' + t('answer') : t('showAnswer')) + '</button>' +
        '<button class="btn secondary" data-repeat="1">🔊 ' + t('repeat') + '</button></div></section>';
    }
    const choices = session.currentChoices || (session.currentChoices = choicesFor(item, 4));
    let feedback = '';
    if (selected != null) {
      if (session.lastCorrect) feedback = '<div class="feedback good">' + t('correct') + '</div>';
      else feedback = '<div class="feedback bad">' + t('wrong') + '</div>' + errorDetails(item);
    }
    const choiceMarkup = choices.map(option => {
      let status = '';
      if (selected != null) {
        if (option.id === selected) status = session.lastCorrect ? 'correct' : 'wrong';
        else if (!session.lastCorrect && option.id === item.id) status = 'correct';
        else status = 'muted';
      }
      const picture = state.settings.answerStyle !== 'translation';
      return '<button type="button" class="choice ' + (picture ? 'picture-choice ' : '') +
        (languageClass(state.settings.target) ? 'answer-ar ' : '') + status + '" data-answer="' + esc(option.id) + '" ' +
        (selected != null ? 'disabled' : '') + '>' + selectedAnswer(option) + '</button>';
    }).join('');
    return '<section class="quiz-card"><div class="quiz-top"><span>' + esc(sessionTitle(session)) + ' · ' +
      (session.pos+1) + ' / ' + total + '</span><span class="progress-track"><i style="width:' + percent + '%"></i></span></div>' +
      promptMarkup(item) + '<div class="answer-title">' + t('chooseCorrect') + '</div><div class="choices">' + choiceMarkup + '</div>' +
      feedback + '<div class="question-actions"><button class="btn secondary" data-repeat="1">🔊 ' + t('repeat') + '</button>' +
      (selected != null && !session.lastCorrect ? '<button class="btn" data-next="1">' + t('next') + '</button>' : '') + '</div></section>';
  }
  function startSession(items, kind, deckNumber) {
    if (!items || !items.length) { toast(t('noCards')); return; }
    if (session && session.advanceTimer) clearTimeout(session.advanceTimer);
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    session = {items:items.slice(),kind:kind || 'quiz',deckNumber:deckNumber || 0,pos:0,good:0,bad:0,errors:[],selected:null,lastCorrect:false,currentChoices:null,advanceTimer:null};
    matchSession = null;
    page = 'session';
    render();
    speakCard(session.items[0]);
    window.scrollTo({top:0,behavior:'smooth'});
  }
  function handleAnswer(id) {
    if (!session || session.selected != null) return;
    const item = session.items[session.pos];
    const correct = id === item.id;
    session.selected = id;
    session.lastCorrect = correct;
    if (correct) { session.good++; record(item.id,true,session.kind); }
    else { session.bad++; session.errors.push(item.id); record(item.id,false,session.kind); }
    render();
    if (correct) session.advanceTimer = setTimeout(advanceSession, 420);
  }
  function revealAnswer() {
    if (!session || session.selected != null || !['dict','picture'].includes(session.kind)) return;
    const item = session.items[session.pos];
    session.selected = item.id; session.lastCorrect = true; session.good++;
    record(item.id,true,session.kind);
    render();
    session.advanceTimer = setTimeout(advanceSession, 850);
  }
  function advanceSession() {
    if (!session) return;
    clearTimeout(session.advanceTimer);
    if (session.pos + 1 >= session.items.length) { finishSession(); return; }
    session.pos++; session.selected = null; session.lastCorrect = false; session.currentChoices = null;
    render();
    speakCard(session.items[session.pos]);
    window.scrollTo({top:0,behavior:'smooth'});
  }
  function finishSession() {
    if (!session) return;
    lastErrors = Array.from(new Set(session.errors));
    state.lastRound = {
      good:session.good,bad:session.bad,total:session.good + session.bad,
      kind:session.kind,deckNumber:session.deckNumber,errors:lastErrors.slice()
    };
    session = null; matchSession = null; save(); setPage('result');
  }
  function renderResult() {
    const result = state.lastRound || {good:0,bad:0,total:0,errors:[]};
    const percent = result.total ? Math.round(result.good / result.total * 100) : 0;
    const items = (result.errors || []).map(id => itemById.get(id)).filter(Boolean);
    return '<section class="result-card"><div class="result-score">' + percent + '%</div><h2>' + t('sessionDone') + '</h2>' +
      '<div class="result-stats"><div><b>' + result.good + '</b><small>' + t('correctAnswers') + '</small></div>' +
      '<div><b>' + result.bad + '</b><small>' + t('mistakes') + '</small></div><div><b>' + learnedCount() + '</b><small>' + t('learned') + '</small></div></div>' +
      '<div class="btn-row"><button class="btn" data-open="home">' + t('home') + '</button>' +
      '<button class="btn secondary" data-repeat-errors="1" ' + (items.length ? '' : 'disabled') + '>' + t('repeatMistakes') + '</button></div></section>' +
      (items.length ? '<div class="section-head"><h2>' + t('mistakes') + '</h2></div><div class="card-list">' + items.map(item => translatedWordCard(item,state.settings.answerStyle !== 'translation')).join('') + '</div>' :
        '<div class="hint" style="margin-top:12px">' + t('noMistakesRound') + '</div>');
  }
  function renderErrors() {
    const errors = compatibleErrors();
    if (!errors.length) return '<div class="section-head"><h2>' + t('errors') + '</h2></div>' + emptyMarkup(t('noMistakes'), t('mistakesHelp'));
    return '<div class="section-head"><h2>' + t('errors') + '</h2><span class="counter-chip">' + errors.length + ' ' + t('cards') + '</span></div>' +
      '<div class="btn-row"><button class="btn" data-error-mode="quiz">' + t('quizMistakes') + '</button><button class="btn secondary" data-error-mode="listen">' +
      t('listenMistakes') + '</button></div><div class="card-list">' + errors.slice(0,150).map(item =>
        '<article class="error-row">' + itemImage(item) + '<div class="error-main"><button class="error-prompt ' + languageClass(state.settings.source) +
        '" data-keep-language data-speak-id="' + esc(item.id) + '" data-speak-lang="' + esc(state.settings.source) + '">' + esc(sourceText(item)) + ' 🔊</button>' +
        '<div class="error-translation ' + languageClass(state.settings.target) + '" data-keep-language>' + esc(targetText(item)) + '</div>' +
        '<div class="error-pron">' + esc(languageName(state.settings.source)) + ' → ' + esc(languageName(state.settings.target)) + '</div></div>' +
        '<span class="error-badge">' + esc(t('errors')) + ': ' + recordFor(item.id).w + '</span></article>').join('') + '</div>';
  }
  function renderStats() {
    const accuracy = state.answered ? Math.round(state.correct / state.answered * 100) : 0;
    const learned = DATA.filter(item => recordFor(item.id).learned);
    return '<div class="section-head"><h2>' + t('progress') + '</h2><span class="counter-chip">' + esc(pairLabel()) + '</span></div>' +
      '<section class="setup-card"><div class="stat-strip stat-strip-light"><div class="stat"><b>' + state.answered + '</b><span>' + t('answers') + '</span></div>' +
      '<div class="stat"><b>' + accuracy + '%</b><span>' + t('accuracyLabel') + '</span></div><div class="stat"><b>' + learned.length + '</b><span>' + t('learned') + '</span></div></div>' +
      '<p>' + t('localStorage') + '</p><p>' + t('learnedRule') + '</p></section><div class="section-head"><h2>' + t('learnedCards') + '</h2></div>' +
      (learned.length ? '<div class="card-list">' + learned.slice(0,100).map(item => translatedWordCard(item,state.settings.answerStyle !== 'translation')).join('') + '</div>' : emptyMarkup(t('learnedCards'),'—'));
  }
  function renderSources() {
    return '<section class="setup-card"><h2>' + t('sources') + '</h2><p>' + t('sourceNote') + '</p>' +
      '<p>' + t('allTranslations') + '</p><p>' + t('speechNote') + '</p><p><a href="./content/SOURCES_AND_REUSE.md" target="_blank" rel="noopener">' +
      t('openSource') + '</a></p></section>';
  }
  function renderMore() {
    return '<div class="section-head"><h2>' + t('more') + '</h2><p>' + esc(pairLabel()) + '</p></div>' +
      '<div class="more-grid"><button class="more-card" data-open="errors"><span>📝</span>' + t('errors') + '<small>' + errorItems().length + ' ' + t('cards') + '</small></button>' +
      '<button class="more-card" data-open="stats"><span>📈</span>' + t('progress') + '<small>' + state.answered + ' ' + t('answers') + '</small></button>' +
      '<button class="more-card" data-open="sources"><span>ⓘ</span>' + t('sources') + '<small>' + t('sourceNote') + '</small></button></div>' +
      offlineSection() + '<section class="setup-card"><h2>' + t('speechNote').split('.')[0] + '</h2><p>' + t('speechNote') + '</p>' +
      '<button class="btn secondary full" data-speech-test="1">' + t('repeat') + '</button></section>' +
      '<section class="setup-card"><h2>' + t('changeName') + '</h2><button class="btn secondary full" data-edit-name>' + t('changeName') + '</button>' +
      '<button class="btn warn full" data-clear-progress="1" style="margin-top:9px">' + t('resetProgress') + '</button></section>';
  }
  function renderSessionAndSpeakBatch() {
    render();
    if (!matchSession) return;
    const token = matchSession.speechToken = (matchSession.speechToken || 0) + 1;
    const ids = matchSession.left.slice();
    let index = 0;
    const next = () => {
      if (!matchSession || matchSession.speechToken !== token || index >= ids.length) return;
      const item = itemById.get(ids[index++]);
      speakCard(item,next);
    };
    next();
  }
  function matchAnswer(item) {
    if (state.settings.answerStyle === 'picture') return answerPicture(item,false);
    if (state.settings.answerStyle === 'both') return answerPicture(item,true);
    return '<span class="' + languageClass(state.settings.target) + '" data-keep-language>' + esc(targetText(item)) + '</span>';
  }
  function renderMatch() {
    if (!matchSession) return emptyMarkup(t('matching'), t('home'));
    const active = matchSession;
    const right = active.right.map(id => {
      const item = itemById.get(id);
      const status = active.rightMatched.has(id) ? 'good' : active.rightSelected === id ? 'selected' : '';
      return '<button type="button" class="match-tile ' + (languageClass(state.settings.target) ? 'answer-ar ' : '') + status +
        '" data-match-right="' + esc(id) + '" ' + (active.rightMatched.has(id) ? 'disabled' : '') + '>' + matchAnswer(item) + '</button>';
    }).join('');
    const left = active.left.map(id => {
      const item = itemById.get(id);
      const status = active.matched.has(id) ? 'good' : active.selected === id ? 'selected' : '';
      return '<button type="button" class="match-tile ' + (languageClass(state.settings.source) ? 'arabic ' : '') + status +
        '" data-match-left="' + esc(id) + '" ' + (active.matched.has(id) ? 'disabled' : '') + '>' +
        '<span data-keep-language>' + esc(sourceText(item)) + '</span></button>';
    }).join('');
    const feedback = active.lastResult ? '<div class="feedback ' + (active.lastResult === 'good' ? 'good' : 'bad') + '">' +
      t(active.lastResult === 'good' ? 'pairFound' : 'pairWrong') + '</div>' : '';
    return '<section class="quiz-card"><div class="quiz-top"><span>' + t('matching') + ' · ' + t('round') + ' ' + active.round + ' / 5 · ' +
      active.totalDone + ' ' + t('found') + ' / 25</span><span class="counter-chip">5 × 5</span></div><p class="tiny">' +
      t('chooseLeft') + '</p><div class="match-grid"><div class="match-col" id="matchLeft">' + left + '</div><div class="match-col" id="matchRight">' + right +
      '</div></div>' + feedback + '<div class="question-actions"><button class="btn secondary" data-repeat-match="1">🔊 ' + t('repeat') +
      '</button></div></section>';
  }
  function beginMatch(pool) {
    if (pool.length < 5) { toast(t('matchingNeedsFive')); return; }
    const chosen = shuffle(pool).slice(0,25);
    matchSession = {round:1,totalDone:0,totalWrong:0,groups:[],left:[],right:[],matched:new Set(),rightMatched:new Set(),selected:null,rightSelected:null,busy:false,lastResult:'',errors:[]};
    for (let i = 0; i < chosen.length; i += 5) matchSession.groups.push(chosen.slice(i,i+5).map(item => item.id));
    page = 'match';
    loadMatchGroup(true);
  }
  function loadMatchGroup(announce) {
    if (!matchSession) return;
    if (matchSession.round > 5) {
      lastErrors = Array.from(new Set(matchSession.errors));
      state.lastRound = {good:matchSession.totalDone,bad:matchSession.totalWrong,total:matchSession.totalDone+matchSession.totalWrong,kind:'match',errors:lastErrors.slice()};
      save(); matchSession = null; setPage('result'); return;
    }
    const ids = matchSession.groups[matchSession.round - 1] || [];
    matchSession.left = shuffle(ids); matchSession.right = shuffle(ids);
    matchSession.matched = new Set(); matchSession.rightMatched = new Set();
    matchSession.selected = null; matchSession.rightSelected = null; matchSession.busy = false; matchSession.lastResult = '';
    if (announce) renderSessionAndSpeakBatch(); else render();
  }
  function chooseMatchLeft(id) {
    if (!matchSession || matchSession.busy || matchSession.matched.has(id)) return;
    matchSession.selected = id; matchSession.lastResult = '';
    speakCard(itemById.get(id));
    render();
    if (matchSession.rightSelected != null) checkMatch();
  }
  function chooseMatchRight(id) {
    if (!matchSession || matchSession.busy || matchSession.rightMatched.has(id)) return;
    matchSession.rightSelected = id; render();
    if (matchSession.selected != null) checkMatch();
  }
  function checkMatch() {
    const active = matchSession;
    if (!active || active.busy || active.selected == null || active.rightSelected == null) return;
    const left = active.selected, right = active.rightSelected;
    active.busy = true;
    if (left === right) {
      active.matched.add(left); active.rightMatched.add(right); active.totalDone++; active.lastResult = 'good'; record(left,true,'match');
    } else {
      active.totalWrong++; active.errors.push(left); active.lastResult = 'bad'; record(left,false,'match');
    }
    render();
    setTimeout(() => {
      if (!matchSession) return;
      const live = matchSession;
      live.selected = null; live.rightSelected = null; live.busy = false;
      if (live.matched.size === 5) { live.round++; loadMatchGroup(live.round <= 5); }
      else { live.lastResult = ''; render(); }
    }, left === right ? 360 : 650);
  }
  function getVoice(lang) {
    if (!('speechSynthesis' in window)) return null;
    if (!voices.length) voices = window.speechSynthesis.getVoices() || [];
    const wanted = LANGS[lang].voice.toLowerCase();
    return voices.find(voice => voice.lang.toLowerCase() === wanted) ||
      voices.find(voice => voice.lang.toLowerCase().startsWith(wanted.split('-')[0])) || null;
  }
  function speakText(text, lang, done) {
    if (!text || !('speechSynthesis' in window)) { if (done) done(); return; }
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(String(text));
      const voice = getVoice(lang);
      utterance.lang = voice ? voice.lang : LANGS[lang].voice;
      if (voice) utterance.voice = voice;
      utterance.rate = Number(state.settings.rate) || 0.70;
      utterance.pitch = 1; utterance.volume = 1;
      utterance.onend = () => { if (done) done(); };
      utterance.onerror = () => { if (done) done(); };
      window.speechSynthesis.speak(utterance);
    } catch (_) { if (done) done(); }
  }
  function speakCard(item, done) { if (item) speakText(sourceText(item),state.settings.source,done); else if (done) done(); }
  function repeatCurrent() {
    if (page === 'match' && matchSession && matchSession.selected != null) speakCard(itemById.get(matchSession.selected));
    else if (session) speakCard(session.items[session.pos]);
    else if (page === 'match' && matchSession) renderSessionAndSpeakBatch();
    else if (page === 'more' && pairPool()[0]) speakCard(pairPool()[0]);
  }
  function handleSettingsChange() {
    const source = $('#sourceLanguage').value, target = $('#targetLanguage').value;
    if (source === target) { toast(t('languageMismatch')); fillControls(); return; }
    const changed = source !== state.settings.source || target !== state.settings.target ||
      $('#answerStyle').value !== state.settings.answerStyle;
    state.settings.source = source; state.settings.target = target; state.settings.answerStyle = $('#answerStyle').value;
    state.settings.rate = Number($('#speechRate').value) || 0.70;
    if (changed && (session || matchSession)) {
      if (session && session.advanceTimer) clearTimeout(session.advanceTimer);
      session = null; matchSession = null;
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
      page = 'home'; toast(t('changeSetting'));
    }
    save(); fillControls(); render();
  }
  function openErrorMode(mode) {
    const errors = compatibleErrors();
    if (!errors.length) { toast(t('noPairErrors')); return; }
    startSession(shuffle(errors).slice(0,50),mode === 'listen' ? 'listen' : 'errors',0);
  }
  function handleClick(event) {
    const target = event.target.closest('button,[data-speak-id]');
    if (!target) return;
    if (target.dataset.uiLanguage) { setInterfaceLanguage(target.dataset.uiLanguage); return; }
    if (target.dataset.page) { setPage(target.dataset.page); return; }
    if (target.dataset.open) { setPage(target.dataset.open); return; }
    if (target.dataset.startQuiz != null) {
      const index = Number(target.dataset.startQuiz);
      startSession(makeQuizDeck(pairPool(),50,index+1),'quiz',index+1); return;
    }
    if (target.dataset.randomQuiz) { startSession(shuffle(pairPool()).slice(0,50),'quiz',0); return; }
    if (target.dataset.startDict != null) {
      const index = Number(target.dataset.startDict); startSession(makeQuickDecks()[index] || [],'dict',index+1); return;
    }
    if (target.dataset.startPicture != null) {
      const index = Number(target.dataset.startPicture); startSession(makeQuickDecks()[index] || [],'picture',index+1); return;
    }
    if (target.dataset.startListen) { startSession(shuffle(pairPool()).slice(0,50),'listen',0); return; }
    if (target.dataset.listenErrors) { openErrorMode('listen'); return; }
    if (target.dataset.startMatch) { beginMatch(pairPool()); return; }
    if (target.dataset.matchErrors) {
      const errors = compatibleErrors();
      if (errors.length < 5) { toast(t('matchingNeedsFive')); return; }
      beginMatch(errors); return;
    }
    if (target.dataset.answer != null) { handleAnswer(target.dataset.answer); return; }
    if (target.dataset.revealAnswer) { revealAnswer(); return; }
    if (target.dataset.next) { advanceSession(); return; }
    if (target.dataset.repeat || target.id === 'audioRepeat') { repeatCurrent(); return; }
    if (target.dataset.matchLeft != null) { chooseMatchLeft(target.dataset.matchLeft); return; }
    if (target.dataset.matchRight != null) { chooseMatchRight(target.dataset.matchRight); return; }
    if (target.dataset.repeatMatch) { renderSessionAndSpeakBatch(); return; }
    if (target.dataset.errorMode) { openErrorMode(target.dataset.errorMode); return; }
    if (target.dataset.repeatErrors) {
      const errors = lastErrors.map(id => itemById.get(id)).filter(Boolean);
      if (errors.length) startSession(shuffle(errors).slice(0,50),'errors',0); return;
    }
    if (target.dataset.speechTest) { if (pairPool()[0]) speakCard(pairPool()[0]); return; }
    if (target.id === 'themeToggle') {
      state.settings.theme = state.settings.theme === 'dark' ? 'light' : 'dark';
      applyStaticUi(); save(); render(); return;
    }
    if (target.dataset.cacheImages != null) { requestOfflineCache(); return; }
    if (target.hasAttribute('data-edit-name')) {
      $('#welcomeOverlay').classList.remove('hide'); $('#userNameInput').value = state.userName || '';
      $('#userNameInput').focus(); return;
    }
    if (target.dataset.speakId != null) {
      const item = itemById.get(target.dataset.speakId);
      const lang = target.dataset.speakLang || state.settings.source;
      if (item) speakText(displayText(item,lang),lang);
      return;
    }
    if (target.dataset.clearProgress) {
      if (window.confirm(t('resetConfirm'))) {
        state = normalizeState({userName:state.userName,settings:state.settings});
        save(); setPage('home'); toast(t('resetDone'));
      }
    }
  }
  function handleKeyboard(event) {
    if (event.key === 'Enter' && event.target.matches('.question-box')) repeatCurrent();
  }
  function cacheMessage() {
    if (cacheError) return t('cacheError');
    if (cacheBusy) return t('caching') + ' · ' + cacheLoaded + ' / ' + cacheTotal;
    if (cacheDone) return t('cacheReady') + ' · ' + cacheTotal + ' ' + t('imageCount');
    return t('cachePending');
  }
  function updateCacheUi() {
    const status = $('#offlineCacheLabel'), bar = $('#offlineCacheBar'), details = $('#offlineCacheDetails');
    const percent = cacheTotal ? Math.min(100, Math.round(cacheLoaded / cacheTotal * 100)) : 0;
    if (status) status.textContent = cacheDone ? t('offlineCacheStatus') + ' · ' + t('ready') :
      cacheBusy ? t('offlineCacheStatus') + ' · ' + t('downloading') + ' ' + cacheLoaded + ' / ' + cacheTotal :
      t('offlineCacheStatus') + ' · ' + t('notSaved');
    if (bar) bar.style.width = percent + '%';
    const bottom = $('#offlineCacheBarBottom');
    if (bottom) bottom.style.width = percent + '%';
    if (details) details.textContent = cacheMessage();
  }
  function requestOfflineCache() {
    if (!navigator.onLine) { toast(t('cachePending')); return; }
    const send = () => {
      const controller = navigator.serviceWorker && navigator.serviceWorker.controller;
      if (controller) controller.postMessage({type:'CACHE_CONTENT'});
      else if (navigator.serviceWorker) navigator.serviceWorker.ready.then(reg => {
        const worker = reg.active || reg.waiting || reg.installing;
        if (worker) worker.postMessage({type:'CACHE_CONTENT'});
      });
      cacheBusy = true; cacheError = false; updateCacheUi();
    };
    if (navigator.serviceWorker) send();
    else toast(t('cacheError'));
  }
  function handleWorkerMessage(event) {
    const msg = event.data || {};
    if (msg.type === 'CACHE_PROGRESS') {
      cacheBusy = true; cacheDone = false; cacheError = false;
      cacheLoaded = Number(msg.done) || 0; cacheTotal = Number(msg.total) || 0; updateCacheUi();
    } else if (msg.type === 'CACHE_COMPLETE') {
      cacheBusy = false; cacheDone = true; cacheError = false;
      cacheLoaded = Number(msg.done) || cacheTotal; cacheTotal = Number(msg.total) || cacheTotal; updateCacheUi();
      toast(t('cacheReady'));
    } else if (msg.type === 'CACHE_FAILED') {
      cacheBusy = false; cacheError = true; cacheLoaded = Number(msg.done) || cacheLoaded;
      cacheTotal = Number(msg.total) || cacheTotal; updateCacheUi();
    } else if (msg.type === 'CACHE_STATUS') {
      cacheDone = !!msg.complete; cacheBusy = !!msg.busy; cacheLoaded = Number(msg.done) || 0;
      cacheTotal = Number(msg.total) || cacheTotal; updateCacheUi();
    } else if (msg.type === 'CONTENT_UPDATE') toast(t('updateAvailable'));
  }
  function setupPwa() {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message',handleWorkerMessage);
      navigator.serviceWorker.addEventListener('controllerchange',() => {
        requestCacheStatus();
        if (navigator.onLine) setTimeout(requestOfflineCache,1500);
      });
      navigator.serviceWorker.register('./service-worker.js').then(() => navigator.serviceWorker.ready).then(() => {
        requestCacheStatus();
        if (navigator.onLine) setTimeout(requestOfflineCache,1800);
      }).catch(() => {});
    }
    if ('speechSynthesis' in window) {
      voices = window.speechSynthesis.getVoices() || [];
      window.speechSynthesis.onvoiceschanged = () => { voices = window.speechSynthesis.getVoices() || []; };
    }
    setConnection();
    window.addEventListener('online',() => { setConnection(); requestOfflineCache(); });
    window.addEventListener('offline',setConnection);
  }
  function requestCacheStatus() {
    const controller = navigator.serviceWorker && navigator.serviceWorker.controller;
    if (controller) controller.postMessage({type:'CACHE_STATUS'});
  }
  function boot(data) {
    DATA = data;
    itemById = new Map(DATA.map(item => [item.id,item]));
    state = loadState();
    fillControls();
    document.addEventListener('click',handleClick);
    document.addEventListener('keydown',handleKeyboard);
    document.addEventListener('submit',event => {
      if (event.target.id !== 'welcomeForm') return;
      event.preventDefault();
      const value = $('#userNameInput').value.trim();
      if (!value) return;
      state.userName = value.slice(0,32); save(); applyStaticUi(); render();
    });
    $('#sourceLanguage').addEventListener('change',handleSettingsChange);
    $('#targetLanguage').addEventListener('change',handleSettingsChange);
    $('#answerStyle').addEventListener('change',handleSettingsChange);
    $('#speechRate').addEventListener('input',handleSettingsChange);
    document.addEventListener('error',event => {
      if (event.target && event.target.matches && event.target.matches('.local-card-image')) event.target.classList.add('image-load-error');
    },true);
    setupPwa();
    setPage('home');
  }
  function render() {
    const content = $('#content');
    if (!content) return;
    const views = {home:renderHome,quizSetup:renderQuizSetup,dictSetup:() => renderDictionarySetup(false),
      pictureSetup:() => renderDictionarySetup(true),listenSetup:renderListenSetup,matchSetup:renderMatchSetup,
      session:renderSession,result:renderResult,errors:renderErrors,stats:renderStats,more:renderMore,sources:renderSources,match:renderMatch};
    content.innerHTML = (views[page] || renderHome)();
    document.querySelectorAll('#bottomNav button').forEach(button => button.classList.toggle('active',button.dataset.page === navTarget(page)));
    updateStats(); updateCacheUi();
  }

  window.DUO_CONTENT_READY.then(boot).catch(error => {
    const content = $('#content');
    if (content) content.innerHTML = '<div class="empty"><b>' + (UI_COPY.en && UI_COPY.en.loadFailed || 'Vocabulary could not be loaded') +
      '</b>' + esc(error && error.message ? error.message : 'Check the content folder and manifest.') + '</div>';
  });
})();

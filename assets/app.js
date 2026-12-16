import { Retrieval } from './retrieval.js';

// 知识库按章节拆分，新增章节时在此追加一行即可
const KB_FILES = [
  'data/kb/01-access.json',
  'data/kb/02-spaces.json',
  'data/kb/03-facilities.json',
  'data/kb/04-borrowing.json',
  'data/kb/05-digital.json',
  'data/kb/06-research.json',
  'data/kb/07-lifecycle.json',
  'data/kb/08-hubs.json'
];

// 首屏高频问题
const QUICK_IDS = [
  'hours-regular',
  'borrow-quota',
  'renew',
  'space-reserve-where',
  'vpn',
  'entry-nondegree'
];

const I18N = {
  en: {
    title: 'Tongji University Library',
    edition: '(student-built)',
    subtitle: 'Library Assistant for International Students',
    welcomeTitle: 'Hello! I can help you with the library.',
    welcomeText: 'Ask about opening hours, borrowing, study seats, databases, printing, or anything else in the library guide.',
    placeholder: 'Ask a question…',
    inputLabel: 'Ask a question',
    send: 'Send',
    source: 'Source',
    related: 'You may also ask',
    optionsLabel: 'Please choose one',
    fallbackTitle: 'I cannot answer this question for now.',
    fallbackText: 'This question is outside what the library guide covers. For more information, please visit:',
    siteUrl: 'https://www.lib.tongji.edu.cn',
    siteLabel: 'Tongji University Library website',
    fallbackSuggest: 'You may also be looking for',
    contact: 'Information desks: Siping Road 021-65983994 · Jiading 021-69589455',
    footnote: 'Answers are taken from the Tongji University Library Guide for International Students. Hours, prices and rules may change — check www.lib.tongji.edu.cn.',
    aboutTitle: 'About this assistant',
    aboutIntro: 'A bilingual question-and-answer assistant built from the official library guide for international students. It searches the guide directly and does not invent answers.',
    aboutCoverage: 'Topics covered',
    aboutSources: 'Source document',
    aboutSourcesText: 'Tongji University Library Guide for International Students',
    aboutUse: 'How to use',
    aboutUseText: 'Type in English or Chinese, or tap a suggested question. Each answer shows the section of the guide it comes from. If the guide has no answer, the assistant says so instead of guessing.',
    langButton: '中文',
    loading: 'Loading the library guide…',
    error: 'The library guide could not be loaded. Please refresh the page.',
    close: 'Close'
  },
  zh: {
    title: '同济大学图书馆',
    edition: '（学生自制版）',
    subtitle: '留学生图书馆助手',
    welcomeTitle: '你好，我可以帮你了解图书馆。',
    welcomeText: '可以问开放时间、借阅规则、座位预约、数据库、打印等手册里的问题。',
    placeholder: '输入你的问题…',
    inputLabel: '输入你的问题',
    send: '发送',
    source: '出处',
    related: '你可能还想问',
    optionsLabel: '请选择',
    fallbackTitle: '暂时无法解答此类问题。',
    fallbackText: '这个问题不在图书馆指南的范围内。更多信息请见：',
    siteUrl: 'https://www.lib.tongji.edu.cn',
    siteLabel: '同济大学图书馆官网',
    fallbackSuggest: '你可能还想了解',
    contact: '咨询台：四平路 021-65983994 · 嘉定 021-69589455',
    footnote: '答案取自《Tongji University Library Guide for International Students》。开放时间、价格和规则可能调整，请以 www.lib.tongji.edu.cn 为准。',
    aboutTitle: '关于本助手',
    aboutIntro: '这是一个基于官方留学生图书馆手册构建的双语问答助手。它直接在手册中检索，不会编造答案。',
    aboutCoverage: '覆盖范围',
    aboutSources: '来源文档',
    aboutSourcesText: 'Tongji University Library Guide for International Students',
    aboutUse: '使用方式',
    aboutUseText: '可用中英文提问，或点击推荐问题。每条答案都会标注手册中的出处。手册里没有的内容，助手会明确说明，而不是猜测。',
    langButton: 'EN',
    loading: '正在加载图书馆手册…',
    error: '手册加载失败，请刷新页面重试。',
    close: '关闭'
  }
};

const chat = document.getElementById('chat');
const form = document.getElementById('composer');
const input = document.getElementById('input');
const sendBtn = document.getElementById('sendBtn');
const langToggle = document.getElementById('langToggle');
const aboutBtn = document.getElementById('aboutBtn');
const aboutDialog = document.getElementById('about');
const aboutClose = document.getElementById('aboutClose');
const aboutBody = document.getElementById('aboutBody');
const aboutTitle = document.getElementById('aboutTitle');
const appTitle = document.getElementById('appTitle');
const appSubtitleText = document.getElementById('appSubtitleText');
const appEdition = document.getElementById('appEdition');
const appSubtitle = document.getElementById('appSubtitle');
const footnote = document.getElementById('footnote');

const saved = localStorage.getItem('tjlib-lang');
const preferred = (navigator.language || 'en').toLowerCase().startsWith('zh') ? 'zh' : 'en';
let lang = saved === 'zh' || saved === 'en' ? saved : preferred;

let entries = [];
let byId = new Map();
let retrieval = null;
let messages = [];
let typing = false;

const t = (key) => I18N[lang][key];

function applyChrome() {
  const dict = I18N[lang];
  document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
  appTitle.textContent = dict.title;
  appSubtitleText.textContent = dict.subtitle;
  appEdition.textContent = dict.edition;
  appSubtitle.textContent = dict.subtitle;
  input.placeholder = dict.placeholder;
  document.getElementById('inputLabel').textContent = dict.inputLabel;
  sendBtn.setAttribute('aria-label', dict.send);
  footnote.textContent = dict.footnote;
  langToggle.textContent = dict.langButton;
}

function textFor(entry, field) {
  return entry[`${field}_${lang}`] || entry[`${field}_en`] || '';
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function chip(entry, label) {
  const button = el('button', 'chip', label || textFor(entry, 'question'));
  button.type = 'button';
  button.dataset.id = entry.id;
  return button;
}

// 澄清选项：优先用条目里声明的短标签，避免在气泡里塞整句问法
function optionChip(entry, labels) {
  const label = (labels && (labels[lang] || labels.en)) ||
    entry[`short_${lang}`] || entry.short_en;
  return chip(entry, label || undefined);
}

function renderWelcome() {
  const wrap = el('div', 'welcome');
  wrap.append(el('h2', '', t('welcomeTitle')), el('p', '', t('welcomeText')));
  const chips = el('div', 'chips');
  for (const id of QUICK_IDS) {
    const entry = byId.get(id);
    if (entry) chips.append(chip(entry));
  }
  wrap.append(chips);
  return wrap;
}

function renderUser(text) {
  const row = el('div', 'msg user');
  row.append(el('div', 'bubble', text));
  return row;
}

function renderAnswer(entry) {
  const row = el('div', 'msg bot');
  const card = el('div', 'card');
  card.append(el('p', '', textFor(entry, 'answer')));
  card.append(el('div', 'source', `${t('source')} · ${entry.source}`));

  // 需要用户先做选择的条目（如「图书馆在哪」→ 选校区）
  const optionEntries = (entry.options || []).map((id) => byId.get(id)).filter(Boolean);
  if (optionEntries.length) {
    const label = entry[`options_label_${lang}`] || t('optionsLabel');
    const box = el('div', 'related');
    box.append(el('div', 'related-label', label));
    const chips = el('div', 'chips');
    for (const item of optionEntries) {
      chips.append(optionChip(item, (entry.option_labels || {})[item.id]));
    }
    box.append(chips);
    card.append(box);
  }

  const related = (entry.related || []).map((id) => byId.get(id)).filter(Boolean).slice(0, 3);
  if (related.length) {
    const box = el('div', 'related');
    box.append(el('div', 'related-label', t('related')));
    const chips = el('div', 'chips');
    for (const item of related) chips.append(chip(item));
    box.append(chips);
    card.append(box);
  }
  row.append(card);
  return row;
}

function renderFallback(record) {
  const row = el('div', 'msg bot');
  const card = el('div', 'card low-confidence');
  card.append(el('h3', '', t('fallbackTitle')));
  card.append(el('p', '', t('fallbackText')));

  const site = el('p', 'fallback-link');
  const siteLink = el('a', '', t('siteLabel'));
  siteLink.href = t('siteUrl');
  siteLink.target = '_blank';
  siteLink.rel = 'noopener';
  site.append(siteLink, el('span', 'site-url', ` (${t('siteUrl')})`));
  card.append(site);

  const suggestions = record.suggestions.map((id) => byId.get(id)).filter(Boolean).slice(0, 3);
  if (suggestions.length) {
    card.append(el('p', 'chip-label', t('fallbackSuggest')));
    const chips = el('div', 'chips');
    for (const item of suggestions) chips.append(chip(item));
    card.append(chips);
  }
  card.append(el('p', 'chip-label', t('contact')));
  row.append(card);
  return row;
}

function renderTyping() {
  const row = el('div', 'msg bot');
  const card = el('div', 'card');
  const dots = el('div', 'typing');
  dots.append(el('span'), el('span'), el('span'));
  card.append(dots);
  row.append(card);
  return row;
}

function scrollToEnd() {
  chat.scrollTop = chat.scrollHeight;
}

function renderAll() {
  chat.replaceChildren();
  if (!retrieval) {
    const card = el('div', 'card');
    card.append(el('p', '', t('loading')));
    chat.append(card);
    return;
  }
  if (!messages.length) chat.append(renderWelcome());

  for (const message of messages) {
    if (message.role === 'user') chat.append(renderUser(message.text));
    else if (message.role === 'answer') {
      const entry = byId.get(message.entryId);
      if (entry) chat.append(renderAnswer(entry));
    } else if (message.role === 'fallback') chat.append(renderFallback(message));
  }
  if (typing) chat.append(renderTyping());
  scrollToEnd();
}

function ask(text) {
  const question = String(text || '').trim();
  if (!question || !retrieval || typing) return;

  messages.push({ role: 'user', text: question });
  typing = true;
  renderAll();

  window.setTimeout(() => {
    const { best, matches, confident } = retrieval.search(question, 3);
    typing = false;

    if (confident && best.entry) {
      messages.push({ role: 'answer', entryId: best.entry.id });
    } else {
      messages.push({
        role: 'fallback',
        text: question,
        suggestions: matches.filter((m) => m.score > 0).map((m) => m.entry.id)
      });
    }
    renderAll();
  }, 260);
}

async function loadKnowledgeBase() {
  const responses = await Promise.all(KB_FILES.map((file) => fetch(file)));
  const payloads = await Promise.all(
    responses.map((response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.json();
    })
  );
  entries = payloads.flat();
  byId = new Map(entries.map((entry) => [entry.id, entry]));
  retrieval = new Retrieval(entries);
}

function buildAbout() {
  aboutTitle.textContent = t('aboutTitle');
  aboutBody.replaceChildren();

  aboutBody.append(el('p', '', t('aboutIntro')));

  const categories = new Set(entries.map((entry) => entry.category));

  aboutBody.append(el('h3', '', t('aboutCoverage')));
  const list = el('ul');
  for (const category of categories) {
    list.append(el('li', '', category));
  }
  aboutBody.append(list);

  aboutBody.append(el('h3', '', t('aboutSources')));
  const sourceP = el('p', '', t('aboutSourcesText'));
  const link = el('a', '', t('siteLabel'));
  link.href = t('siteUrl');
  link.target = '_blank';
  link.rel = 'noopener';
  const siteLine = el('p', 'site-line');
  siteLine.append(link, el('span', 'site-url', ` (${t('siteUrl')})`));
  aboutBody.append(sourceP, siteLine);

  aboutBody.append(el('h3', '', t('aboutUse')));
  aboutBody.append(el('p', '', t('aboutUseText')));
}

langToggle.addEventListener('click', () => {
  lang = lang === 'en' ? 'zh' : 'en';
  localStorage.setItem('tjlib-lang', lang);
  applyChrome();
  renderAll();
});

aboutBtn.addEventListener('click', () => {
  buildAbout();
  if (typeof aboutDialog.showModal === 'function') aboutDialog.showModal();
  else aboutDialog.setAttribute('open', '');
});

aboutClose.addEventListener('click', () => aboutDialog.close());

aboutDialog.addEventListener('click', (event) => {
  if (event.target === aboutDialog) aboutDialog.close();
});

chat.addEventListener('click', (event) => {
  const target = event.target.closest('.chip[data-id]');
  if (!target) return;
  const entry = byId.get(target.dataset.id);
  if (entry) ask(textFor(entry, 'question'));
});

form.addEventListener('submit', (event) => {
  event.preventDefault();
  const question = input.value;
  input.value = '';
  ask(question);
});

applyChrome();
renderAll();

loadKnowledgeBase()
  .then(() => {
    chat.setAttribute('aria-busy', 'false');
    input.disabled = false;
    sendBtn.disabled = false;
    renderAll();
    input.focus();
  })
  .catch((error) => {
    console.error(error);
    chat.replaceChildren();
    const card = el('div', 'card low-confidence');
    card.append(el('p', '', t('error')));
    chat.append(card);
  });

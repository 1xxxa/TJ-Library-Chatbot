// 纯前端 BM25 检索：无第三方依赖，浏览器与 Node 通用。
// 文档 = 一条知识条目；问法与关键词权重更高，保证"英文提问、中文条目"也能召回。

const STOPWORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'do', 'does', 'did',
  'i', 'you', 'we', 'they', 'he', 'she', 'it', 'my', 'your', 'our', 'their', 'his', 'her',
  'me', 'us', 'them', 'to', 'of', 'in', 'on', 'at', 'for', 'from', 'with', 'and', 'or', 'but',
  'if', 'how', 'what', 'when', 'where', 'who', 'why', 'can', 'could', 'should', 'would',
  'may', 'might', 'must', 'will', 'shall', 'there', 'this', 'that', 'these', 'those',
  'about', 'any', 'some', 'not', 'no', 'yes', 'please', 'tell', 'know', 'need', 'want',
  'get', 'got', 'also', 'one', 'two', 's', 't', 'am', 'have', 'has', 'had', 'many', 'much',
  '怎么', '如何', '什么', '可以', '是否', '请问', '的', '了', '吗', '呢', '我', '你'
]);

// 显式双向同义词对：只有左右完全相等时互相扩展，避免"链条式"误扩（如 campus → vpn）。
// 左英文、右中文为主，英文侧已按 stem() 归一（如 books → book）。
const SYNONYM_PAIRS = [
  ['borrow', '借书'], ['borrow', '借阅'], ['borrow', '外借'],
  ['loan', '借出'], ['return', '还书'], ['return', '归还'],
  ['renew', '续借'], ['renew', '延期'], ['overdue', '超期'], ['overdue', '逾期'],
  ['fine', '罚款'], ['penalty', '处罚'], ['quota', '额度'], ['limit', '上限'],
  ['seat', '座位'], ['reserve', '预约'], ['room', '研讨间'], ['room', '研讨室'],
  ['print', '打印'], ['copy', '复印'], ['scan', '扫描'],
  ['wifi', '无线网'], ['wifi', '网络'], ['vpn', '校外访问'], ['vpn', '远程访问'],
  ['database', '数据库'], ['thesis', '学位论文'], ['thesis', '论文'],
  ['journal', '期刊'], ['ebook', '电子书'], ['newspaper', '报纸'],
  ['graduation', '毕业'], ['alumni', '校友'], ['hour', '开放时间'],
  ['address', '地址'], ['location', '位置'], ['metro', '地铁'], ['card', '校园卡'],
  ['locker', '储物柜'], ['lost', '丢失'], ['damaged', '损坏'],
  ['subsidy', '补贴'], ['museum', '博物馆'], ['german', '德文'],
  ['jiading', '嘉定'], ['siping', '四平'], ['medical', '医学'],
  ['certificate', '证明'], ['training', '讲座'], ['copyright', '版权'],
  ['volunteer', '志愿服务'], ['tour', '参观'], ['orientation', '新生'],
  ['computer', '电脑'], ['laptop', '笔记本'], ['accessibility', '无障碍'],
  ['visitor', '访客'], ['price', '价格'], ['price', '收费'], ['cost', '费用'],
  ['kiosk', '自助借还'], ['restroom', '卫生间'], ['water', '开水'],
  ['food', '用餐'], ['smoking', '吸烟'], ['ill', '馆际互借'],
  ['delivery', '文献传递'], ['endnote', '文献管理'], ['home', '在家'],
  ['register', '注册'], ['login', '登录'], ['password', '密码'],
  ['floor', '楼层'], ['bag', '存包'], ['rule', '规定'], ['welcome', '欢迎'],
  ['training', '培训'], ['tour', '导览'], ['volunteer', '义工']
];

const FIELD_WEIGHTS = [
  ['question_en', 3],
  ['question_zh', 3],
  ['keywords', 3],
  ['category', 1],
  ['answer_en', 1],
  ['answer_zh', 1]
];

const CJK_RE = /[\u4e00-\u9fff]/;

// 「图书馆在哪」这类问题需要先问清校区，再给地址与交通：命中下面条件时直接走澄清条目
const LOCATION_INTENT = /\b(where|address|location|located|directions?|how (do|can|should) i get to|how to get to|get to|metro|subway|bus)\b/i;
const LIBRARY_SUBJECT = /(library|libraries|图书馆|馆舍)/i;
const CAMPUS_MENTION = /(siping|jiading|huxi|hubei|german|east library|zhangwu|museum|medical|四平|嘉定|沪西|沪北|德文|东图书馆|彰武|博物馆|医学)/i;
const OTHER_TOPIC = /(reserve|booking|print|copy|scan|borrow|renew|return|seat|database|wifi|vpn|open|hours|access|预约|打印|复印|扫描|借书|借阅|续借|还书|座位|数据库|开放时间|权限)/i;

// 主题分流：问法过于笼统时先给出选项，避免"猜一个答案"。exclude 用于保护更具体的问法。
const INTENT_RULES = [
  {
    id: 'borrow-how',
    match: /(how (do|can|should) i borrow|how to borrow|borrow a book|borrowing a book|借书流程|怎么借书|怎样借书|如何借书|想借书|借书需要|借书怎么办)/i,
    exclude: /(how many|renew|续借|return|还书|quota|多少|几本|多久|period|request|预约|hold|not for loan|不外借|degree.seeking|non.degree|alumni|alumnus|alumna|校友|外校|another university|other university|friend|朋友|visitor|访客|学历生|本科生|研究生|非学历)/i
  },
  {
    id: 'hub-space',
    match: /(how (do|can|should) i (reserve|book)|reserve a (study )?(seat|room|space)|book a (study )?(seat|room|space)|预约(学习)?(座位|空间|研讨间)|怎么预约|如何预约)/i,
    exclude: /(long.term|长期|group|小组|六人|violation|违约|签到|check in|where (do|can) i reserve|where to reserve|在哪里预约|预约入口)/i
  },
  {
    id: 'hub-print',
    match: /\b(print|printing|photocopy|copy|scan|scanning)\b|打印|复印|扫描/i,
    exclude: /\b(where|how much|price|cost|fee|which)\b|在哪|哪里|多少钱|收费|价格/i
  },
  {
    id: 'hub-digital',
    match: /(database|databases|e-resources|electronic resources|数据库|电子资源)/i,
    exclude: /(which|what databases|list|哪些|哪个|off.campus|vpn|carsi|校外|home|中文|知网|cnki|web of science|scopus|ieee|jstor|pqdt|springer|thesis|论文)/i
  },
  {
    id: 'hub-access',
    match: /(get (library )?access|get into the library|get in the library|access the library|enter the library|入馆|进(图书)?馆|进入图书馆|开通.*权限|图书馆权限)/i,
    exclude: /(alumni|alumnus|校友|visitor|访客|friend|朋友|exchange|exchange student|非学历|non.degree|other university|外校|规则|conduct|i am a tongji|tongji student|staff or student|在校师生|校内读者)/i
  },
  {
    id: 'hub-fees',
    match: /(fine|fines|penalty|penalties|fee|fees|how much (do|should) i pay|罚款|罚金|收费|赔偿|要交多少钱)/i,
    exclude: /(print|printing|打印|复印|ill|馆际|interlibrary|document delivery|文献传递)/i
  },
  {
    id: 'hub-research',
    match: /(find literature|literature search|search (for )?(literature|papers|articles)|查文献|找文献|文献检索|写论文)/i,
    exclude: /(who|谁|thesis|dissertation|学位论文|endnote|文献管理|certificate|证明)/i
  },
  {
    id: 'hub-login',
    match: /(cannot (sign in|log in|login)|can.t (sign in|log in)|login (problem|issue|failed)|登录不上|登录不了|无法登录|登录失败)/i,
    exclude: /(unified identity|统一身份|password|密码)/i
  }
];

export function detectLang(text) {
  return CJK_RE.test(String(text || '')) ? 'zh' : 'en';
}

// 轻量英文词形归一：只处理常见复数，避免引入词干库
function stem(word) {
  if (word.length > 3 && word.endsWith('ies')) return word.slice(0, -3) + 'y';
  if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss') && !word.endsWith('us')) {
    return word.slice(0, -1);
  }
  return word;
}

export function tokenize(text) {
  const s = String(text || '').toLowerCase();
  const tokens = [];

  for (const m of s.matchAll(/[a-z][a-z0-9]*/g)) {
    const raw = m[0];
    if (STOPWORDS.has(raw)) continue;
    const w = stem(raw);
    if (w.length > 1 && !STOPWORDS.has(w)) tokens.push(w);
  }
  for (const m of s.matchAll(/\d{2,}/g)) tokens.push(m[0]);
  for (const run of s.match(/[\u4e00-\u9fff]+/g) || []) {
    if (run.length === 1) {
      if (!STOPWORDS.has(run)) tokens.push(run);
      continue;
    }
    for (let i = 0; i < run.length - 1; i++) {
      const bigram = run.slice(i, i + 2);
      if (!STOPWORDS.has(bigram)) tokens.push(bigram);
    }
  }
  return tokens;
}

const SYNONYM_MAP = (() => {
  const map = new Map();
  const add = (from, to) => {
    if (!map.has(from)) map.set(from, new Set());
    map.get(from).add(to);
  };
  for (const [a, b] of SYNONYM_PAIRS) {
    const left = tokenize(a);
    const right = tokenize(b);
    for (const l of left) for (const r of right) {
      if (l !== r) { add(l, r); add(r, l); }
    }
  }
  return map;
})();

export class Retrieval {
  constructor(entries, options = {}) {
    this.entries = entries;
    this.entryById = new Map(entries.map((entry) => [entry.id, entry]));
    // routing 条目只是分流节点，不参与常规打分，避免抢走具体问题的答案
    this.indexed = entries.filter((entry) => !entry.routing);
    this.k1 = 1.5;
    this.b = 0.75;
    // 低于该分数视为"手册里没有答案"，走兜底话术
    this.minScore = options.minScore ?? 6;
    this.buildIndex();
  }

  buildIndex() {
    const normalize = (text) =>
      String(text || '')
        .toLowerCase()
        .replace(/[^a-z0-9\u4e00-\u9fff]+/g, ' ')
        .trim();

    // 关键词短语：整句出现在提问里时加分，解决"How many books..."这类词元都命中的平局
    this.keywordPhrases = this.indexed.map((entry) =>
      (entry.keywords || [])
        .map(normalize)
        .filter((phrase) => phrase && (phrase.includes(' ') || /[\u4e00-\u9fff]{2,}/.test(phrase)))
    );

    this.docTokens = this.indexed.map((entry) => {
      const tokens = [];
      for (const [field, weight] of FIELD_WEIGHTS) {
        const value = entry[field];
        const text = Array.isArray(value) ? value.join(' ') : value || '';
        const fieldTokens = tokenize(text);
        for (let i = 0; i < weight; i++) tokens.push(...fieldTokens);
      }
      return tokens;
    });

    this.docLen = this.docTokens.map((tokens) => tokens.length);
    this.avgLen = this.docLen.reduce((a, b) => a + b, 0) / (this.docLen.length || 1);

    this.termFreq = [];
    const df = new Map();
    for (const tokens of this.docTokens) {
      const tf = new Map();
      for (const token of tokens) tf.set(token, (tf.get(token) || 0) + 1);
      this.termFreq.push(tf);
      for (const token of tf.keys()) df.set(token, (df.get(token) || 0) + 1);
    }

    const total = this.docTokens.length || 1;
    this.idf = new Map();
    for (const [term, freq] of df) {
      this.idf.set(term, Math.log(1 + (total - freq + 0.5) / (freq + 0.5)));
    }
  }

  expand(tokens) {
    const expanded = new Set(tokens);
    for (const token of tokens) {
      const aliases = SYNONYM_MAP.get(token);
      if (!aliases) continue;
      for (const alias of aliases) expanded.add(alias);
    }
    return [...expanded];
  }

  score(entryIndex, queryTokens) {
    const tf = this.termFreq[entryIndex];
    const len = this.docLen[entryIndex];
    let total = 0;
    for (const token of queryTokens) {
      const freq = tf.get(token);
      if (!freq) continue;
      const idf = this.idf.get(token) || 0;
      const norm = freq + this.k1 * (1 - this.b + (this.b * len) / this.avgLen);
      total += idf * ((freq * (this.k1 + 1)) / norm);
    }
    return total;
  }

  // 需要多轮澄清的问题：问法笼统时先给选项，而不是猜一个答案
  matchIntent(query) {
    const q = String(query || '').trim();
    if (!q) return null;

    const asksLocation = LOCATION_INTENT.test(q) || /(地址|在哪|哪里|怎么走|怎么去|位置|交通|地铁)/.test(q);
    if (asksLocation && LIBRARY_SUBJECT.test(q) && !CAMPUS_MENTION.test(q) && !OTHER_TOPIC.test(q)) {
      const location = this.entryById.get('lib-location');
      if (location) return location;
    }

    for (const rule of INTENT_RULES) {
      if (!rule.match.test(q)) continue;
      if (rule.exclude && rule.exclude.test(q)) continue;
      const entry = this.entryById.get(rule.id);
      if (entry) return entry;
    }
    return null;
  }

  search(query, limit = 3) {
    const forced = this.matchIntent(query);
    const baseTokens = [...new Set(tokenize(query))];
    const queryTokens = [...new Set(this.expand(baseTokens))];
    const normalizedQuery = String(query || '')
      .toLowerCase()
      .replace(/[^a-z0-9\u4e00-\u9fff]+/g, ' ')
      .trim();
    const results = this.indexed.map((entry, index) => {
      const raw = this.score(index, queryTokens);
      // 覆盖度修正：只被同义词"蹭到"一个词的条目会被压下去，避免稀有词误命中
      const tf = this.termFreq[index];
      const matched = baseTokens.filter((token) => tf.has(token)).length;
      const coverage = baseTokens.length ? matched / baseTokens.length : 0;
      let phraseBonus = 0;
      for (const phrase of this.keywordPhrases[index]) {
        if (normalizedQuery.includes(phrase)) phraseBonus += 3.5;
        if (phraseBonus >= 7) break;
      }
      return { entry, score: raw * (0.5 + 0.5 * coverage) + phraseBonus };
    });
    results.sort((a, b) => b.score - a.score);
    if (forced) {
      const best = { entry: forced, score: 99 };
      const rest = results.filter((item) => item.entry.id !== forced.id);
      return { best, matches: [best, ...rest].slice(0, limit), confident: true };
    }
    const best = results[0] || { entry: null, score: 0 };
    return {
      best,
      matches: results.slice(0, limit),
      confident: best.score >= this.minScore
    };
  }
}

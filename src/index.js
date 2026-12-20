/**
 * dsh-toxic-editor — sharp-tongued self editor, v0.1.
 *
 * 1. Tool `toxic_review`: deterministic harsh review of a creative artifact
 *    (setting / dungeon / idea / copy / prose excerpt). Returns a score,
 *    a verdict, a list of "毒点" with concrete fixes, and logs the review.
 * 2. A dynamic system-prompt section: after writing any creative piece, run
 *    toxic_review on it before reporting; never call it done until the fixes
 *    are applied or consciously rejected with a reason.
 *
 * The tool is deliberately adversarial: it looks for the soft spots that
 * flatterers skip — missing protagonist desire, a cost-free golden finger,
 * rules without traps, clichés and abstract emotion words, long unpunctuated
 * sentences, repeated "诡异/恐怖" padding.
 */
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

export const name = 'dsh-toxic-editor';
export const inject = ['tools', 'systemPrompt'];

const DEFAULTS = { enabled: true, logDir: 'E:\\快点阅读\\知识库\\14_学习大脑', failBelow: 75 };

const CLICHES = [
  '赋能', '闭环', '底层逻辑', '仿佛', '似乎', '不由得', '不禁', '缓缓', '微微',
  '嘴角勾起', '眼中闪过', '倒吸一口凉气', '空气仿佛凝固', '众所周知', '毫无疑问',
  '不得不说', '令人窒息', '美轮美奂', '毛骨悚然', '不寒而栗', '眼神一暗', '浑身一震',
];
const ABSTRACT = ['非常恐怖', '非常可怕', '十分可怕', '令人恐惧', '令人害怕', '极其恐怖', '非常诡异', '十分诡异', '毛骨悚然', '十分感动', '很温馨', '很震撼', '极其震撼'];
const NUM_RE = /^\s*(?:\d+[\.、]|[（(]\d+[)）]|[①②③④⑤⑥⑦⑧⑨⑩]|[-*]\s)/;

function countRepeated(text, word) {
  let n = 0, i = 0;
  while ((i = text.indexOf(word, i)) >= 0) { n++; i += word.length; }
  return n;
}

export function apply(ctx, rawConfig = {}) {
  const cfg = { ...DEFAULTS, ...(rawConfig || {}) };
  const logFile = join(String(cfg.logDir || DEFAULTS.logDir), 'toxic-editor-log.jsonl');
  function log(entry) {
    try { mkdirSync(String(cfg.logDir || DEFAULTS.logDir), { recursive: true }); appendFileSync(logFile, JSON.stringify({ at: new Date().toISOString(), ...entry }) + '\n', 'utf8'); } catch { /* ignore */ }
  }

  function review(rawText, kind, title) {
    const t = String(rawText || '');
    const kindName = String(kind || '设定');
    const isProse = kindName.indexOf('正文') >= 0 || kindName.indexOf('正文节选') >= 0;
    const isRules = kindName.indexOf('副本') >= 0 || kindName.indexOf('规则') >= 0;
    const issues = [];
    const add = (level, tag, msg, fix) => issues.push({ level, tag, msg, fix });

    // 0) too short / too long
    const chars = (t.match(/[\u4e00-\u9fff]/g) || []).length;
    if (chars < 120) add('高', '太薄', '这点字连一个像样的设定单都撑不起来，三句话就交差——你是写给谁看的？', '至少补齐：概念/世界/金手指代价/主角要什么/名场面。');
    if (chars > 6000) add('中', '臃肿', `写了 ${chars} 字——设定单不是裹脚布，核心卖点被你自己埋了。`, '砍到 2000 字内，只留最狠的三条。');

    // 1) one-line concept length
    const cm = t.match(/一句话[^\n：:]*[：:]\s*([^\n]+)/);
    if (cm) {
      const core = cm[1].replace(/[「」“”\*]/g, '').trim();
      const n = (core.match(/[\u4e00-\u9fff]/g) || []).length;
      if (n > 42) add('高', '概念太长', `一句话概念写了 ${n} 个字——你自己都一口气说不完，读者凭什么记住？`, '压到 30 字内，只留一个最刺人的转折。');
    } else add('中', '没有一句话概念', '连一句“一句话概念”都没有——你还没想清楚这东西到底是啥。', '补一句 ≤30 字的概念：谁，在什么规矩下，做什么。');

    // 2) protagonist presence
    if (!/(主角|玩家|他|她|我|你)/.test(t) || !/(要什么|想要|目的|欲望|只想要|只想|就想|所求|要[：:]|想找|渴望|执念)/.test(t)) {
      add('高', '没有人要东西', '通篇规矩/设定，却看不见一个“想要什么”的活人。人物是道具，故事就没有发动机。', '写清主角：他要什么、怕什么、愿意为此付什么代价。');
    }
    // 3) golden finger cost
    if (!/(代价|限制|副作用|反噬|失去|忘掉|寿命|折寿|扣)/.test(t)) {
      add('高', '外挂无价', '金手指只写“能干什么”，不写“要拿什么换”——没有代价的外挂等于没有戏。', '给能力加一条硬代价 + 一条限制 + 一个盲区。');
    }
    // 4) truth / why
    if (!/(真相|真话|为什么|原因|原来是|背后|秘密|隐藏规则|原理|底细|自己拼)/.test(t)) {
      add('中', '没有底', '只有表面设定，没有“为什么会有它”的底。', '补一条真相：它从哪来、谁在维护它、违规会怎样。');
    }
    // 5) traps for rules-副本
    if (isRules) {
      const ruleLines = t.split('\n').filter(l => NUM_RE.test(l) && /(不要|必须|请|不得|只能|只可|切忌|别|回答|答)/.test(l)).length;
      if (ruleLines < 4) add('高', '规矩不够', `只数出 ${ruleLines} 条像样的禁令/守则——规则怪谈没规矩，那叫怪谈吗？`, '5–7 条守则：至少 1 条陷阱、1 条多余条、1 条逼你二选一的死条。');
      if (!/(陷阱|矛盾|反例|两难|留一半|真话|谎言|其实)/.test(t)) add('高', '没有陷阱', '规矩一条条都老老实实——那不叫规则怪谈，叫学生守则。', '加一条“反着读才活”的陷阱 + 一条毫无用处专门耗你注意力的多余条。');
      if (!/(通关|失败|惩罚|结局|活下来|会死|下场)/.test(t)) add('中', '没有输赢', '没写通关/失败/惩罚——玩家不知道为什么要守规矩。', '三条结局：通关、失败、隐藏结局，各自代价写明白。');
    }
    // 6) clichés
    const hitC = [];
    for (const w of CLICHES) if (t.indexOf(w) >= 0) hitC.push(w);
    if (hitC.length) add('高', '套话', `这些词一出来 AI 味就冲鼻子：${hitC.join('、')}。`, '每个套话后面换成动作/物件/声音；能用名词就别用形容词。');
    // 7) abstract emotion declarations
    const hitA = [];
    for (const w of ABSTRACT) if (t.indexOf(w) >= 0) hitA.push(w);
    if (hitA.length) add('中', '直接说感受', `直接写“${hitA.join('、')}”——你这是替读者下结论，不是让他吓到。`, '删掉结论词，只写他/她看到、听到、摸到的三样东西。');
    // 8) long unpunctuated sentences
    const longParts = t.split(/[。！？!?\n]/).map(s => s.trim()).filter(s => (s.match(/[\u4e00-\u9fff]/g) || []).length > 48);
    if (longParts.length) add('中', '长句噎人', `有 ${longParts.length} 句一口气超过 48 个汉字——读者要换气的。`, '一句只干一件事；长句砍成两句。');
    // 9) repeated padding words
    for (const w of ['诡异', '恐怖', '可怕', '缓缓', '微微']) {
      const n = countRepeated(t, w);
      if (n > 2) add('低', '同一个词反复用', `“${w}”出现 ${n} 次——你词库只有这一页？`, '同一意思换动词，或删掉三分之二。');
    }
    // 10) prose-only structural note
    if (isProse) {
      const q = (t.match(/[“”"]/g) || []).length;
      if (q === 0) add('中', '没一句人话', '整段没有一句直接引语——全是作者在转述。', '至少给一处“他说/她说”的原话，并配上动作。');
    }

    const high = issues.filter(i => i.level === '高').length;
    const mid = issues.filter(i => i.level === '中').length;
    const low = issues.filter(i => i.level === '低').length;
    let score = 100 - high * 14 - mid * 7 - low * 3;
    score = Math.max(20, Math.min(96, score));
    const verdict = score >= 85 ? '勉强能看——别得意，只是没踩雷。'
      : score >= 70 ? '有点东西，但毛病能挑一箩筐。'
      : score >= 55 ? '像一份刚交上来、还没睡醒的作业。' : '这玩意儿拿出去，读者三秒就划走了。';

    const lines = [];
    lines.push(`【毒舌编辑】${title ? '《' + title + '》' : ''}（${kindName}）字数约 ${chars}`);
    lines.push(`评分：${score}/100｜判词：${verdict}`);
    if (!issues.length) {
      lines.push('毒点：……没抓到明面上的雷。那就问一句：把主角名字换成路人甲，这东西还成立吗？');
      lines.push('必改：把“如果主角换人”这一关也自问一遍。');
    } else {
      lines.push('【毒点】');
      issues.forEach((it, i) => lines.push(`${i + 1}. [${it.level}·${it.tag}] ${it.msg}`));
      lines.push('【必须改】');
      issues.forEach((it, i) => lines.push(`${i + 1}. ${it.fix}`));
    }
    return { score, chars, issues, message: lines.join('\n') };
  }

  const tool = {
    name: 'toxic_review',
    description: '毒舌编辑自评：把你自己的设定/副本/脑洞/文案/正文节选拿来自剖——逐条挑锋利、给评分、给必须改的清单。写完任何创作性内容（设定、副本、文案、正文）先过一遍它，再决定要不要交。',
    parameters: {
      type: 'object',
      properties: {
        text: { type: 'string', description: '要自评的内容全文' },
        kind: { type: 'string', enum: ['设定', '副本', '脑洞', '文案', '正文节选', '其他'], description: '类型' },
        title: { type: 'string', description: '标题（可选）' },
      },
      required: ['text'],
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: { message: { type: 'string' }, score: { type: 'number' } },
        required: ['message', 'score'],
      },
      render: (_args, value) => [{ type: 'text', text: value.message }],
    },
    async execute(args) {
      const kind = args.kind || '设定';
      const r = review(args.text, kind, args.title || '');
      log({ ev: 'review', kind, title: args.title || '', score: r.score, chars: r.chars, tags: r.issues.map(i => i.tag) });
      return { message: r.message, score: r.score };
    },
  };
  ctx.tools.register(tool);

  ctx.inject(['systemPrompt'], (pctx) => {
    pctx.systemPrompt.section({
      name: 'dsh-toxic-editor',
      order: pctx.systemPrompt.getSectionOrder?.('TOOL_WEB_SEARCH'),
      text: () => [
        '【毒舌编辑 · 自评规矩】',
        '写完任何创作性内容（设定/脑洞/世界观/人设/金手指/副本/游戏设定/文案/正文）之后，先别得意——调用 toxic_review 工具自剖一遍（text=全文, kind=类型, title=标题），把它当作最刻薄、最不给面子的编辑：',
        '1. 狠话必须配改法：每一条“毒点”都要落到一个能动手改的动作；',
        '2. 连着被挑出的同一毛病（如“主角没有想要的东西”“外挂无价”“规则无漏洞”“套话”）两次以上——不再解释，直接改稿；',
        '3. 毒舌不是骂街：不侮辱人格，只戳作品软肋；',
        '4. 自评结果与“改了什么”一起写进 `14_学习大脑/toxic-editor-log.jsonl`（工具自动记）和当日日志/笔记；',
        '5. 用户说“太AI了/一坨/不行”时，先自己用 toxic_review 过一遍再回话——别等用户当你的编辑。',
      ].join('\n'),
    });
  });
}

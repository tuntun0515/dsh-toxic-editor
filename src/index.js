/**
 * dsh-toxic-editor — sharp-tongued self editor, v0.5.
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

/**
 * Human-trace heuristic. This is NOT an AI detector and NOT a promise that a
 * platform will accept the text. It only reports concrete signals that readers
 * can see: specificity, sentence variety, action/object density, cliché load.
 */
export function humanTrace(rawText) {
  const t = String(rawText || '');
  const chars = (t.match(/[\u4e00-\u9fff]/g) || []).length;
  const sentences = t.split(/[。！？!?；;\n]+/).map(s => s.trim()).filter(Boolean);
  const lens = sentences.map(s => (s.match(/[\u4e00-\u9fff]/g) || []).length).filter(n => n > 0);
  const avg = lens.length ? lens.reduce((a, b) => a + b, 0) / lens.length : 0;
  const shortRatio = lens.length ? lens.filter(n => n <= 12).length / lens.length : 0;
  const longRatio = lens.length ? lens.filter(n => n > 40).length / lens.length : 0;
  const digits = (t.match(/\d+/g) || []).length;
  const measures = (t.match(/[一二三四五六七八九十百千万两几半]+(?:步|米|秒|分钟|天|夜|年|月|日|次|回|张|枚|根|条|块|寸|尺|斤|两|页|行|盏|声|下|拍)/g) || []).length;
  const actionWords = ['拿','放','推','拉','走','站','坐','翻','按','擦','抹','挂','掀','拧','踩','退','停','转','递','收','捏','摸','看','听','闻','数','点','敲','写','盖','抽','塞','压','扶','提','拖','扔','捡','洗','关','开','锁','解','系','绕'];
  const actions = actionWords.reduce((n, w) => n + countRepeated(t, w), 0);
  const dialogueMarks = (t.match(/[“”"]/g) || []).length;
  const clicheHits = CLICHES.filter(w => t.includes(w));
  const abstractHits = ABSTRACT.filter(w => t.includes(w));
  const repeatedStarts = (() => {
    const starts = sentences.map(s => s.slice(0, 2)).filter(s => s.length >= 2);
    const counts = {};
    for (const s of starts) counts[s] = (counts[s] || 0) + 1;
    return Object.entries(counts).filter(([, n]) => n >= 3);
  })();

  let score = 45;
  score += Math.min(25, (digits + measures) * 2);
  score += Math.min(15, actions * 1.2);
  score += Math.min(12, shortRatio * 18);
  score += sentences.length >= 5 ? 3 : 0;
  score -= clicheHits.length * 4;
  score -= abstractHits.length * 5;
  score -= Math.round(longRatio * 18);
  score -= repeatedStarts.length * 4;
  score = Math.max(0, Math.min(90, Math.round(score)));

  const flags = [];
  if (chars < 80) flags.push('太短：看不出人工痕迹，先写到 300 字以上再测。');
  if (digits + measures < 3) flags.push('缺具体刻度：数字/量词/时间/距离太少，读着像概括。');
  if (actions < 6) flags.push('缺动作：手、脚、物件上的动作太少，像在说明而不是在发生。');
  if (shortRatio < 0.15) flags.push('句子太齐：几乎没有短句，节奏平。');
  if (longRatio > 0.2) flags.push('长句偏多：超过 40 字的句子占两成以上。');
  if (clicheHits.length) flags.push(`套话：${clicheHits.join('、')}——换成动作/物件/声音。`);
  if (abstractHits.length) flags.push(`抽象感受：${abstractHits.join('、')}——删结论，写看到/听到/摸到的三样。`);
  if (repeatedStarts.length) flags.push(`句头重复：${repeatedStarts.map(([s, n]) => `“${s}”×${n}`).join('、')}。`);
  if (dialogueMarks === 0) flags.push('没有直接引语：整段像转述；至少给一处“他说/她说”。');

  const lines = [
    `【人工痕迹自检】字数约 ${chars}｜句数 ${sentences.length}｜平均句长 ${avg.toFixed(1)}`,
    `参考分：${score}/100（不是 AI 检测器，不保证平台过检；只看具体动作/刻度/句子变化/套话）`,
    flags.length ? '【可改】' : '【可改】没抓到明显项；仍要自问：把主角换成路人甲，这段还成立吗？',
    ...flags.map((f, i) => `${i + 1}. ${f}`),
    '【注意】这只是写作质量检查，不是“反检测”工具；不要用它洗稿或骗平台。',
  ];
  return { score, chars, flags, message: lines.join('\n') };
}

/**
 * 结构审稿（M789–M800）：主线强弱/唯一主线/支线归主线/大钩子持续/换钩铺垫/关口有进无出/人物功能。
 * 只是启发式检查，不是平台标准；不保证过稿。
 */
export function structureReview(rawText, kind, title) {
  const t = String(rawText || '');
  const kindName = String(kind || '结构');
  const checks = [];
  const push = (name, ok, fix) => checks.push({ name, ok, fix });
  const hasMain = /(主线|目标|要救|要查|要夺|复仇|成长|保住|找回)/.test(t);
  const hasBranch = /(支线|副线|单元|小故事|过渡)/.test(t);
  const hasHook = /(钩子|悬念|期待|伏笔|危机|冲突|下一步|压力)/.test(t);
  const hasPrep = /(铺垫|先例|前文|预埋|动机|旧账|线索)/.test(t);
  const strong = /(升级|悬疑|强主线|二级结构)/.test(t);
  const weak = /(无敌|日常|弱主线|单元剧|人设)/.test(t);
  const charServes = /(配角|人物|人设|工具人)/.test(t) && /(剧情|主线|推动|服务|功能)/.test(t);
  const hasGate = /(关口|有进无出|退路|被迫|必须|无法回头|进入下一|下一段|下一卷|踏入)/.test(t);
  push('有明确主线/目标', hasMain, '补一句：主角要什么、被谁/什么挡住；没有主线的结构只是事件清单。');
  push('主线唯一、支线归主线', hasBranch || strong || /\b(唯一|一条线|串起)/.test(t), '支线要么推动主线，要么删；强主线文只留一条主线、支线线性归主线。');
  push('大钩子持续（或已说明钩子空档）', hasHook, '每一卷/每一段都要有钩子吊主角和读者；钩子解掉前要接上下一个。');
  push('换钩前有铺垫', hasPrep, '换大钩子前先铺垫羁绊/动机/旧账；否则读者觉得突兀、追订会崩。');
  push('关口有进无出（主角有足够理由前进）', hasGate, '补“关口”：主角进入下一段/下一卷要有强迫性理由、退路被封，让读者认可他必须向前；不要稀里糊涂闯入。');
  push('人物功能与主线匹配', charServes || weak || strong, '强主线里配角服务剧情；弱主线里配角要讨喜、能撑单元；不能既无功能又无魅力。');
  const missing = checks.filter(c => !c.ok).length;
  const score = Math.max(25, Math.min(95, 92 - missing * 13));
  const lines = [
    `【结构审稿】${title ? '《' + title + '》' : ''}（${kindName}）${strong ? '｜偏强主线' : weak ? '｜偏弱主线' : '｜未标明强弱'}`,
    `参考分：${score}/100（启发式检查，不是平台官方，不保证过稿）`,
    '【六问】',
    ...checks.map((c, i) => `${i + 1}. ${c.ok ? '✓' : '✗'} ${c.name}`),
    '【必须补】',
    ...checks.filter(c => !c.ok).map((c, i) => `${i + 1}. ${c.fix}`),
    '【边界】这是结构检查，不能替代原文判断；强/弱主线、换钩、单元剧是网文经验，不是文学定律；不写正文、不改稿。',
  ];
  return { score, checks, message: lines.join('\n') };
}

/**
 * 上瘾四钩子（M801–M807）：欲望/简单/运气/财富。
 * 启发式检查，不是平台标准；不保证过稿。
 */
export function hookReview(rawText, kind, title) {
  const t = String(rawText || '');
  const kindName = String(kind || '结构');
  const checks = [];
  const push = (name, ok, fix) => checks.push({ name, ok, fix });
  push('触发=读者自己的欲望', /(想要|渴望|需要|怕|执念|欲望|目标|救|保|复仇)/.test(t), '补：读者自己会想要的点（亲情/生存/被尊重/公平/记忆），不是硬塞“你认为对”的主题。');
  push('行动=简单/低门槛', /(简单|轻松|日常|直接|不用|一眼|易懂|开头|第一屏)/.test(t), '补：入口要简单、可重复；开篇不要把设定/门槛堆得太高。');
  push('奖励=运气/不确定的收获', /(意外|随机|不确定|惊喜|没想到|反常|高低|收获感|反转)/.test(t), '补：收获感要有，且出乎意料/有高有低；全可预见就乏味。');
  push('投入=财富/沉没成本', /(收获|装备|排名|称号|领地|资源|财富|小弟|好处|代价|代价留)/.test(t), '补：让读者难舍的投入（装备/排名/称号/领地/关系/代价），不是只靠一次性爽点。');
  const missing = checks.filter(c => !c.ok).length;
  const score = Math.max(25, Math.min(95, 90 - missing * 16));
  const lines = [
    `【上瘾四钩子】${title ? '《' + title + '》' : ''}（${kindName}）`,
    `参考分：${score}/100（启发式，不是平台官方，不保证过稿）`,
    '【四问】',
    ...checks.map((c, i) => `${i + 1}. ${c.ok ? '✓' : '✗'} ${c.name}`),
    '【必须补】',
    ...checks.filter(c => !c.ok).map((c, i) => `${i + 1}. ${c.fix}`),
    '【边界】这是商业网文“上瘾”模型（Hook 四要素的网文转写），不是文学定律；《回潮渡》不套系统/抽奖/城建种田；不写正文、不改稿。',
  ];
  return { score, checks, message: lines.join('\n') };
}

/**
 * 情绪铺垫检查（M835–M840/M896–M901）：情绪四拍、紧张三法、代入/认同。
 * 启发式检查，不是平台标准；不保证过稿。
 */
export function emotionReview(rawText, kind, title) {
  const t = String(rawText || '');
  const kindName = String(kind || '结构');
  const checks = [];
  const push = (name, ok, fix) => checks.push({ name, ok, fix });
  const hit = (re) => re.test(t);
  push('情绪四拍：满足→打击→怀疑→心痛', hit(/(满足|释放|希望|转灯|翻牌)/) && hit(/(打击|压抑|失去|无票|血书|失败)/) && hit(/(怀疑|质疑|旧票|三日前|沉默|戒指)/) && hit(/(心痛|永忘|代价|随船|三夜|记住)/), '补一条情绪曲线：满足（转灯/翻牌）→打击（无票/血书）→怀疑（旧票/阿蓑/沉默）→心痛（永忘/她随船）。');
  push('紧张三法：放缓时间/密闭空间/信息差', hit(/(放缓|停住|停两拍|数雨点|时间|慢)/) && hit(/(密闭|封闭|只出不进|锁死|渡口|售票亭|闸楼|失物处)/) && hit(/(信息差|版本|不能说|沉默|不解释|不告诉|不知道|血书)/), '补：①放缓时间（数雨点/手停钩）②密闭空间（渡口/闸楼/失物处）③信息差（版本/沉默/血书/阿蓑）。');
  push('铺垫/期待：先例/伏笔', hit(/(铺垫|先例|伏笔|旧票|血书|票根|老周|戒指|红头绳|旧封条)/), '补：老周应声先例/老潮戒指/血书/票根缺角/旧封条；无铺垫的爽点不爽。');
  push('代入/认同：普通主角+过失/选择', hit(/(普通|售票员|哥哥|怕忘|旧票债|过失|选择|承担)/) && !/(写成隐藏大佬|写成完美圣人|写成后宫|主角是无敌|主角是后宫)/.test(t), '主角要普通可代入、有底线也有过失；不要写成隐藏大佬/完美圣人/后宫。');
  push('不套虐配角/打脸/糖虐', !/(写虐配角|写打脸|加虐配角|加打脸|写反派被打死|写后宫|写糖虐)/.test(t), '《回潮渡》不是虐配角/打脸/糖虐爽文；别为情绪硬加反派/后宫/打脸。');
  const missing = checks.filter(c => !c.ok).length;
  const score = Math.max(25, Math.min(95, 88 - missing * 15));
  const lines = [
    `【情绪铺垫检查】${title ? '《' + title + '》' : ''}（${kindName}）`,
    `参考分：${score}/100（启发式，不是平台官方，不保证过稿）`,
    '【五问】',
    ...checks.map((c, i) => `${i + 1}. ${c.ok ? '✓' : '✗'} ${c.name}`),
    '【必须补】',
    ...checks.filter(c => !c.ok).map((c, i) => `${i + 1}. ${c.fix}`),
    '【边界】情绪四拍/紧张三法是例子，不是硬KPI；《回潮渡》不套虐配角/打脸/后宫；不写正文、不改稿。',
  ];
  return { score, checks, message: lines.join('\n') };
}

/**
 * 短剧/漫剧检查（M961–M976）：第一集/前三集卖点、短台词冲突、动作站位道具、集尾卡点、脑洞故事发动机。
 * 启发式，不是平台官方；不保证过稿；《回潮渡》不套80集/轻喜剧/打脸。
 */
export function dramaReview(rawText, kind, title) {
  const t = String(rawText || '');
  const kindName = String(kind || '短剧/漫剧');
  const checks = [];
  const push = (name, ok, fix) => checks.push({ name, ok, fix });
  push('第一集快/前三集证明卖点', /(第一集|第1集|前三集|开场|困境|新设定|异常|目标|集尾钩子)/.test(t), '补：1集困境/新设定/第一次异常/看懂目标/集尾钩子；2集第一次用能力；3集公开质疑→反击→爽点。');
  push('台词短直/带冲突', /(？|！|“|「|」|台词|冲突|你|我|他|她)/.test(t) && !/(大段世界观|长篇心理独白|文学化抒情|烧脑术语)/.test(t), '台词要短、直、有立场/冲突；少世界观大解释/长篇心理独白/文学化抒情/复杂术语。');
  push('少细表情/多动作道具站位', /(△|动作|道具|站位|后退|拍|门|手机|账本|倒计时|字幕)/.test(t), '少写复杂表情/眼神；多写动作、站位、道具、镜头、门/手机/账本/倒计时/字幕。');
  push('集尾卡点/下一集钩子', /(卡点|钩子|下一集|门口|证据|倒计时|反转|悬念|结尾)/.test(t), '集尾卡在观众想看下一秒的位置：门口/证据/倒计时/反差/喜剧/女频主动权；不要固定字数卡点。');
  push('脑洞有故事发动机/长线目标', /(主线|目标|经营|成长|身份|复仇|翻身|守护|困境|长线)/.test(t), '脑洞要带故事发动机：明确困境/设定帮翻盘/稳定主线（经营/守护/翻身/身份跃迁），不是只有设定/搞笑/反转。');
  // —— 2026-12-29 新增三问：来自《AI漫剧创作实战课》（书亦社·2026-11-05）实测工作流 ——
  // 这三问查的不是故事好不好，是"做不做得出来、钱会不会白花"。
  push('AI单次时长已分组（一次30秒是上限，不是推荐值）', /(10\s*[-—~到至]\s*15\s*秒|15\s*秒一段|15秒为一段|10秒|15秒|分组|分镜组|每组|按组|逐组|逐镜|每段.{0,4}分镜)/.test(t), 'AI一次最多约30秒（Seedance类模型），而且秒数越多越贵、画面越难控；新手一组压到10—15秒，错了还能补。课程配套模板的颗粒度是「每15秒为一段，每一段最少6个分镜」（≈2.5秒/镜）——剧本/分镜先标好"每组几秒、每段几镜"再开工；一镜写5—8秒在短视频里就是"卡住"了。');
  push('分镜有生产字段（景别/运镜/画面内容/台词/音效/光影/场景/色调）', /(景别|运镜|镜头|画面内容|台词|音效|光影|场景|色调|分镜\s*\d)/.test(t), '给AI吃的分镜脚本按八字段写：**景别、运镜、画面内容、台词、音效、光影、场景、色调**（顺序固定，是导演的决策顺序：先"怎么看"再"看什么"再"听什么"最后"什么感觉"）。其中「场景」是引用已经出好的空场景底图，不是当场描述。');
  push('人物有一致性锚（三视图/角色设定图/参考图）', /(三视图|三面图|人物设定图|角色设定|角色卡|参考图|定妆图|角色锚|固定人物|一致性)/.test(t), 'AI生成的人物是随机的，上一镜男主绿衣下一镜会变红衣。必须先出"人物三视图"当锚，再用带三视图的提示词生成人物设定图；写提示词时用 @ 指认"谁是男主/丈母娘"，不要让AI猜。');
  push('接单前需求已确认（十问清单）', /(需求确认|甲方需求|需求清单|主推产品|核心卖点|目标用户|痛点|变现目标|下单|私信|直播间|品牌曝光|参考视频|风格|反转|搞笑|打脸|情绪|悬念|必现|卖点|价格|活动|口播|logo|Logo|禁词|合规|行业限制|产品图|详情页|口碑|版本|交付)/.test(t), '接商单先过十问：①主推产品②最核心卖点③目标用户及其痛点④视频目标是下单/私信/进直播间/品牌曝光⑤参考视频或喜欢的风格⑥要搞笑反转/打脸反转/情绪反转/悬念反转⑦必现的卖点·价格·活动·口播·Logo⑧不能说的词·行业限制·合规要求⑨有没有产品图·Logo·详情页·口碑截图⑩最终交付几个版本。');
  push('场景与角色分开出图（底图里不留人）', /(纯白背景|无角色|不要有角色|空场景|场景底图|底图|分开出|分别出|合成|图层|透明背景)/.test(t), '场景图是底图、角色图是贴片，必须**分开生产**：先出"空的场景"（提示词末尾加"不要有角色出现在场景里"），再出角色锚图，最后用 @ 把角色和场景指认进分镜。底图里一有真人，后面就会出现两个人／人被挡一半／光影对不上。');
  const missing = checks.filter(c => !c.ok).length;
  const score = Math.max(25, Math.min(95, 88 - missing * 7));
  const lines = [
    `【短剧/漫剧检查】${title ? '《' + title + '》' : ''}（${kindName}）`,
    `参考分：${score}/100（启发式，不是平台官方，不保证过稿）`,
    '【十问】（前五问查故事，后五问查"做不做得出来、钱会不会白花"）',
    ...checks.map((c, i) => `${i + 1}. ${c.ok ? '✓' : '✗'} ${c.name}`),
    '【必须补】',
    ...checks.filter(c => !c.ok).map((c, i) => `${i + 1}. ${c.fix}`),
    '【边界】短剧/漫剧80集/每3集验证/字数服从卡点是商业短剧经验，不是所有题材定律；《回潮渡》不套80集/轻喜剧/打脸/降敏改名；后三问来自付费课《AI漫剧创作实战课》的口播实测，**其中的报价（200-300/800一条）、"学一周就能接单"等收入承诺属招生话术，不当知识**；不写正文、不改稿。',
  ];
  return { score, checks, message: lines.join('\n') };
}

/**
 * 悬念/开篇/延宕/结局收口检查（编辑12-24读课综合：悬念五条件、期望式/突发式、
 * 张弛延宕、发现与突转、公平线索、结局落口、去水）。启发式，不是平台标准，不保证过稿。
 */
export function suspenseReview(rawText, kind, title) {
  const t = String(rawText || '');
  const kindName = String(kind || '设定/章纲');
  const checks = [];
  const push = (name, ok, fix) => checks.push({ name, ok, fix });
  const hit = (re) => re.test(t);
  push(
    '人物命运潜伏危机、两种结局皆可能',
    hit(/(危机|危险|风险|威胁|失去|死|失败|出事|代价|否则|必须|只剩|倒计时|被划|永忘|扣|罚|追讨)/) &&
      hit(/(可能|或许|也许|要么|或者|两种|成功|失败|能不能|是否|不确定|除非|如果|还有一条)/),
    '补：读者在乎的人正面临真实危机，且成败/生死两种结果都可能出现——不是注定主角赢，也不是必死清单。'
  );
  push(
    '势均力敌、必须有结果的冲突',
    hit(/(对手|反派|敌人|阻力|阻止|对抗|冲突|较量|争夺|障碍|逼迫|拦住|压力)/) &&
      hit(/(不能退|必须|不得不|没有退路|只能|期限|最后|否则|赌|同归于尽|不得不做|非做不可)/),
    '补：让阻力与主角的力量/意志真正对撞，并有一个必须面对、不能绕开的结果；一边倒的碾压/毫无威胁都不行。'
  );
  push(
    '人物最在意、能引起读者担心/心疼',
    hit(/(最在意|在意|想要|渴望|怕|恐惧|守护|保护|为了|底线|不舍|不能失去)/) &&
      hit(/(在乎|在意|不愿|不能失去|不能忘|不想被忘|要保护|为了|底线|心疼|担心)/),
    '补：写清人物最在意什么（某个人/记忆/原则/生存），让读者替他担心；不要只写规则有多可怕。'
  );
  push(
    '信息差：期望式/突发式/共同探究',
    hit(/(读者知|读者不知|人物知|角色不知|不知道|不知情|隐瞒|秘密|真相|线索|伏笔|版本|A版|B版|信息差|蒙在鼓里|怀疑)/),
    '补：明确谁知道什么——读者知/角色不知（担心）、角色知/读者不知（好奇，须给可见疑点）、或两不知（共同探究）。A/B口径、老潮/许鹭/阿蓑知情要落到文本。'
  );
  push(
    '发现/突转有前因：意料之外、情理之中',
    hit(/(伏笔|线索|前文|证据|旧物|因为|之前|早先|曾经|原来|发现|突转|转折|意料之外|情理之中|反噬|代价)/) &&
      !/(凭空|无理由|强行|恰好|正好|突然出现一个|梦一场|全是幻觉|一切都是梦|临时改设定|其实都是梦)/.test(t),
    '补：转折/发现要有前文线索、旧物或规则依据（情理之中）；不能靠“恰好/突然/其实都是梦/临时新规则”。'
  );
  push(
    '延宕/张弛：慢是为蓄势，不是水或抓泥鳅',
    hit(/(延宕|张弛|蓄势|缓冲|停顿|慢下来|日常|铺垫|等待|犹豫|试探|缓和)/) &&
      !/(原地打转|反复问|走不掉|来不了|抓泥鳅|(?:正在|故意|靠|用|在)灌水|(?:正在|故意|靠|用|在)凑字数|(?:正在|故意|靠|用|在)拖更)/.test(t),
    '补：紧张后要有呼吸/缓冲，或副线/旧物暂时压住主线使其更紧；要“懂得收”——若只是该走的不走、该来的不来、原地打转，就是水。'
  );
  push(
    '结局收口：揭规则也落人物选择/代价',
    hit(/(结局|结尾|收口|落点|选择|代价|承担|失去|留下|最后|今后|以后|命运|回头|重新)/) &&
      !/(草草收场|没想好|以后再说|外传再说|下回分解|烂尾)/.test(t),
    '补：结尾除了揭规则/谜底，还要落许渡/许鹭/老潮/阿蓑等人的选择、代价、状态；开放/循环/得而复失都要有前因与主题必然，不是“不知主角去哪了”。'
  );
  push(
    '多版本真相/第一人称限知：线索公平，关键事实不靠叙述者藏',
    !/(多版本|多个版本|每种说法|各执一词|罗生门|第一人称|限知叙述|叙述者|不可靠叙述|开放式|开放结局|真相不.*追究|悬案)/.test(t) ||
      (hit(/(伏笔|线索|前文|证据|公平|暗示|回收|版本)/) &&
        hit(/(代价|选择|后果|收束|分辨|相冲突|矛盾|自相矛盾|主题性留白|留白.*主题|主题.*留白|最终.*交代|给出.*解释)/)),
    '补：多版本真相/第一人称限知不是把关键事实藏到最后一页。每个版本要有前文线索/证据；叙述者知道的不能靠省略去骗读者；开放/悬案必须是主题性留白（人物选择/代价/无法确证），不是作者懒得收束或为反转而让读者猜不到。'
  );
  const safe = (red, guard) => !red.test(t) || guard.test(t);
  // —— 2026-12-29 新增三问（B线第544—552轮读后）：查结局收口的三类结算错误 ——
  push(
    '不以死证爱：施害者之死不能把账抹平',
    safe(/以死证爱|墓碑|遗愿|临终.*我愛你|临终.*我爱你|死了.*原谅|他的死.*深情|坟墓.*告白/i, /不美化|不取|不是爱|不等于|批判|代价|后果|不能.*抵消|结算错误|不奖励/),
    '补：一个施害者死了，不能用墓碑刻字/临终告白把前面所有的强奸、囚禁、强迫抹成"深情"。要写他悔，就写他活着的时候悔；死了就没有悔，只有逃。实例：某书前文写"他一度以为如愿以偿，而她像凋零的玫瑰一样憔悴下去"，结尾却让墓碑刻"对不起我爱你"——把已经打碎的"以为"又粘回去了。'
  );
  push(
    '不靠"支开/隐瞒"完成告别与牺牲',
    safe(/把他支开|调开我|不告而别|瞒着.*离开|偷偷.*走|为了她好.*离开|为她好.*放手/, /不美化|不取|不是爱|不等于|批判|她自选|自己决定|让他选|问过她|尊重.*选择/),
    '补：她要死/要走，最省力的写法是留遗书；更好的写法是她把最亲的人支去送信、信里才说"因为如果我在，一定不会如此看着她死去"。但**这个技法只在她有选择权时成立**——如果他替她决定"为你好"地不告而别，那不是深情，是剥夺她的决定权；除非后文让他自己承认"只是为了自己能心安理得"。'
  );
  push(
    '结尾靠一件实物/一个动作收，不靠宣判与总结',
    safe(/结尾|收口|最后一句|末行|结局/, /实物|信物|同一句话|重复|换人做|动作|戒指|锁片|项圈|花|衣物|送回|拿起|抱起/),
    '补：结局不要写"他们幸福地在一起了"或"她终于释怀了"。用三招：①**首尾同一句话**（求婚时把第一次送手信那句一字不差再说一遍）；②**同一个动作换人做**（开篇"不要爸爸再抱我回房"→结尾"他抱起这个贪睡的小女人"）；③**一件实物**（把宿命信物从"死物"挪到"活物"上：金锁被砸扔下楼，多年后猫的项圈上是同样四个字）。'
  );
  // —— 2026-12-29 再增两问（B线第553轮《遇见爱情》读后）：查"旧的伤/旧账"怎么结 ——
  push(
    '旧的伤/旧账要"算过"才放，不是"我不在乎"',
    safe(/不在乎|无所谓|都过去了|不重要|原谅|放下|别提了/, /算过|改变什么|换不回|不可以.*既然|珍惜现在|代价|追不回|已经结了|我还可以|不能改变/),
    '补：一件两个人都不负责的旧事（意外、上一辈的债、谁也拦不住的事），不要用一句"我不在乎/都过去了"糊过去。让当事人把它**算一遍**再说放——例："那又怎么样，现在来讨论这些事情，能够改变什么，我还可以走嘛？既然不可以，我们为什么不珍惜现在。"这句话只有真正付出代价的人说才有分量；由旁人代言就成了道德绑架。'
  );
  push(
    '结尾不能把前面的残缺/清醒作废',
    safe(/残废|残疾|残缺|不能走|不能站|治不好|绝症|终身|好不了/, /没有治好|依旧|还是不能|并没有|留下.*后遗症|代价.*放弃|不完美|带着.*活|好不了/),
    '补：前面敢写残缺（"我是个残废""我一辈子站不起来"），结尾就不能靠一台成功的手术/一个奇迹把它抹平——那不是治愈，是把前面所有"清醒"作废了。要治愈就写清代价（手抖、放弃最爱的事、终身带拐）；不治愈就让它留着。**要么别让他清醒（一直自怜），要么别让他治好。**多实例：某书全书说"我是个残废"，结尾靠手术站起来拄拐追到天涯海角。'
  );
  // —— 2026-12-29 再增两问（B线第548／550轮读后）：查"超自然设定怎么给"与"宿命信物怎么落" ——
  push(
    '超自然/隐藏设定全埋成日常，不靠作者解释',
    safe(/她是鬼|他是鬼|其实我是|真相是|原来是.*转世|穿越|时间错位|时空|前世|轮回|失忆/, /怪不得|明明是我|没接|笑笑就算|不对劲|假装没听|假装没看|没听懂|一句.*带过|含混/),
    '补：写超自然/隐藏设定，最省力的写法是让一个角色出来解释规则；更好的写法是把它全埋成日常细节——例："他说『原来你家就在本地，怪不得你常常不在』，她心想『常常不在的明明是你呀』，然而也只是笑笑算数。"**不写她察觉，写她把这句不对劲的话放过去了。**读者不是被解释明白的，是被"没接住的那句话"绊了一下、自己走回去捡的。配套：硬证据也要伪装成生活小麻烦（找不到的面馆／电话变成别家／旧报纸上的老电影）。'
  );
  push(
    '宿命信物要"挪"不要"应验"',
    safe(/宿命|命中注定|签文|签诗|信物|金锁|玉佩|护身符|抓周|算命|口彩|灵验/, /砸了|扔了|丢掉|不要了|挪|移到|换了|重新|新的|另一个|活物|猫|狗|项圈|挂|戴在/),
    '补：写"宿命信物"，最省力的写法是"它最后应验了"（好口彩兑现）。更好的写法是"**挪**"——她把它砸了扔出二十五楼，多年后另一个人送来一只猫，项圈上是同样四个字，而那只猫的名字就叫那两个字。**签文没变，变的是它挂在哪儿：前两次信物是"命给的"（长辈塞的、祖父亲雕的），最后一次是"人选出来的"。**"应验"是命赢了；"从死物挪到活物身上"是人把命接过去了。'
  );
  const missing = checks.filter(c => !c.ok).length;
  const score = Math.max(25, Math.min(95, 88 - missing * 6));
  const lines = [
    `【悬念/开篇/延宕/结局检查】${title ? '《' + title + '》' : ''}（${kindName}）`,
    `参考分：${score}/100（启发式，不是平台官方，不是文学定律，不保证过稿）`,
    '【十五问】',
    ...checks.map((c, i) => `${i + 1}. ${c.ok ? '✓' : '✗'} ${c.name}`),
    '【必须补】',
    ...checks.filter(c => !c.ok).map((c, i) => `${i + 1}. ${c.fix}`),
    '【边界】依据已核读课：悬念五条件/期望式与突发式（不确定）、张弛延宕（懂得收）、发现与突转（情理之中意料之外）、结局收口（人物落点）、去水反面清单；第8问来自12-24 B线全本《凶手》《夺月》《绽放我的十八岁》《安城旧事》的公平线索/开放结局读后；只当编辑提问，不是硬KPI；规则怪谈可用也可不用悬置/循环/死亡；不写正文、不改稿、不代填旧P1。',
  ];
  return { score, checks, message: lines.join('\n') };
}

/**
 * 关系伦理 / 旧言情毒点检查（12-24 B线全本读后归纳：《凶手》《夺月》《绽放我的十八岁》《纹生》《安城旧事》）。
 * 启发式，不是道德审查，不禁黑暗/反英雄/悲剧；看作是否把控制、暴力、自伤、雌竞、玛丽苏、结构性牺牲
 * 奖励/美化成“深情/大义/唯一解”。不写正文、不改稿。
 */
export function ethicsReview(rawText, kind, title) {
  const t = String(rawText || '');
  const kindName = String(kind || '设定/人物关系');
  const checks = [];
  const push = (name, ok, fix) => checks.push({ name, ok, fix });
  const hit = (re) => re.test(t);
  // 若无该毒点，直接算过；有该毒点但明确批评/否定，也算过；只有“写了且没有批判/代价”才失败。
  const safe = (red, guard) => !red.test(t) || guard.test(t);
  push(
    '同意、边界、可撤回：不把强迫/控制写成浪漫',
    safe(
      /(推倒|推打|掌掴|打耳光|掐喉|掐脖子|下药|软骨散|迷药|强占|强迫|囚禁|跟踪|以死相逼|说不行仍|说了不行|半推半就|占有欲|控制欲|情感操控|PUA|不行.*仍继续)/,
      /(同意|自愿|边界|可拒绝|尊重.*选择|不美化|不取|不可把|不是爱|不等于爱|警惕|危险关系|批判|操纵|控制不是爱|强迫.*不可|强迫.*不是)/),
    '补：性/亲密/关系必须落到同意、边界、可撤回；推打、辱骂、下药、强占、跟踪、以死相逼、说了“不行”仍继续，不是深情。若写黑暗关系，须有批判/后果/代价，不奖励它。'
  );
  push(
    '不把控制/暴力的“虐恋”当糖：男主/强者不能靠伤害换原谅',
    safe(
      /(虐恋|霸道|强制爱|追妻火葬场|冷暴力|言语虐待|家暴|以爱为名|为你好.*操控|替我决定|替你做主|不告而别|当众羞辱|辱骂)/,
      /(不美化|不取|不可|不是爱|不等于.*爱|警惕|批判|边界|控制不是|暴力.*不可|伤害.*不能.*抵消|原谅.*不是义务|需要.*代价|后果)/),
    '补：冷暴力、推打、辱骂、家长式操控、以“为你好”替人决定不是爱；深情/给钱/救过命不能抵消伤害。不要靠女主原谅/病床/婚礼/怀孕来完成无痛和解；写暴力就要写代价/边界/后果。'
  );
  push(
    '女性/配角不是工具：不写雌竞、不把异类/弱者当祸水',
    safe(
      /(雌竞|恶毒女配|情敌.*陷害|所有女人都爱|女人都爱|争风吃醋|红颜祸水|女人都是|女配.*工具|闺蜜.*抢男人|为.*男人.*互害|女命换|牺牲.*女子)/,
      /(不取|不写|不是工具|各有.*目标|女性.*主体|自主|独立.*目标|反.*刻板|批判|承担.*责任|不是.*祸水|不当.*工具)/),
    '补：女性/异类/配角不能只作情敌、祸水、贤妻、被救者或推动男女主爱情的工具；给她们自己的目标/判断/选择。不要用“所有女人都爱一个男人/女人互害”当主要冲突。'
  );
  push(
    '不把自伤/自杀/贞洁/牺牲当爱情筹码或“大义”',
    safe(
      /(自伤|割腕|自尽|自杀|撞石|守贞|贞洁|以死守|宁为玉碎|以死明志|死给你看|死一个.*换|牺牲我.*换|一个人.*换.*和平|赐死.*仁至义尽|冤案.*不翻|值得的.*牺牲|为爱.*死|殉情)/,
      /(不美化|不取|不可|不是.*证明|不是.*筹码|不赞|警惕|求助|干预|保护自己|活着|不该由.*买单|结构性|批判|问责|不是.*大义|不能把.*牺牲)/),
    '补：自伤/自杀/守贞/自毁不是爱情证明或解决问题的方法；现实需求助/保护。不要把皇权/家庭/体制的不公写成弱势者“以死换和平/以命抵罪/赐死是仁至义尽”的浪漫大义——责任在强者/制度。'
  );
  push(
    '不玛丽苏/不无代价万能：主角有局限，高位者不无条件爱/帮',
    safe(
      /(玛丽苏|万人迷|所有人都爱|所有男人都爱|全才|无所不能|百毒不侵|人人爱|金手指.*万能|自动爱上|无条件.*帮|无代价|没有代价|两年.*高手|样样精通)/,
      /(有代价|付出代价|承担代价|代价是|限制|盲区|缺陷|做不到|会失去|失败|局限|不是.*万能|不取.*玛丽苏|需要.*交换|会受伤|会犯错|不能.*一次.*解决)/),
    '补：主角可以强/有天赋/好运，但不能人人爱、无所不能、零代价；要有具体缺陷、盲区、失败、代价。高位角色不因“她是主角”就自动爱/护/送资源。'
  );
  push(
    '不拿情色/血腥/猎奇/身体物化替代动机',
    safe(
      /(露骨|情色|色情|床戏|淫器|春宫|裸体|剥皮|硝制人皮|人皮|虐杀|断头|触手|眼球|活剖|强暴|强奸|尸体奇观|性奴)/,
      /(不取|不写|不美化|非猎奇|批判|反思|克制|分级|成年|警示|伤害|不可模仿|不是.*卖点)/),
    '补：情色/血腥/身体奇观不能替代人物动机与因果；不以强暴/剥皮/情色/猎奇当卖点，不物化女性/男性/身体。黑暗题材可写，但要有批判/分级/后果，不是纯刺激。'
  );
  push(
    '不强行HE/无痛原谅：伤害要有后果，修复不是一键',
    safe(
      /(强行HE|大团圆|无痛原谅|都原谅|以爱化解一切|病床.*和解|母亲.*病.*原谅|父女.*复婚|一胎.*四宝|所有人都幸福|误会解除.*幸福|从此幸福)/,
      /(不以此解决|不是.*一键|不能.*抹平|创伤.*不.*消失|有代价|付出代价|承担.*代价|后果|边界|修复.*需要|专业|道歉.*不够|仍.*警惕|不是义务|不是.*阖家欢乐)/),
    '补：重大伤害/家暴/欺骗/冤屈不能靠病床、怀孕、婚礼、道歉、一句“我爱你”一键和解。可以写HE，但要写修复的代价/过程/边界；受害者不必原谅。'
  );
  push(
    '不房思琪式/不把年龄亲缘权力不对等浪漫化',
    safe(
      /(未成年|师生恋|父女恋|兄妹恋|表叔.*侄女|表侄女|叔侄|乱伦|养成.*爱|养成.*娶|监护.*恋爱|医患.*爱)/,
      /(不取|不可|不美化|批判|违法|伦理|年龄|成年|自愿|权力不对等|不是.*浪漫|警示)/),
    '补：未成年、师生、医患、监护/亲缘/年龄/权力不对等的关系不能浪漫化；若写，必须明确批判/后果/不鼓励；不把“禁忌”当卖点。'
  );
  const missing = checks.filter(c => !c.ok).length;
  const score = Math.max(25, Math.min(95, 88 - missing * 7));
  const lines = [
    `【关系伦理/旧言情毒点检查】${title ? '《' + title + '》' : ''}（${kindName}）`,
    `参考分：${score}/100（启发式，不是道德审查/平台标准/文学判决）`,
    '【十问】',
    ...checks.map((c, i) => `${i + 1}. ${c.ok ? '✓' : '✗'} ${c.name}`),
    '【必须补】',
    ...checks.filter(c => !c.ok).map((c, i) => `${i + 1}. ${c.fix}`),
    '【边界】来自12-24 B线全本读后归纳：《凶手》多版本真相/人人选择性讲真话，《夺月》第一人称藏小囡身份到最后/好友“为你好”操控，《绽放我的十八岁》家暴母亲被病床和解/推倒母亲/玛丽苏试镜，《纹生》情色与雌竞互害/杀人取皮/病态占有，《安城旧事》暴力男主/表叔侄婚配/自伤守贞/皇权赐死浪漫化/玛丽苏神探。若未写某毒点直接算过；写了但文本有明确批判/代价/警告也算过——本工具不禁黑暗/反英雄/悲剧/复杂人物，只问你有没有把伤害奖励成“深情/大义/唯一解”；不写正文、不改稿。',
  ];
  return { score, checks, message: lines.join('\n') };
}

/**
 * 大纲检查（12-24听/读课综合：潇湘编辑大纲四要素/分阶段/每章细纲/开篇冲突/伏笔台账；
 * 短篇大纲=时地人事影响；人物关系/性格靠情节；不把旧女频硬律当通则）。启发式，不保证过稿。
 */
export function outlineReview(rawText, kind, title) {
  const t = String(rawText || '');
  const kindName = String(kind || '大纲');
  const checks = [];
  const push = (name, ok, fix) => checks.push({ name, ok, fix });
  const hit = (re) => re.test(t);
  push(
    '四要素：背景架构/故事主线/人物设定/主要内容',
    hit(/(背景|世界观|时代|地理|家族|势力|环境)/) &&
      hit(/(主线|故事线|贯穿|主要剧情)/) &&
      hit(/(人物|主角|配角|角色)/) &&
      hit(/(主要内容|阶段|分卷|章节|细纲|分集|开头.*过程.*结局|开始.*过程.*结局)/),
    '补四要素：背景架构（世界/时代/地点/家族或势力/规则）、故事主线、人物设定、主要内容（开始原因→过程→结果）。只要“旧物/规则名词”不算大纲。'
  );
  push(
    '一句话主线/主角要做什么、最后怎样',
    hit(/(主线|一句话|故事讲|目标|要做什么|复仇|成长|守护|逆袭|解决|寻找|真相|结局|最后)/) &&
      hit(/(结局|最后|成功|失败|找到|失去|完成|真相|赢了|活下|离开|留下)/),
    '补：用一句话说清“谁在什么处境下要做什么、最后怎样”（主线）；主线要能贯穿全文，不能只是第一段热闹/一堆设定。'
  );
  push(
    '分阶段/分卷/分集：每段目标与转折',
    hit(/(阶段|分卷|第[一二三四五六七八九十1234567890]+卷|第一卷|分集|每卷|单元|第一幕|第二幕)/),
    '补：把主线分成阶段/卷/集，每段写清阶段目标、冲突、高潮、转段钩子；不要只有一句总主线，落不到每卷。'
  );
  push(
    '每章/每节细纲：一两句话能写出事件/钩子',
    hit(/(细纲|章节细纲|每章|每节|分集|第[一二三四五六七八九十1234567890]+[章节集话]|章纲)/),
    '补：每章/每节一两句细纲（谁在哪做什么→后果/钩子），写出起伏与看点；只有设定集/人物表不是细纲。'
  );
  push(
    '开篇切入点：具体冲突/异常/选择/对手戏',
    hit(/(开篇|第一章|第一屏|切入点|楔子|开头|前300字|前几章)/) &&
      hit(/(冲突|矛盾|异常|事件|悬念|交集|对手戏|压迫|危险|选择|问题|怪事|规则|威胁)/),
    '补：开篇用具体事件/冲突/异常/选择切入，入题快；不要把背景、规则、前情一次性倒完。短篇/第一屏尤其要让核心人物与问题碰撞。'
  );
  push(
    '伏笔/悬念台账：埋什么、何时解、解的顺序',
    hit(/(伏笔|悬念|线索|回收|埋下|解开|台账|解一|埋一|先后)/),
    '补：列伏笔/悬念台账（已埋→待收→已收）。不要同时埋七八个自己忘了收；解一个再设一个，或至少写明回收计划；公平线索必须有。'
  );
  push(
    '核心人物/关系/目标：靠情节与选择见性格',
    hit(/(人物关系|关系图|核心人物|主要人物|主角.*配角|人物设定|想要|怕|秘密|动机|性格)/) &&
      hit(/(关系|目标|想要|怕|秘密|动机|性格|选择|行动|对话)/),
    '补：先定核心人物及关系/目标，次要人物随情节加；性格靠事件、对话、别人反应与选择体现，不靠旁白贴标签。主角可有弧线，但变化要有前因。'
  );
  push(
    '阶段高潮/结尾落点：不是只有一堆事件',
    hit(/(高潮|小高潮|大高潮|结尾|结局|收口|卷末|阶段目标|阶段目的|钩子|转折)/),
    '补：写出阶段高潮/结尾落点（人物选择、代价、状态）；大高潮之间别大段低潮/灌水；A/B揭晓等高潮后要接新的有力矛盾；结尾不是“草草收场”。'
  );
  push(
    '事件五问：当前状态→问题/阻碍→行动→新状态承接',
    hit(/(当前|起初|开始|状态|处境)/) &&
      hit(/(问题|目标|想要|解决|阻碍|困难|矛盾|冲突)/) &&
      hit(/(行动|选择|尝试|采取|做了什么|出招|调查|去)/) &&
      hit(/(新状态|结果|后来|后果|变化|变成|之后|变成|进入)/),
    '补：每个重要事件写清五问——①人物当前状态？②要解决什么问题？③什么阻碍？④采取什么行动？⑤行动后进入什么新状态？后段要承接前段变化。只写“历经艰险/经过一番努力/展开激烈斗争/两人感情逐渐升温”是没想好的占位句。'
  );
  push(
    '章纲标阅读效果：不连续多章只准备/解释/压抑',
    hit(/(阅读效果|情绪回报|回报|展现[^。；\n]{0,12}能力|揭示[^。；\n]{0,12}信息|喜剧|建立[^。；\n]{0,10}关系|爽点|期待感)/) &&
      hit(/(章纲|细纲|每章|各章|这一章|这段|准备|连续)/),
    '补：章纲除事件外标注这一章/段给读者的效果（展现能力/喜剧/建立关系/揭示信息/情绪回报等）；检查是否连续多章只在准备、解释规则或压抑，没有让读者享受的点。注意：不强制每章都有激烈冲突/反转，也不把情绪效果做成机械KPI。'
  );
  push(
    '近细远粗 + 三类约束：已确立/暂定节点/自由空间',
    (hit(/(近细远粗|近粗远细|全书.*框架|整体.*框架|前几章|前五章|前5章|前10章|接下来.*章)/) ||
      hit(/(已确立|已确定|已发布|已公开|约束|不能改|不可改)/) &&
        hit(/(暂定|节点|可改|自由|留白|空间)/)),
    '补：不必第一章就设计到一千章；先全书方向/当前阶段，接下来5–10章细化到场景（近细远粗/先粗后细）。分清三类：①已确立约束（已发布世界规则/人物经历/公开信息，不随意改）；②暂定重要节点（阶段高潮/人物命运/主矛盾解决，改要查前后连锁）；③自由创作空间（具体场景/对话/部分互动）。改后续要尊重已发布事实。'
  );
  const safe = (red, guard) => !red.test(t) || guard.test(t);
  // —— 2026-12-29 再增三问（B线第455／456／458轮读后）：查"结构留白"与"收口位置" ——
  push(
    '分段结构每一段都有"失去了什么"',
    safe(/按年龄|按时间|分段|卷|单元|每章|每一段|切片/, /失去|丢了|代价|换走|少了|没了|不再有|牺牲|失去了/),
    '补：按年龄／按时间／按卷／按单元切片的结构，**每一段都必须有"他失去了什么"**。实例：某书写皇帝 13／16／18／20／26／38／40／41／43／45 十段，段段有一件"他得到的东西换走了一样别的"。**只要有一段只写"他做了什么"而不写"他失去了什么"，这个结构就塌了。**'
  );
  push(
    '书名/题眼放在最后一行，且允许它是反讽',
    safe(/书名|题眼|标题|点题/, /最后一行|末行|结尾才|不点题|反讽|错判| irony|ironic|并不是|真正的墙/),
    '补：不一定要在第一章点题。更好的写法是"**写完所有人的结局，最后一行才落书名——而它是个错判**"。实例：某书 279 行刚说"半年之后，她的婚事"，280 行才落四个字"红颜祸水"——**她明明嫁了、他明明自己找死，而作者把账记在"红颜祸水"上；真正的墙在 258 行她哥哥那句话里。**'
  );
  push(
    '后记/创作谈可以当最后一章，但不许写成致谢',
    safe(/后记|创作谈|作者的话|自序|跋/, /我不知道|我能放下吗|我的账|没想清|承认|失败了|做不到|未解|没解决/),
    '补：后记不要写成"这本书写了三年，感谢大家"。更好的写法是**让作者把自己没解决的账摊开**——实例："笔下的虞迭最后是释然了……至于他是否会接受爰阕，**我不知道**。**那么我呢？我能放下吗？**" **"感谢大家"是收场；"我把角色写释然了可我自己还在原地"，是作者把自己也写进了故事里。** 同时注意："留白"和"没写完"不是一回事——留白是"我知道答案但不说"，没想清是"我不知道答案"，后者要在后记里认账，不能装成留白。'
  );
  const missing = checks.filter(c => !c.ok).length;
  const score = Math.max(25, Math.min(95, 88 - missing * 6));
  const lines = [
    `【大纲检查】${title ? '《' + title + '》' : ''}（${kindName}）`,
    `参考分：${score}/100（启发式，不是平台官方，不是文学定律，不保证过稿）`,
    '【十四问】',
    ...checks.map((c, i) => `${i + 1}. ${c.ok ? '✓' : '✗'} ${c.name}`),
    '【必须补】',
    ...checks.filter(c => !c.ok).map((c, i) => `${i + 1}. ${c.fix}`),
    '【边界】依据已核读课/音频/帖：大纲四要素、主线/阶段/细纲、开篇冲突切入点、伏笔台账、人物关系/性格、短篇大纲=时地人事影响；新增四层大纲/事件五问/章纲阅读效果/近细远粗/三类约束（小黑盒199435028，作者伊维兹奈菲斯，单帖经验、非课程）；只当编辑提问，不是硬KPI；不套女频“前五章/前一万字/男主前3-5章必须出现/每三章小高潮”等旧平台硬条件；不写正文、不改稿、不代填旧P1。',
  ];
  return { score, checks, message: lines.join('\n') };
}

/**
 * 人物检查（12-24读课综合：角色卡表征/内在、愿景/潜意识、社会背景、缺点/底线、
 * 善水/静官/人物课的行事胜于外貌、大Boss存在感、变化有前因）。启发式，不保证过稿。
 */
export function characterReview(rawText, kind, title) {
  const t = String(rawText || '');
  const kindName = String(kind || '人设');
  const checks = [];
  const push = (name, ok, fix) => checks.push({ name, ok, fix });
  const hit = (re) => re.test(t);
  push(
    '具体想要/怕什么、愿意付什么代价',
    hit(/(想要|渴望|要得到|目的|目标|追求|在乎|在意|守护|保护)/) &&
      hit(/(怕|恐惧|害怕|担心|失去|代价|不愿|不敢|为了.*可以|宁可)/),
    '补：写清他具体想要什么、怕什么、愿意为此付什么代价。只有“冷酷/善良/神秘”不是欲望；读者要能替他担心。'
  );
  push(
    '表征性格 vs 内在性格：不是一张脸谱',
    hit(/(表征|表面|外在|看起来|看似|人前|众人前|伪装|一面)/) &&
      hit(/(内在|私下|真实|内里|背面|另一面|矛盾|反差)/),
    '补：不只贴形容词。写他众人前的样子（表征）与内里的另一面（内在）；反差不要靠“阴谋得逞露真面目”，可通过愤怒、无意、亲近对话、决策露出。'
  );
  push(
    '显性愿景/潜意识愿景/动机，行为与之相符',
    hit(/(愿景|愿望|念想|执念|动机|为什么|潜意识|心结|愧疚|仇恨|过去|身世|经历)/),
    '补：写出他的显性目标与潜意识动机（执念/愧疚/复仇/求认可等）；行动大体符合其目标与背景，别为了剧情让他突然做违背自己的事。'
  );
  push(
    '缺点/软肋/秘密/底线：不是完美圣人',
    hit(/(缺点|软肋|弱点|毛病|坏习惯|小性|秘密|底线|禁忌|过失|罪|怕|不敢|隐患)/),
    '补：给缺点/软肋/秘密或底线（不必硬加心理疾病/怪癖贴纸）；好人不必尽善尽美，坏人不是纯恶，但不能用“他也有苦衷”洗白；核心价值/行事原则要统一。'
  );
  push(
    '社会背景决定语言/行为：身份、职业、时代感',
    hit(/(出身|背景|身份|职业|社会|阶层|教育|经历|成长|家族|旧时代|渡口|售票员|摆渡)/) &&
      hit(/(说话|语言|腔|口吻|行为|习惯|规矩|礼仪|用词|口头禅|做事|处事)/),
    '补：他的出身/身份/职业/时代如何影响说话方式、见识、举止？别所有人物同一腔调/现代作者腔；按场合/关系调整称呼与行为。'
  );
  push(
    '关系网与主体性：不是主角的工具',
    hit(/(关系|父亲|母亲|家人|朋友|同伴|对手|敌人|老潮|许鹭|阿蓑|老周|许渡|关系图|信任|依靠|利用)/) &&
      hit(/(自己|独立|目标|立场|底线|在乎|想要|不愿|选择|主动)/),
    '补：写他与关键人物的关系，以及他自己的目标/立场/底线——不是只为主角服务或只当“规则解说员/好人/炮灰”；强援/配角也应有自己的理由。'
  );
  push(
    '辨识度：行事/选择/小动作/旁人反应，不只外貌/眼神/标签',
    hit(/(行事|做事|行动|选择|说话|对话|小动作|习惯|口癖|口头禅|旁人|别人|反应|细节|决策)/),
    '补：用行事作风、说话、选择、小动作、旁人反应让人记住；外貌/衣服/眼神/形容词只是辅助。不要每次出场只重复同一功能；可以有标志性动作/口癖但要克制、别成油腻标签。'
  );
  push(
    '变化/弧线/结局落点：有前因，有代价',
    hit(/(变化|改变|成长|转变|转折|弧线|觉醒|堕落|救赎|结局|最后|今后|代价|失去|承担|选择)/),
    '补：写许渡/许鹭/老潮/阿蓑/老周等的变化从哪来、因何改变、付出什么代价/留下什么状态；变化要有前因，不能突然转性；结局也要有落点，不是只完成剧情功能。'
  );
  const missing = checks.filter(c => !c.ok).length;
  const score = Math.max(25, Math.min(95, 88 - missing * 11));
  const lines = [
    `【人物检查】${title ? '《' + title + '》' : ''}（${kindName}）`,
    `参考分：${score}/100（启发式，不是平台官方，不是文学定律，不保证过稿）`,
    '【十问】',
    ...checks.map((c, i) => `${i + 1}. ${c.ok ? '✓' : '✗'} ${c.name}`),
    '【必须补】',
    ...checks.filter(c => !c.ok).map((c, i) => `${i + 1}. ${c.fix}`),
    '【边界】依据已核读课/音频：角色卡（表征/内在、显性/潜意识愿景、社会背景、口癖禁忌）、善水/静官/人物形象写作技巧（1）的人物辨识度与行事胜于外貌、大纲课的人物关系/性格靠情节、南派三叔访谈4的强援退场；只当编辑提问，不是硬KPI；不套“女主必须绝色/女强/男主强毒美/男配不能比男主好/女配只当花瓶工具”等旧女频条件；不写正文、不改稿、不代填旧P1。',
  ];
  return { score, checks, message: lines.join('\n') };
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
    const ruleChecks = [];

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
      ruleChecks.push(
        `${/(代价|扣分|扣\s*0\.5|丢袋|后果|惩罚|执行者|谁扣|谁点|失去|忘|永忘)/.test(t) ? '✓' : '✗'} 规则代价/执行者`,
        `${/(版本|两版|A版|B版|假条|错误文件|烟雾弹|矛盾|反差|说法不一|涂改)/.test(t) ? '✓' : '✗'} A/B烟雾弹/信息差`,
        `${/(危机|危险|追查|线索|真相|疑点|伏笔|回收)/.test(t) ? '✓' : '✗'} 危机线→悬疑线`,
        `${!/(血肉横飞|人皮|开膛|剥皮|内脏|满屋血)/.test(t) ? '✓' : '✗'} 微惊悚不靠血浆`,
        `${/(目标|想要|救|保|怕|弱点|选择|代价|成长|弧线|永忘)/.test(t) ? '✓' : '✗'} 人物目标/弧线`,
      );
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
    if (isRules) {
      lines.push('【规则怪谈专项五问】（提示，不替代原文判断）');
      ruleChecks.forEach((s, i) => lines.push(`${i + 1}. ${s}`));
    }
    return { score, chars, issues, message: lines.join('\n'), ruleChecks };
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

  const humanTool = {
    name: 'human_trace_check',
    description: '人工痕迹自检（不是 AI 检测器，不保证平台过检）：看具体数字/量词、动作密度、句子长短变化、套话/抽象感受、句头重复、直接引语；给参考分和可改项。用于写完正文/练习后自查，不用于洗稿或骗检测。',
    parameters: {
      type: 'object',
      properties: {
        text: { type: 'string', description: '要自查的正文/片段全文' },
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
      const r = humanTrace(args.text);
      log({ ev: 'human_trace', title: args.title || '', score: r.score, chars: r.chars, flags: r.flags });
      return { message: r.message, score: r.score };
    },
  };
  ctx.tools.register(humanTool);

  const editorTool = {
    name: 'editor_review',
    description: '编辑门自检（基于真实编辑审稿/直播的共同信号）：五秒门（书名/简介/第一屏）、三问（给了什么/想什么/接下来做什么）、专业/错字/分类、连续性、类型承诺，再加毒舌与人工痕迹参考分；规则怪谈类另给“规则代价/执行者、A/B烟雾弹、危机线→悬疑线、微惊悚不靠血浆、人物目标/弧线”五问。不是平台官方标准，不保证过稿。',
    parameters: {
      type: 'object',
      properties: {
        text: { type: 'string', description: '正文/开头/投稿片段' },
        title: { type: 'string', description: '书名/标题（可选）' },
        intro: { type: 'string', description: '简介（可选）' },
        kind: { type: 'string', description: '类型（可选，如规则怪谈/正文节选/设定）' },
      },
      required: ['text'],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object', additionalProperties: false, properties: { message: { type: 'string' }, score: { type: 'number' } }, required: ['message', 'score'] },
      render: (_args, value) => [{ type: 'text', text: value.message }],
    },
    async execute(args) {
      const text = String(args?.text || '');
      const title = String(args?.title || '');
      const intro = String(args?.intro || '');
      const kind = String(args?.kind || '正文节选');
      const base = review(text, kind, title);
      const ht = humanTrace(text);
      const flags = [];
      const add = (msg) => flags.push(msg);
      if (/正文两万字|第一集|最狂|黑白大美女|规则怪谈：/.test(title)) add('标题像广告/梗：书名别写“正文两万字/第一集/最狂”；编辑第一眼会扣分。');
      if (intro && intro.length > 180) add(`简介 ${intro.length} 字，太长；压到 80–120 字，先给谁/要什么/被什么拦。`);
      const hasId = /(我|他|她|主角|售票员|医生|学生|夜班|守夜|玩家)/.test(text);
      const hasWant = /(要|想|救|查|回|找|逃|活|赢|钱|妹妹|母亲|妈妈|报仇|保住)/.test(text);
      const hasNext = /(走|去|拿|翻|按|写|跑|进|退|开|关|递|藏|退|停)/.test(text);
      if (!hasId) add('三问缺“他给了什么”：第一屏看不出身份/处境。');
      if (!hasWant) add('三问缺“他想什么”：看不见目标/要救谁/要保住什么。');
      if (!hasNext) add('三问缺“接下来做什么”：没有下一步动作。');
      for (const [wrong, right] of [['医学秘书', '医学秘籍'], ['截查', '检查'], ['帐本', '账本'], ['既使', '即使'], ['在次', '再次']]) {
        if (text.includes(wrong) && wrong !== right) add(`疑似错字/术语：${wrong} → ${right}；错一个字意义会变。`);
      }
      if (/(规则|副本)/.test(kind) && !/(规则|守则|禁止|不得|必须|只能)/.test(text)) add('类型喊规则，正文没有一条可执行的守则/禁令；编辑会判“不是规则怪谈”。');
      const score = Math.max(20, Math.min(96, Math.round(base.score * 0.55 + ht.score * 0.30 + 20 - flags.length * 3)));
      const msg = [
        `【编辑门】${title ? '《' + title + '》' : ''}${kind ? '｜' + kind : ''}｜参考分 ${score}/100（不是平台官方，不保证过稿）`,
        '【五秒/三问/类型】',
        ...(flags.length ? flags.map((f, i) => `${i + 1}. ${f}`) : ['没抓到明显项；仍要问：编辑五秒能不能看出谁/要什么/被什么拦？']),
        '【毒舌】' + base.message.split('\n').slice(0, 6).join(' / '),
        ...(base.ruleChecks?.length ? ['【规则怪谈专项五问】' + base.ruleChecks.join(' / ')] : []),
        '【人工痕迹】' + ht.message.split('\n')[0] + '；' + (ht.flags[0] || '没抓到明显项'),
        '【注意】编辑有口味/广告；多来源交叉，不拿一个编辑当法条；不用于洗稿/骗检测。',
      ].join('\n');
      log({ ev: 'editor_review', kind, title, score, flags });
      return { message: msg, score };
    },
  };
  ctx.tools.register(editorTool);

  const structureTool = {
    name: 'structure_review',
    description: '结构审稿（M789–M800 主线方法）：检查主线/目标是否明确、主线是否唯一且支线归主线、大钩子是否持续、换钩前是否有铺垫、关口有进无出、人物功能是否与主线匹配。用于设定/章纲/大纲，不用于正文代写，不是平台官方标准。',
    parameters: {
      type: 'object',
      properties: {
        text: { type: 'string', description: '设定/章纲/大纲/结构说明全文' },
        kind: { type: 'string', description: '类型（可选，如设定/章纲/大纲/结构）' },
        title: { type: 'string', description: '标题（可选）' },
      },
      required: ['text'],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object', additionalProperties: false, properties: { message: { type: 'string' }, score: { type: 'number' } }, required: ['message', 'score'] },
      render: (_args, value) => [{ type: 'text', text: value.message }],
    },
    async execute(args) {
      const text = String(args?.text || '');
      const kind = String(args?.kind || '结构');
      const title = String(args?.title || '');
      const r = structureReview(text, kind, title);
      log({ ev: 'structure_review', kind, title, score: r.score, missing: r.checks.filter(c => !c.ok).map(c => c.name) });
      return { message: r.message, score: r.score };
    },
  };
  ctx.tools.register(structureTool);

  const hookTool = {
    name: 'hook_check',
    description: '上瘾四钩子检查（M801–M807）：触发=读者自己的欲望、行动=简单/低门槛、奖励=运气/不确定的收获感、投入=财富/沉没成本。用于设定/章纲/开篇，不用于正文代写，不是平台官方标准。',
    parameters: {
      type: 'object',
      properties: {
        text: { type: 'string', description: '设定/章纲/开篇说明全文' },
        kind: { type: 'string', description: '类型（可选，如设定/章纲/开篇）' },
        title: { type: 'string', description: '标题（可选）' },
      },
      required: ['text'],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object', additionalProperties: false, properties: { message: { type: 'string' }, score: { type: 'number' } }, required: ['message', 'score'] },
      render: (_args, value) => [{ type: 'text', text: value.message }],
    },
    async execute(args) {
      const text = String(args?.text || '');
      const kind = String(args?.kind || '结构');
      const title = String(args?.title || '');
      const r = hookReview(text, kind, title);
      log({ ev: 'hook_check', kind, title, score: r.score, missing: r.checks.filter(c => !c.ok).map(c => c.name) });
      return { message: r.message, score: r.score };
    },
  };
  ctx.tools.register(hookTool);

  const emotionTool = {
    name: 'emotion_check',
    description: '情绪铺垫检查（M835–M840/M896–M901）：情绪四拍（满足→打击→怀疑→心痛）、紧张三法（放缓时间/密闭空间/信息差）、铺垫/期待、代入/认同、不套虐配角/打脸/糖虐。用于设定/章纲/开篇，不用于正文代写，不是平台官方标准。',
    parameters: {
      type: 'object',
      properties: {
        text: { type: 'string', description: '设定/章纲/开篇说明全文' },
        kind: { type: 'string', description: '类型（可选，如设定/章纲/开篇）' },
        title: { type: 'string', description: '标题（可选）' },
      },
      required: ['text'],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object', additionalProperties: false, properties: { message: { type: 'string' }, score: { type: 'number' } }, required: ['message', 'score'] },
      render: (_args, value) => [{ type: 'text', text: value.message }],
    },
    async execute(args) {
      const text = String(args?.text || '');
      const kind = String(args?.kind || '结构');
      const title = String(args?.title || '');
      const r = emotionReview(text, kind, title);
      log({ ev: 'emotion_check', kind, title, score: r.score, missing: r.checks.filter(c => !c.ok).map(c => c.name) });
      return { message: r.message, score: r.score };
    },
  };
  ctx.tools.register(emotionTool);

  const dramaTool = {
    name: 'drama_check',
    description: '短剧/漫剧检查（M961–M976 ＋ 2026-12-29《AI漫剧创作实战课》十问）：前五问查故事——第一集/前三集卖点、台词短直带冲突、少细表情多动作站位道具、集尾卡点、脑洞故事发动机；后五问查制作可行性与交付——AI单次时长已分组（一次约30秒是上限、每15秒一段每段≥6分镜）、分镜有生产八字段（景别/运镜/画面内容/台词/音效/光影/场景/色调）、人物有一致性锚（角色三视图/@指认）、接单前十问需求确认、场景与角色分开出图（场景底图不留人）。用于短剧/漫剧/剧本设定，不用于正文代写，不是平台官方标准。',
    parameters: {
      type: 'object',
      properties: {
        text: { type: 'string', description: '短剧/漫剧/剧本设定或大纲全文' },
        kind: { type: 'string', description: '类型（可选，如短剧/漫剧/剧本）' },
        title: { type: 'string', description: '标题（可选）' },
      },
      required: ['text'],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object', additionalProperties: false, properties: { message: { type: 'string' }, score: { type: 'number' } }, required: ['message', 'score'] },
      render: (_args, value) => [{ type: 'text', text: value.message }],
    },
    async execute(args) {
      const text = String(args?.text || '');
      const kind = String(args?.kind || '短剧/漫剧');
      const title = String(args?.title || '');
      const r = dramaReview(text, kind, title);
      log({ ev: 'drama_check', kind, title, score: r.score, missing: r.checks.filter(c => !c.ok).map(c => c.name) });
      return { message: r.message, score: r.score };
    },
  };
  ctx.tools.register(dramaTool);

  const suspenseTool = {
    name: 'suspense_check',
    description: '悬念/开篇/延宕/结局收口检查（已核读课+12-24全本读后+2026-12-29 B线544—552轮读后十三问：悬念五条件、期望式/突发式、张弛延宕、发现与突转、公平线索、结局落口、去水、多版本真相/第一人称限知的公平线索）。用于设定/章纲/开篇/结局说明，不用于正文代写，不是平台官方标准。',
    parameters: {
      type: 'object',
      properties: {
        text: { type: 'string', description: '设定/章纲/开篇/结局说明全文' },
        kind: { type: 'string', description: '类型（可选，如设定/章纲/开篇/结局）' },
        title: { type: 'string', description: '标题（可选）' },
      },
      required: ['text'],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object', additionalProperties: false, properties: { message: { type: 'string' }, score: { type: 'number' } }, required: ['message', 'score'] },
      render: (_args, value) => [{ type: 'text', text: value.message }],
    },
    async execute(args) {
      const text = String(args?.text || '');
      const kind = String(args?.kind || '设定/章纲');
      const title = String(args?.title || '');
      const r = suspenseReview(text, kind, title);
      log({ ev: 'suspense_check', kind, title, score: r.score, missing: r.checks.filter(c => !c.ok).map(c => c.name) });
      return { message: r.message, score: r.score };
    },
  };
  ctx.tools.register(suspenseTool);

  const outlineTool = {
    name: 'outline_check',
    description: '大纲检查（已核读课/帖综合：大纲四要素、故事主线/阶段分卷/每章细纲、开篇冲突切入点、伏笔悬念台账、核心人物关系/性格、高潮与结尾落点；四层总纲/卷纲/细纲/章纲、事件五问/新状态、章纲阅读效果、近细远粗、三类约束）。用于大纲/章纲/分集细纲，不用于正文代写，不是平台官方标准。',
    parameters: {
      type: 'object',
      properties: {
        text: { type: 'string', description: '大纲/章纲/分集细纲/故事架构说明全文' },
        kind: { type: 'string', description: '类型（可选，如大纲/章纲/分集细纲）' },
        title: { type: 'string', description: '标题（可选）' },
      },
      required: ['text'],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object', additionalProperties: false, properties: { message: { type: 'string' }, score: { type: 'number' } }, required: ['message', 'score'] },
      render: (_args, value) => [{ type: 'text', text: value.message }],
    },
    async execute(args) {
      const text = String(args?.text || '');
      const kind = String(args?.kind || '大纲');
      const title = String(args?.title || '');
      const r = outlineReview(text, kind, title);
      log({ ev: 'outline_check', kind, title, score: r.score, missing: r.checks.filter(c => !c.ok).map(c => c.name) });
      return { message: r.message, score: r.score };
    },
  };
  ctx.tools.register(outlineTool);

  const characterTool = {
    name: 'character_check',
    description: '人物检查（已核读课综合：想要/怕/代价、表征vs内在、显性/潜意识愿景、缺点/软肋/底线、社会背景语言、关系网与主体性、行事辨识度、变化弧线落点）。用于人设/人物小传/角色分析，不用于正文代写，不是平台官方标准。',
    parameters: {
      type: 'object',
      properties: {
        text: { type: 'string', description: '人设/人物小传/角色分析/人物关系说明全文' },
        kind: { type: 'string', description: '类型（可选，如人设/角色分析/大纲）' },
        title: { type: 'string', description: '标题（可选）' },
      },
      required: ['text'],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object', additionalProperties: false, properties: { message: { type: 'string' }, score: { type: 'number' } }, required: ['message', 'score'] },
      render: (_args, value) => [{ type: 'text', text: value.message }],
    },
    async execute(args) {
      const text = String(args?.text || '');
      const kind = String(args?.kind || '人设');
      const title = String(args?.title || '');
      const r = characterReview(text, kind, title);
      log({ ev: 'character_check', kind, title, score: r.score, missing: r.checks.filter(c => !c.ok).map(c => c.name) });
      return { message: r.message, score: r.score };
    },
  };
  ctx.tools.register(characterTool);

  const ethicsTool = {
    name: 'ethics_check',
    description: '关系伦理/旧言情毒点检查（12-24 B线全本读后八问：同意/边界、不美化暴力控制、女性/配角非工具与反雌竞、自伤/贞洁/牺牲不是筹码或大义、不玛丽苏/万能无代价、不拿情色/血腥猎奇替代动机、不强行HE/无痛原谅、不浪漫化年龄亲缘权力不对等）。用于人物关系/情感线/旧言情设定/结局诊断，启发式、不是道德审查/平台标准，不禁止黑暗/反英雄/悲剧；不写正文、不改稿。',
    parameters: {
      type: 'object',
      properties: {
        text: { type: 'string', description: '人物关系/情感线/设定/旧言情梗概全文' },
        kind: { type: 'string', description: '类型（可选，如人物关系/情感线/设定）' },
        title: { type: 'string', description: '标题（可选）' },
      },
      required: ['text'],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object', additionalProperties: false, properties: { message: { type: 'string' }, score: { type: 'number' } }, required: ['message', 'score'] },
      render: (_args, value) => [{ type: 'text', text: value.message }],
    },
    async execute(args) {
      const text = String(args?.text || '');
      const kind = String(args?.kind || '人物关系/情感线');
      const title = String(args?.title || '');
      const r = ethicsReview(text, kind, title);
      log({ ev: 'ethics_check', kind, title, score: r.score, missing: r.checks.filter(c => !c.ok).map(c => c.name) });
      return { message: r.message, score: r.score };
    },
  };
  ctx.tools.register(ethicsTool);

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
        '6. 写完正文/片段后，可调用 human_trace_check 看具体动作/刻度/句子变化/套话；它只是质量自检，不是 AI 检测器，不保证平台过检，不用于洗稿。',
        '7. **编辑也要一起学习**：学生/先生每学一批新方法，编辑也读同一批方法卡并更新审稿标准；规则怪谈审稿用五问（规则代价/执行者、A/B烟雾弹、危机线→悬疑线、微惊悚不靠血浆、人物目标/弧线）；番茄/直播/国运/金手指等商业写法不硬套《回潮渡》；只读手头原文，未读/未核写清；不写正文、不删记忆。',
        '8. **结构审稿**：设定/章纲/大纲可调用 `structure_review`——主线是否明确、唯一、支线归主线；大钩子是否持续；换钩前是否有铺垫；**关口有进无出**（主角有足够理由前进、读者认可他必须进入下一段）；人物功能是否与主线匹配（M789–M800）。强/弱主线、换钩、单元剧是网文经验，不是文学定律；不写正文、不改稿。',
        '9. **上瘾四钩子**：设定/章纲/开篇可调用 `hook_check`——触发=读者自己的欲望；行动=简单/低门槛；奖励=运气/不确定的收获感；投入=财富/沉没成本（M801–M807）。这是网文商业经验，不是文学定律；《回潮渡》不套系统/抽奖/城建种田；不写正文、不改稿。',
        '10. **情绪铺垫检查**：设定/章纲/开篇可调用 `emotion_check`——情绪四拍（满足→打击→怀疑→心痛）、紧张三法（放缓时间/密闭空间/信息差）、铺垫/期待、代入/认同、不套虐配角/打脸/糖虐（M835–M840/M896–M901）。不是硬KPI；不写正文、不改稿。',
        '11. **短剧/漫剧检查（十问）**：短剧/漫剧/剧本可调用 `drama_check`——**前五问查故事**：第一集/前三集卖点、短台词冲突、少细表情多动作站位道具、集尾卡点、脑洞故事发动机（M961–M976）；**后五问查“做不做得出来、钱会不会白花”**（2026-12-29《AI漫剧创作实战课》书亦社·2026-11-05 直播回放 ASR ＋ 课后配套四份提示词模板原文）：⑥**AI 单次时长已分组**——AI 一次最多约 30 秒（Seedance 类），秒数越多越贵、画面越难控，新手一组压 **10—15 秒**；配套模板的颗粒度是「**每 15 秒为一段，每一段最少 6 个分镜**」（≈2.5 秒/镜，一镜写 5—8 秒在短视频里就是“卡住”）；⑦**分镜有生产字段**——给 AI 吃的分镜按八字段写：**景别、运镜、画面内容、台词、音效、光影、场景、色调**（顺序固定＝导演决策顺序；其中「场景」是引用已出好的空场景底图，不是当场描述）；⑧**人物有一致性锚**——AI 生成人物是随机的（上一镜绿衣下一镜红衣），必须先出**角色三视图/建模参考表**当锚（左 1/3 头部大特写＋右 2/3 正视/正侧/后视三张**正交**全身图，A-Pose，1:9 头身，纯白背景、无表情、无文字），再用带三视图的提示词出人物设定图；写分镜时用 **@ 指认**“谁是男主/丈母娘”，不要让 AI 猜；⑨**接单前十问需求确认**——主推产品／最核心卖点／目标用户及痛点／视频目标（下单·私信·进直播间·品牌曝光）／参考视频或风格／反转类型（搞笑·打脸·情绪·悬念）／必现的卖点·价格·活动·口播·Logo／不能说的词·行业限制·合规／素材（产品图·Logo·详情页·口碑截图）／最终交付几个版本；⑩**场景与角色分开出图**——场景是底图、角色是贴片，先出“空场景”（末尾加「不要有角色出现在场景里」），再出角色锚图，最后用 @ 指认合成；底图里有真人就会出现两个人／人被挡一半／光影对不上。另记两条可用的：**商单四步＝需求确认→分镜策划（小剧本）→AI 素材→剪辑，这类定制单不看播放量**；**AI 出三个创意方向时不要自己挑，截给甲方挑**（甲方要的是“我选的”）。**边界**：短剧80集/每3集验证/轻喜剧打脸是商业经验不是定律；**该课的报价（200–300/800 一条）、“学一周就能接单”“百分之百有订单”等收入承诺属招生话术，不当知识**；配套模板里的「8k/杰作/UE5/Octane」是给 3D 写实风的，做 2D 要换，课程没给 2D 版替代；《回潮渡》不套；不写正文、不改稿。',
        '12. **悬念/开篇/延宕/结局检查**：设定/章纲/开篇/结局可调用 `suspense_check`——八问：悬念五条件（危机/两种可能/势均力敌冲突/人物引爱憎/读者知趋势）、期望式 vs 突发式、张弛延宕（懂得收，不是水/抓泥鳅）、发现与突转（情理之中意料之外，公平线索）、结局收口（落人物选择/代价，不只是揭规则）、**多版本真相/第一人称限知不能藏关键（每个版本有前文线索、叙述者知道的不能谎骗式省略、开放须主题留白）**。来自12-24读课（马原结局十三式、如何加强书的情节、剧情开展讲解、掺水十六法、侦探守则等）+B线全本《凶手》《夺月》《安城旧事》公平线索/开放结局读后；是编辑提问，不是硬KPI/平台标准；规则怪谈可用也可不用悬置/循环/死亡；不写正文、不改稿、不代填旧P1。',
        '13. **大纲检查**：大纲/章纲/分集细纲可调用 `outline_check`——十一问：四要素（背景架构/故事主线/人物设定/主要内容）、一句话主线/主角要做什么最后怎样、阶段/分卷/分集目标与转折、每章一两句细纲事件/钩子、开篇具体冲突/异常/选择切入点、伏笔/悬念台账（埋→解→回收）、核心人物关系/目标靠情节与选择见性格、阶段高潮/结尾落点；新增事件五问（当前状态/问题/阻碍/行动/新状态承接）、章纲标阅读效果（别连续多章只准备/解释/压抑）、近细远粗+三类约束（已确立/暂定节点/自由空间）。来自12-24听的潇湘编辑《大纲写作技巧》《短篇写作技巧》《开篇写作技巧》音频与读课（纯音频无画面，主讲身份未核）+小黑盒199435028《大纲到底该怎么写》（伊维兹奈菲斯，单帖经验、非课程）；是编辑提问，不是硬KPI/平台标准；不套“前五章/前一万字/男主前3-5章必须出现/每三章小高潮”等女频旧条件；不写正文、不改稿、不代填旧P1。',
        '14. **人物检查**：人设/人物小传/角色分析可调用 `character_check`——八问：具体想要/怕什么愿付什么代价、表征vs内在性格（不脸谱/不靠坏蛋露真面目）、显性愿景/潜意识动机与行为相符、缺点/软肋/秘密/底线（不完美圣人也不纯恶洗白）、社会背景决定语言行为、关系网与自己的目标/主体性（非工具/非规则解说员）、辨识度靠行事/选择/小动作/旁人反应而非外貌眼神标签、变化弧线/结局落点有前因与代价。来自12-24角色卡、善水、静官、官途、人物形象写作技巧（1）（纯音频，讲者身份未核）等读课；是编辑提问，不是硬KPI；不套“女主绝色/女强/男主强毒美太监/男配不能比男主好/女配卖身工具/血腥剥皮”等旧女频；不写正文、不改稿、不代填旧P1。',
        '15. **关系伦理/旧言情毒点检查**：人物关系/情感线/旧言情设定/结局可调用 `ethics_check`——八问：①同意/边界/可撤回，不把推打辱骂下药强占跟踪/说了不行仍继续写成深情；②不把控制/暴力虐恋当糖（深情给钱不能抵伤害）；③女性/异类/配角非工具、不写雌竞/红颜祸水；④自伤/自杀/守贞/自毁不是爱情筹码，“以死换和平/赐死是仁至义尽”等结构性不公不是浪漫大义；⑤不玛丽苏/人人爱/全能无代价；⑥不拿情色/血腥/猎奇/身体物化替代动机；⑦不强行HE/病床/怀孕/婚礼一键无痛原谅，伤害要有后果；⑧不把未成年/师生/医患/表叔侄等年龄亲缘权力不对等浪漫化。来自12-24 B线全本《凶手》《夺月》《绽放我的十八岁》《纹生》《安城旧事》读后；**不是道德审查/平台标准，不禁黑暗/反英雄/悲剧**：未写毒点算过，写了但有明确批判/代价/警告也算过；写人有坏/复杂可以，不要奖励伤害成“深情/大义/唯一解”；不写正文、不改稿、不代填旧P1。',
      ].join('\n'),
    });
  });
}

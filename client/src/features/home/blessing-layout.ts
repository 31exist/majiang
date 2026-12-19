// Layout hints only: keep reviewed text, IDs and shuffle order unchanged.
const PHRASES: Record<string, string[]> = {
  '也有等来惊喜的时候': ['也有', '等来惊喜', '的时候'],
  '有时候其实就是看感觉': ['有时候', '其实就是', '看感觉'],
  '看看碰完准备打哪张': ['看看碰完', '准备打哪张'],
  '先看当地的玩法规则': ['先看当地的', '玩法规则'],
  '先数清自己能等什么': ['先数清', '自己', '能等什么'],
  '也别忘了看新出的牌': ['也别忘了', '看新出的牌'],
  '也要看看值不值得做': ['也要看看', '值不值得做'],
  '原来的打算也可以变': ['原来的打算', '也可以变'],
  '前后阶段想法可能不同': ['前后阶段', '想法', '可能不同'],
  '不必每次都猜得太满': ['不必每次', '都猜得太满'],
  '红中能不能当万能牌': ['红中能不能', '当万能牌'],
  '听得宽不等于一定胡': ['听得宽', '不等于', '一定胡'],
  '听得窄不等于没机会': ['听得窄', '不等于', '没机会'],
  '就认定所有选择都对': ['就认定', '所有', '选择都对'],
  '往往比一味坚持自在': ['往往比', '一味坚持自在'],
  '手气好时别忘了原先的娱乐预算': ['手气好时', '别忘了', '原先的娱乐预算'],
  '愿你每次都看得明白': ['愿你每次', '都看得明白'],
  '是大家还愿意再相聚': ['是大家', '还愿意再相聚'],
  '给新来的牌友留一份热情': ['给新来的', '牌友', '留一份热情'],
  '别忘了夸夸今天打扮好看的女牌友': ['别忘了夸夸', '今天打扮好看的', '女牌友'],
  '但是好的牌友没有替代': ['但是', '好的牌友', '没有替代'],
  '别等口渴才想起喝水': ['别等口渴', '才想起喝水'],
  '记得收好自己的东西': ['记得收好', '自己的东西'],
  '谁就是今天的开心果': ['谁就是', '今天的开心果'],
  '给家人顺手带点吃的': ['给家人', '顺手带点吃的'],
  '有朋友愿意听你说话': ['有朋友', '愿意听你说话'],
  '好牌风能交一桌朋友': ['好牌风', '能交一桌朋友']
};
const PUNCTUATION = /[，。！？；、]/g;
export function splitBlessingText(value: string): string[] {
  if (!value) return [];
  const text = String(value);
  if (text.startsWith('今日打牌宜') && text.length > 5) return ['今日打牌宜', text.slice(5)];
  const clauses = text.match(/[^，。！？；、]+[，。！？；、]*/g) || [text];
  const parts: string[] = [];
  for (const clause of clauses) {
    const body = clause.replace(/[，。！？；、]+$/, '');
    const punctuation = clause.slice(body.length);
    const phrases = PHRASES[body] ? PHRASES[body].slice() : [body];
    phrases[phrases.length - 1] += punctuation;
    parts.push(...phrases);
  }
  // A short closing phrase (e.g. “别飘”) stays with the previous phrase.
  if (parts.length > 1 && parts[parts.length - 1].replace(PUNCTUATION, '').trim().length < 3) {
    const tail = parts.pop()!;
    parts[parts.length - 1] += tail;
  }
  return parts;
}

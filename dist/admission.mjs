const schools = {
  shanghai: {
    label: '上海交通大学 2027 年博士研究生招生简章（校本部）',
    url: 'https://yzb.sjtu.edu.cn/post/3826',
    note: '第二部分第 3 项列明，申请－考核面向已获硕士或博士学位人员。第三、四部分列出申请条件及考核安排。'
  },
  beijing: {
    label: '北京交通大学 2027 年博士研究生招生章程',
    url: 'https://gs.bjtu.edu.cn/tzgg/zstzgg/6ddc31a8f5da4eee87bc403341ee90ec.htm',
    note: '第一部分“报考条件”中，申请考核第 1 项列入硕士研究生毕业或已获硕士学位的人员。'
  }
};

const coveredLanguage = new RegExp([
  '请问一下|请问|我想知道|我想问一下|我想问|想问一下|想知道|我|一个',
  '已经|已取得|已获得|已拿到|取得|获得|拿到了?|拥有|持有|已',
  '普通|全日制|往届生|往届|应届|硕士研究生|硕士生|研究生|硕研|硕士|专硕|学硕',
  '学位证书|学位证|学位|学历|毕业了?|之后|以后|后',
  '(?:工作了?)?(?:好几年|若干年|几年|多年|[一二两三四五六七八九十0-9]+年)(?:了)?',
  '参加工作|现在|还|再|继续|是否有资格|有没有资格|有资格',
  '能不能|可不可以|能否|可否|可以|能够|能|是否|想|直接',
  '申请攻读|报考|攻读|申请|读|考|报|申|博士研究生|博士学位|博士|博',
  '生|的|了|吗|么|嘛|呢|去|在|到|和|是'
].join('|'),'gu');

// Keep the claim tied to the jurisdiction, year, route and qualifications covered by the sources.
export function admissionAnswer(input) {
  let query = String(input || '').normalize('NFKC').toLowerCase().replace(/[\s，,。.!！?？、：:“”"「」]/gu, '');
  if (Array.from(query.matchAll(/(?:19|20|21)[0-9]{2}/gu)).some(match => match[0] !== '2027')) return null;
  const institution = /(?:上海交通大学|上海交大|上交大)/u.test(query) ? 'shanghai'
    : /(?:北京交通大学|北京交大|北交大)/u.test(query) ? 'beijing' : '';
  const hasBoth = /(?:上海交通大学|上海交大|上交大)/u.test(query) && /(?:北京交通大学|北京交大|北交大)/u.test(query);
  if (hasBoth) return null;
  query = query.replace(/(?:上海交通大学|上海交大|上交大|北京交通大学|北京交大|北交大|中国内地|中国大陆|国内|2027年?)(?:的)?/gu, '');
  if (!/(?:申博|考博|读博|攻博|申(?:请)?(?:攻读)?博士|报考博士|攻读博士|博士(?:申请|报名))/u.test(query)) return null;
  const topic = query.replace(/^(?:请问|我想知道)/u,'').replace(/(?:博士申请|博士报名|申博|申请博士|报考博士|考博|读博)/u,'').replace(/^(?:硕士研究生|硕士|研究生)毕业(?:之?后)?/u,'').replace(/(?:吗|呢|呀)$/u,'');
  if (institution === 'shanghai') {
    const material = /^(?:申请)?(?:都|要|需|需要|应该|该|得|准备|提交|交)*(?:什么|哪些|哪几项)(?:申请)?材料$|^(?:申请)?材料(?:清单|有哪些|是什么)$/u.test(topic);
    const schedule = /^(?:要|可以|一般)?(?:什么时候|何时|几月)(?:开始|开放)?(?:报名|申请)?$|^(?:的)?(?:报名时间|报名日期)(?:是什么时候|是何时|是什么|是几月)?$/u.test(topic);
    if (material || schedule) return {
      title: material ? '上海交大校本部申博要准备哪些材料？' : '上海交大校本部申博什么时候报名？',
      answerText: material
        ? '按 2027 年校本部简章，已毕业申请人应备好正式成绩单、学历学位证明及认证报告、身份证复印件、硕士论文和博士研究计划。还需至少两位符合条件的专家通过系统提交推荐信，其中一位须为硕士导师。'
        : '上海交大校本部按院系分别公布博士报名时间。在学校研招网打开目标院系的招生办法，确认对应批次，再从“网上报名”进入“博士报名”。',
      scope: '适用于上海交通大学校本部 2027 年申请－考核。报考院系可以另列要求。',
      sources: [{...schools.shanghai,note: material ? '见第五部分“申请材料”，第 1 至 7 项。' : '见第四部分“申请及考核流程”第 1 项，其中含各院系招生办法入口。'}],
      followups: [material ? '上交大申博什么时候报名' : '上交大申博要准备哪些材料']
    };
  }
  if (!/(?:硕士|硕研|研究生|专硕|学硕)/u.test(query)) return null;
  // Removing only the supported parts leaves meaningful qualifiers (e.g. 没有、美国、学费、在读) intact.
  const remainder = query.replace(coveredLanguage, '');
  if (remainder || !/(?:毕业|学位|往届)/u.test(query)) return null;
  const example = institution === 'beijing'
    ? '北京交通大学 2027 年章程把硕士研究生毕业或已获硕士学位的人员列入“申请考核”的报考对象。'
    : '上海交通大学校本部 2027 年简章明确，已获硕士学位人员可以走“申请－考核”渠道。';
  return {
    title: '硕士毕业后还能申请博士吗？',
    answerText: '可以。如果你已经取得硕士学位，毕业后仍可申请中国内地部分高校的博士。' + example,
    scope: '以 2027 年招生为例。确定目标专业后，再查院系当年的报名时间、材料清单和考核要求。',
    sources: institution ? [schools[institution]] : [schools.shanghai, schools.beijing],
    followups: institution === 'beijing' ? [] : ['上交大申博要准备哪些材料', '上交大申博什么时候报名']
  };
}



const lessonIcons=['wallet','gift','skate','phones','plant','palette','house','phone','wallet','gift','books','star','watch','blocks','plant','house','scooter','wallet','phones','backpack','robot','books']
const advancedChecks={
  13:[0,'到手 ¥100 的方案','最好时能到手 ¥120 的方案'],
  14:[1,'三种口味就能避开降温风险','都是冰饮，仍可能一起卖不动'],
  15:[1,'十年后的差距还是 ¥1','十年后的差距超过 ¥1'],
  16:[0,'回到当时的信息再判断','下雨就说明他们一定选错了'],
  17:[1,'走红本身就值得多付 ¥40','先看多付的钱能换来什么'],
  18:[0,'利润 ¥20，今天收到现金 ¥0','利润 ¥0，今天收到现金 ¥40'],
  19:[1,'划线价更高的店总是更划算','先比真实总价，再看自己的预算'],
  20:[0,'钱多了 ¥7，买这篮东西还差 ¥3','钱多了 ¥7，买这篮东西刚好够'],
  21:[1,'今天的 ¥60','今天的 ¥40'],
  22:[0,'按图书归位的效果验收','只按放回书架的本数验收'],
}
const labs={
  budget:{title:'分配零花钱',img:'wallet',hint:'用示例金额安排花用、存下与分享，留一点未分配的钱也可以。',lesson:2,
    fields:[['手里有（元）',30],['花用（元）',18],['存下（元）',12],['分享（元）',0]],
    run:(total,spend,save,give)=>{const left=total-spend-save-give;return [left<0?'超出预算':'还可分配',Math.abs(left),left<0?'试着调小一项金额，直到预算够用。':'分配是一项计划。你可以给任何一项留 ¥0。',left>=0]}},
  goal:{title:'心愿还要攒多久？',img:'phones',hint:'改一改每周存下的钱，看达成日期怎么变。暂不计息。',lesson:4,
    fields:[['目标价格（元）',160],['已经预留（元）',60],['每周存入（元）',25]],
    run:(price,saved,weekly)=>{const gap=Math.max(0,price-saved);return ['预计还要',!gap?'0 周':weekly?Math.ceil(gap/weekly)+' 周':'先定每周计划','还差 '+money(gap)+'。按每周都存入计算。',!gap||weekly>0]}},
  spend:{title:'先买这个，心愿会怎样？',img:'skate',hint:'用「购买前」和「购买后」两组数字做选择。',lesson:3,
    fields:[['现在有（元）',80],['这次想花（元）',20],['心愿价格（元）',160]],
    run:(cash,price,goal)=>['买后余额',cash-price,'心愿原来还差 '+money(Math.max(0,goal-cash))+'，买后还差 '+money(Math.max(0,goal-cash+price))+'。'+(price>cash?'这次购买超出余额。':'这个选择值得吗？说说你的理由。'),price<=cash]},
  compare:{title:'比一比到手价',img:'palette',hint:'同款同数量商品，把运费也算进去。',lesson:6,
    fields:[['甲店售价（元）',24],['甲店运费（元）',8],['乙店售价（元）',29],['乙店运费（元）',0]],
    run:(a,shipA,b,shipB)=>{const x=a+shipA,y=b+shipB;return ['哪家更便宜',x===y?'一样贵':x<y?'甲店':'乙店','甲店 '+money(x)+'，乙店 '+money(y)+'，相差 '+money(Math.abs(x-y))+'。']}},
  reserve:{title:'给意外留一点钱',img:'house',hint:'试算付完这笔钱后，还能不能留足备用钱。',lesson:7,
    fields:[['现在有（元）',80],['想买的东西（元）',70],['想留作备用（元）',20]],
    run:(cash,price,reserve)=>['付完还剩',cash-price,cash-price>=reserve?'够留作备用。':'距离备用目标还差 '+money(reserve-(cash-price))+'，你可以少花一些或晚点买。']},
  risk:{title:'到那天，钱够用吗？',img:'watch',hint:'试试哪种方案能在用钱那天凑齐目标。A 到期拿 ¥100，B 可能拿 ¥120 或 ¥80。',lesson:13,
    fields:[['到期要用（元）',100],['比较的方案',0,['A · 固定结果','B · 有高有低']]],
    run:(need,plan)=>{const low=plan?8000:10000,high=plan?12000:10000;return ['到期可能拿到',plan?short(low)+'–'+short(high):low,low>=need?'在这些结局里都够用。':'遇到较差结果时，还差 '+money(need-low)+'。想想这笔钱能不能少。']}},
  mix:{title:'给小摊分散风险',img:'blocks',hint:'有 ¥30 备货。分给冰饮和热饮后，剩余的钱买书签。每一元备货按示例回款。',lesson:14,
    fields:[['冰饮（元）',10],['热饮（元）',10],['发生什么事',0,['天气降温','书签滞销','义卖取消']]],
    run:(cold,hot,event)=>{const books=3000-cold-hot;if(books<0)return ['超出预算',-books,'冰饮和热饮加起来最多 ¥30。',false];const value=event===0?Math.round(cold*.5+hot*1.5+books*1.2):event===1?Math.round((cold+hot)*1.3+books*.5):0;return ['预计共收回',value,'书签用了 '+money(books)+'。扣掉 ¥30 的备货费后，'+(value>=3000?'多了 ':'少了 ')+money(Math.abs(value-3000))+'。结果取决于哪些商品会一起受影响。']}},
  fees:{title:'费用越久差多少？',img:'plant',hint:'两种方案都从 ¥100 开始，假设每年扣费前涨 5%，费用按年初金额算。',lesson:15,
    fields:[['比较几年',10,'years'],['A 每年费用（%）',1,'rate'],['B 每年费用（%）',2,'rate']],
    run:(years,a,b)=>{const end=fee=>Math.round(10000*(1+(500-fee)/10000)**years);const x=end(a),y=end(b);return ['期末差额',Math.abs(x-y),'A 剩 '+money(x)+'，B 剩 '+money(y)+'。这里假定每年同样增长，现实回报会变化。']}},
  decision:{title:'先决定，再看天气',img:'house',hint:'往年晴天时操场更热闹，两队都只有 ¥30 备货。想好你的理由再看结局。',lesson:16,
    fields:[['我想去哪里',0,['操场','室内']],['当天情形',0,['晴天','突然下雨']]],
    run:(place,rain)=>['当天模拟收入',[[4800,1200],[3600,3000]][place][rain],(rain?'这次下了雨。':'这次是晴天。')+'评价原来的决定时，先看看你当时知道什么。什么新证据会让你改计划？']},
  prices:{title:'钱变多，东西买得起吗？',img:'backpack',hint:'改目标的未来价格，同时看余额、目标和差额。',lesson:20,
    fields:[['原有的钱（元）',100],['未来有（元）',107],['目标未来价格（元）',110]],
    run:(now,later,goal)=>[later>=goal?'买完后还剩':'距离目标还差',Math.abs(later-goal),'比原来'+(later>=now?'多了 ':'少了 ')+money(Math.abs(later-now))+'。目标价格也是计划的一部分。']},
  market:{title:'我的书签小摊',img:'books',hint:'开摊有 ¥30。每张书签材料费 ¥2。利润和今天收到现金要分开算。',lesson:18,
    fields:[['做了几张',10,'count'],['卖了几张',10,'count'],['每张售价（元）',4],['什么时候收款',1,['今天','下周']]],
    run:(made,sold,price,later)=>{const cost=made*200;if(sold>made||cost>3000)return ['调整备货','先改数量','销量不能超过做出的数量，材料费不能超过 ¥30。',false];const revenue=sold*price,received=later?0:revenue;return ['今天手头现金',3000-cost+received,'利润 '+money(revenue-sold*200)+'，已收 '+money(received)+'，应收 '+money(revenue-received)+'，库存 '+(made-sold)+' 张。利润只扣已卖出的书签材料费。']}},
  value:{title:'书签机值多少钱？',img:'robot',hint:'未来的钱折回今天再加起来。机器开价 ¥60，练习折现率为 10%。',lesson:21,
    fields:[['明年净收入（元）',44],['后年净收入（元）',44]],
    run:(first,second)=>{const val=Math.round(first/1.1+second/1.21);return ['折回今天的价值',val,'比 ¥60 开价'+(val>=6000?'高 ':'低 ')+money(Math.abs(val-6000))+'。试着把第二年收入改为 ¥0。']}}
}
const lessonLab={2:'budget',3:'spend',4:'goal',6:'compare',7:'reserve',10:'budget',11:'market',13:'risk',14:'mix',15:'fees',16:'decision',17:'spend',18:'market',19:'compare',20:'prices',21:'value'}
const badges=[
  ['会做计划','试过预算和心愿',['budget','goal'],'star'],
  ['会比价格','试过同款比价',['compare'],'trophy'],
  ['会对账','完成到账和预扣题',['lesson-1','lesson-9'],'wallet'],
  ['会看风险','试过期限和分散',['risk','mix'],'blocks'],
]
const study=c=>Array.isArray(c.study)?c.study:[]
function learnDone(c,key){
  const previous=study(c)
  if(previous.includes(key))return
  c.study=[...previous,key]
  save()
}
let classView=0
function learningPage(c){
  const done=study(c), read=lessons.filter(l=>done.includes('lesson-'+l.id)).length
  const next=lessons.find(l=>!done.includes('lesson-'+l.id))||lessons[0]
  const card=l=>`<button type="button" class="lesson-card" data-go="lesson:${l.id}">${art(lessonIcons[l.id-1])}<span class="lesson-copy"><small>第 ${String(l.id).padStart(2,'0')} 课</small><b>${esc(l.title)}</b></span><span class="lesson-end">${icon(done.includes('lesson-'+l.id)?'check':'next')}</span></button>`
  return `<div class="learn-shell">
  <section class="class-hero"><div class="class-intro"><p class="class-kicker">财商小课堂</p><h2>把每一笔钱，<br>变成一次小发现。</h2><p class="class-lede">先猜，再动手，看看计划怎么变。</p>${action('lesson:'+next.id,read===22?'重温课程':read?'继续学习':'开始第一课')}</div>
  <div class="class-art">${art('books','class-books')}${art('plant','class-plant')}${art('star','class-star')}</div>
  <div class="class-progress"><strong>${read}<small> / 22 课</small></strong><progress aria-label="已完成课程" max="22" value="${read}"></progress></div></section>
  <div class="class-tabs" aria-label="课堂分区">${['基础课','进阶课','动手练','徽章'].map((s,i)=>`<button type="button" data-go="learnview:${i}" aria-pressed="${classView===i}">${s}</button>`).join('')}</div>
  <section aria-labelledby="class-section"><div class="class-section-heading"><h2 id="class-section">${['从生活里的钱开始','像大人一样想问题','动手试一试','我的学习徽章'][classView]}</h2><p class="sub">${['12 课 · 从收入和心愿到小摊与借款','10 课 · 分散、费用、利润和折现','练习使用示例金额，家庭账本保持原样。','完成指定练习就能点亮徽章。'][classView]}</p></div>
  <div class="class-grid">${classView<2?lessons.filter(l=>(l.id>12)===Boolean(classView)).map(card).join(''):
    classView===2?Object.entries(labs).map(([key,l])=>`<button type="button" class="lesson-card lab-card" data-go="lab:${key}">${art(l.img)}<span class="lesson-copy"><small>${done.includes(key)?'已练习':'模拟练习'}</small><b>${l.title}</b></span><span class="lesson-end">${icon('next')}</span></button>`).join(''):
    badges.map(([name,hint,required,img])=>{const on=required.every(key=>done.includes(key));return `<article class="lesson-card badge-card${on?' unlocked':''}">${art(img)}<div class="lesson-copy"><small>${on?'已点亮':'待点亮'}</small><b>${name}</b><p>${hint}</p></div></article>`}).join('')
  }</div></section></div>`
}
function lessonDialog(c,l){
  const quiz=advancedChecks[l.id], correct=quiz?quiz[0]:l.answer, choices=quiz?quiz.slice(1):l.options
  modal(esc(l.title),`<div class="class-dialog"><div class="lesson-story">${art(lessonIcons[l.id-1])}<p>${esc(l.story)}</p></div>
    ${l.idea?`<p class="lesson-idea">${esc(l.idea)}</p>`:''}<h3>想一想</h3><p>${esc(l.question)}</p>
    <div class="lesson-answers" role="group" aria-label="选择最符合情境的说法">${choices.map((s,i)=>`<button type="button" aria-pressed="false" value="${i}"><span>${'ABC'[i]}</span>${esc(s)}</button>`).join('')}</div>
    <div id="lesson-feedback" aria-live="polite"></div>
    ${l.practice?`<details><summary>${l.id>12?'再想一步':'试一试'}</summary><p>${esc(l.practice)}</p></details>`:''}
    <div class="lesson-follow">${lessonLab[l.id]?action('lab:'+lessonLab[l.id],'去做对应练习','secondary'):l.id===5?action('forecast','打开复利试算','secondary'):[1,9].includes(l.id)?action('ledger','去我的账本','secondary'):''}${l.id<22?action('lesson:'+(l.id+1),'下一课','more'):''}</div></div>`)
  dialog.querySelector('.lesson-answers').onclick=e=>{
    const selected=e.target.closest('button')
    if(!selected)return
    const right=Number(selected.value)===correct
    dialog.querySelectorAll('.lesson-answers button').forEach(b=>{b.className='';b.setAttribute('aria-pressed',b===selected)})
    selected.className=right?'correct':'incorrect'
    $('#lesson-feedback').innerHTML=right?'<details open class="lesson-explain"><summary>答对了 · 看看为什么</summary><p>'+esc(l.feedback)+'</p></details>':'<p class="lesson-retry">再想一想，换个答案试试。</p>'
    if(right){learnDone(c,'lesson-'+l.id);if(page==='learn')render()}
  }
}
function labDialog(c,key){
  const lab=labs[key]
  const input=([label,initial,type])=>`<label>${label}${Array.isArray(type)?
    `<select>${type.map((s,j)=>`<option value="${j}" ${j===initial?'selected':''}>${s}</option>`).join('')}</select>`:
    `<input required type="number" min="${type==='years'?1:0}" max="${type==='years'?50:type==='count'?100:type==='rate'?100:999999}" step="${type==='years'||type==='count'?1:.01}" inputmode="decimal" value="${initial}">`}</label>`
  modal(lab.title,`<div class="class-dialog"><div class="lesson-story">${art(lab.img)}<p>${lab.hint}</p></div>
    <div class="lab-inputs">${lab.fields.map(input).join('')}</div><div id="lab-result" class="lab-result" aria-live="polite"></div>
    <div class="lesson-follow"><button type="button" id="lab-finish" class="primary">完成这次练习</button>${action('lesson:'+lab.lesson,'看相关短课','more')}</div>
    <p class="sub">练习金额仅用于模拟。</p></div>`)
  const fields=[...dialog.querySelectorAll('.lab-inputs input,.lab-inputs select')]
  const finish=$('#lab-finish')
  let tried=false
  function calculate(){
    if(fields.some(f=>!f.checkValidity())){$('#lab-result').textContent='请填入有效的金额或数量。';finish.disabled=true;return}
    const values=fields.map((f,i)=>{const type=lab.fields[i][2];return Array.isArray(type)||type==='years'||type==='count'?Number(f.value):Math.round(Number(f.value)*100)})
    const [label,value,hint,valid=true]=lab.run(...values)
    $('#lab-result').innerHTML=`<span>${label}</span><strong>${typeof value==='number'?money(value):value}</strong><p>${hint}</p>`
    finish.disabled=!valid||!tried||study(c).includes(key)
    finish.textContent=study(c).includes(key)?'练习已完成':'完成这次练习'
  }
  dialog.querySelector('.lab-inputs').oninput=()=>{tried=true;calculate()}
  finish.onclick=()=>{learnDone(c,key);calculate();if(page==='learn')render();notify('已记录学习进度')}
  calculate()
}
function learningAction(cmd,id,c){
  if(cmd==='learn'){classView=0;go('learn');return true}
  if(cmd==='learnview'&&page==='learn'){classView=Number(id);render();return true}
  if(cmd==='lesson'&&lessons[Number(id)-1]){lessonDialog(c,lessons[Number(id)-1]);return true}
  if(cmd==='lab'&&Object.hasOwn(labs,id)){labDialog(c,id);return true}
  return false
}

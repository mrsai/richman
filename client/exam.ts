export const requiredLabs = ['budget','goal','spend','compare','reserve','risk','mix','fees','decision','prices','market','value']
export const unlocked = (done:string[]) => requiredLabs.every(id=>done.includes(id))

const paper: [string,string[],number][] = [
  ['有 30 元，花用 16 元，存下 10 元，还能分配多少？',['6 元','4 元','14 元'],1],
  ['想在 6 周后攒够 90 元，从零开始每周要存多少？',['15 元','10 元','20 元'],0],
  ['只够买一本书或一个球，选书的机会成本是什么？',['书的页数','剩余零钱','放弃买球的机会'],2],
  ['同一支笔，甲店 8 元另收运费 3 元，乙店 10 元包邮。哪家总价低？',['甲店','乙店','一样'],1],
  ['哪笔支出最适合用应急金？',['新款玩具','限量贴纸','修理突然损坏的眼镜'],2],
  ['有人要你的验证码换免费游戏币，怎么办？',['拒绝并告诉家长','只发一半','先试一次'],0],
  ['两种商品的销量受不同因素影响，分开进货有什么好处？',['保证赚钱','减少对一种商品的依赖','消除所有成本'],1],
  ['卖出 50 元，材料 20 元，摊位费 8 元，利润是多少？',['30 元','42 元','22 元'],2],
  ['明天可能下雨，今天怎样决定冷饮进货量？',['比较晴雨两种情况下的盈亏','只看晴天销量','忽略剩货成本'],0],
  ['零钱从 10 元涨到 12 元，面包从 2 元涨到 3 元，能买的数量怎样变？',['更多','更少','不变'],1],
  ['小摊降价后销量增加，怎样判断利润有没有增加？',['比较两次收入扣除成本后的余额','只看销量','只看单价'],0],
  ['按年折现率 10%，一年后收到的 110 元今天值多少？',['110 元','121 元','100 元'],2],
  ['本金 200 元，年利率 5%，一年单利是多少？',['5 元','10 元','20 元'],1],
  ['余额 60 元，已冻结 25 元，可用多少？',['35 元','60 元','85 元'],0],
  ['借 40 元，到期还 44 元，借款成本是多少？',['44 元','40 元','4 元'],2],
  ['哪项属于实际已收到的收入？',['已到账的任务奖励','还没通过的申请','下月预计零花钱'],0],
  ['每月收 2 元服务费，半年合计多少？',['6 元','12 元','24 元'],1],
  ['预算超了，哪项可以优先推迟？',['上学车费','必要的午餐','收藏卡片'],2],
  ['拿出 5 元分享后，记账时怎么处理？',['记为收入','记录支出并减少可用钱','余额不变'],1],
  ['想知道钱花在哪里，哪种记录最有用？',['每天记下用途和金额','只记月底余额','只记最大一笔'],0],
]
export const questions = paper.map(([text,options],i)=>({id:'q'+(i+1),text,options}))
export function grade(answers:number[]):number|null {
  if(!Array.isArray(answers)||answers.length!==paper.length) return null
  let score=0
  for(let i=0;i<paper.length;i++){
    const a=answers[i]
    if(!Number.isInteger(a)||a<0||a>=paper[i][1].length) return null
    if(a===paper[i][2]) score+=5
  }
  return score
}
export const rewardLevels = [
  {min:0,cents:0}, {min:85,cents:5000}, {min:90,cents:12000}, {min:95,cents:22000}, {min:100,cents:50000},
]
export const rewardCents = (score:number) => rewardLevels.reduce((amount,level)=>score>=level.min?level.cents:amount,0)
export type ExamState = {unlocked:boolean,bestScore:number|null,rewardCents:number,taskId:string|null,status:'none'|'submitted'|'pending'|'completed'|'withdrawn'}

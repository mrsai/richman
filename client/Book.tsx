import { Image, signal, Text, View } from 'nsh'
import { Button } from 'nsh/base'
import { pressed, Action, Art, card, heading, Icon, money, muted, Progress, rate, Thumb, between, desktop, detail, itemTitle, listRow, Count, More, number, Segment, shade, short, small, tiny, wide } from './design'
import type { ChildTask, LedgerEntry, Wish } from './api'

export const taskStatus = { pending: '进行中', submitted: '待验收', completed: '已完成', withdrawn: '已撤销' }
export const categories = [
  { id: 'chore', label: '家务', image: 'clean' }, { id: 'study', label: '学习', image: 'books' },
  { id: 'sport', label: '运动', image: 'ball' }, { id: 'habit', label: '习惯', image: 'plant' },
  { id: 'other', label: '其他', image: 'star' },
]
const kinds: Record<string,string> = {
  opening_balance: '期初', deposit: '存入', task_reward: '奖励', interest: '利息',
  withdrawal: '支出', transfer_to_principal: '内部划转', reversal: '撤销记账',
}
export const wishLibrary: Record<string,Record<string,string>> = {
  '运动':{ball:'篮球',soccer:'足球',tennis:'网球',volleyball:'排球',baseball:'棒球',football:'橄榄球',shuttle:'羽毛球',paddle:'乒乓球拍',bike:'自行车',roller:'轮滑鞋',scooter:'滑板车',racket:'网球拍',goggles:'泳镜',skate:'滑板'},
  '数码':{phones:'耳机',camera:'相机',phone:'手机',laptop:'笔记本电脑',tablet:'平板电脑',watch:'智能手表',console:'游戏机',speaker:'音箱'},
  '穿搭':{hoodie:'卫衣',shirt:'T 恤',dress:'连衣裙',jacket:'羽绒服',shoes:'运动鞋',cap:'棒球帽',backpack:'背包',boots:'雨靴',beanie:'毛线帽',glasses:'墨镜',scarf:'围巾',jeans:'牛仔裤'},
  '玩乐':{gift:'礼物',bear:'小熊',car:'赛车',blocks:'积木',robot:'机器人',guitar:'吉他',palette:'调色盘',books:'书本'},
}

export function BalanceCard(props: {
  title: string; cents: number; summary: string; ppm?: number
  first: string; hideFirst?: boolean; doFirst: () => void; second: string; doSecond: () => void
}) {
  const hidden = signal(false)
  const size = () => tiny()?32:small()?36:desktop()?52:42
  const isChild = () => props.ppm!==undefined
  return <View class="relative justify-between text-white" style={{
    height:tiny()?180:small()?196:!wide()?220:desktop()?268:240,borderRadius:wide()?27:23,
    paddingHorizontal:tiny()?16:small()?20:desktop()?34:22,paddingVertical:tiny()?16:small()?20:desktop()?31:22,
    backgroundColor:'#9079fb',boxShadow:'0 10px 26px #7650ea28',
    backgroundImage:'radial-gradient(ellipse at 90% 10%, #bbabff88, transparent 60%), linear-gradient(119deg, #8074fa, #a084fc 65%, #b595ff)'}}>
    <View class="absolute inset-0 overflow-hidden" style={{borderRadius:wide()?27:23}}>
      <View class="absolute rounded-full bg-[#ffffff11]" style={{width:'74%',height:'146%',left:'54%',top:'27%'}}/>
      <View class="absolute rounded-full bg-[#ffffff11]" style={{width:'92%',height:'179%',left:'58%',top:'-5%'}}/>
    </View>
    <Art name="pig" class="absolute" style={{right:wide()?'1.6%':small()?'1.5%':'1%',bottom:tiny()?'12%':small()?'10%':wide()?'3%':'5%',height:wide()?'106%':'95%',width:small()?'46%':'50%',filter:'drop-shadow(0px 15px 10px #6436a633)'}} />
    <View>
      <View class="flex-row items-center" style={{gap:tiny()?0:small()?4:10}}>
        <Text class="font-semibold text-white" style={{fontSize:tiny()?13:small()?14:16,lineHeight:small()?21:24}}>{props.title}</Text>
        <If when={isChild()}>
          <Button activeStyle={pressed} hitSlop={11} class="p-[3px]" accessibilityLabel={hidden()?'显示余额':'隐藏余额'} onPress={()=>hidden.set(!hidden())}>
            <Icon name={hidden()?'hide':'eye'} tone="#ffffff" size={19}/>
          </Button>
          <View class="rounded-full bg-[#51329b61] py-1" style={{paddingHorizontal:tiny()?5:small()?7:10}}>
            <Text class="font-semibold text-white" style={{fontSize:small()?11:13,lineHeight:small()?17:20}}>{'年利率 '+rate(props.ppm??0)}</Text>
          </View>
        </If>
      </View>
      <View class="my-[3px] flex-row items-center gap-[4px]" style={{height:size()*1.35}}>
        <Text style={{...number,fontSize:size()*.65,color:'#ffffff',marginTop:size()*.24}}>¥</Text>
        <Text class="text-white" style={{...number,fontSize:size(),letterSpacing:-1.7}}>{hidden()?'••••':(props.cents/100).toFixed(2)}</Text>
      </View>
      <Text class="text-white" style={{fontSize:tiny()?11:isChild()?small()?12:14:15,lineHeight:small()&&isChild()?18:22,maxWidth:tiny()?'54%':'65%'}}>{hidden()?'金额已隐藏':props.summary}</Text>
    </View>
    <View class="flex-row" style={{gap:small()?9:14}}>
      <Each of={props.hideFirst?[props.second]:[props.first,props.second]} key={(text:string)=>text}>{(text,index)=>
        <Button activeStyle={pressed} class="flex-row items-center justify-center" onPress={()=>index()||props.hideFirst?props.doSecond():props.doFirst()}
          style={{gap:small()?4:7,minWidth:tiny()?63:small()?72:desktop()?112:91,height:small()?38:44,borderRadius:small()?13:15,backgroundColor:index()||props.hideFirst?'#ffffff30':'#ffffff',borderWidth:index()||props.hideFirst?1:0,borderColor:'#ffffff7a'}}>
          <If when={!props.hideFirst&&(!index()||isChild())}><Icon name={index()?'out':'plus'} size={small()?17:21} tone={index()?'#ffffff':'#7056df'}/></If>
          <Text class="font-semibold" style={{fontSize:small()?14:16,color:index()||props.hideFirst?'#ffffff':'#7056df'}}>{text()}</Text>
        </Button>}
      </Each>
    </View>
  </View>
}

export function WishCard(props: { wish: Wish; photo?: string; balance: number; available: number; preview?: boolean; seeAll?: () => void; edit?: () => void; remove?: () => void; redeem?: () => void; cancel?: () => void; choices?: Wish[]; selected?: number; select?: (index:number) => void; tone?: number }) {
  const saved = () => props.wish.status === 'redeemed' ? props.wish.targetCents : Math.min(props.balance, props.wish.targetCents)
  const pct = () => Math.floor(1000 * saved() / props.wish.targetCents) / 10
  const done = () => props.wish.status==='redeemed'
  const palette = [
    ['#f2eeff','#eae4ff','#574592','#9274ef'],['#e4f9f0','#d4f5e7','#206354','#38bc95'],
    ['#ffeede','#ffe4cf','#964424','#f69256'],['#ffecf3','#ffe0ec','#884365','#eb75a0'],
  ]
  const colors = () => palette[(props.tone??0)%4]
  const accent = () => colors()[2]
  const art = () => ({top:props.preview?'28%':small()?'33%':'32%',height:props.preview?wide()?'30%':'25%':small()?'32%':'34%',
    right:small()?props.preview?'12%':'10%':'9%',width:small()?'30%':'33%',filter:'drop-shadow(1px 9px 6px #7971c148)'} as const)
  return <View class="relative overflow-hidden" style={{
    backgroundColor:colors()[1],borderRadius:wide()?27:23,boxShadow:'0 8px 26px #658bb41a',
    backgroundImage:'radial-gradient(circle at 86% 42%, #ffffff48 16%, transparent 16.4%), radial-gradient(circle at 86% 42%, #ffffff30 25%, transparent 25.4%), linear-gradient(115deg, '+colors()[0]+', '+colors()[1]+')',
    minHeight:props.preview?small()?190:!wide()?202:desktop()?268:240:wide()?245:200,
    paddingHorizontal:small()?18:desktop()?30:22,paddingTop:!wide()?18:desktop()?26:22,paddingBottom:small()?18:!wide()?20:desktop()?26:22}}>
    <If when={props.photo} else={<Art name={props.wish.image} class="absolute" style={{...art(),transform:props.preview?'rotate(0deg)':'rotate(12deg)'}}/>}>
      <Image class="absolute rounded-[18px] border-4 border-white" style={{...art(),right:'10%',width:'auto',maxWidth:'30%',aspectRatio:1,objectFit:'cover'}} src={props.photo}/>
    </If>
    <View class={between} style={{alignItems:props.preview?'center':'flex-start'}}>
      <Text class={heading()+' flex-1'} style={{numberOfLines:2}}>{props.preview?'我的心愿':props.wish.title}</Text>
      <If when={props.preview} else={
        <If when={!done()&&!props.wish.pending&&props.available>=props.wish.targetCents} else={
          <View class="rounded-full bg-[#ffffffa8] px-3 py-[5px]"><Text class="text-[13px] font-semibold leading-5" style={{color:accent()}}>{done()?'已兑换':props.wish.pending?'待家长给钱':pct()===100?'可用余额不足':'积攒中'}</Text></View>
        }>
          <Button activeStyle={pressed} class="min-h-[38px] justify-center rounded-[13px] bg-[#7961ed] px-[15px]" onPress={()=>props.redeem?.()}><Text class="text-[14px] font-semibold text-white">申请兑换</Text></Button>
        </If>
      }><More press={()=>props.seeAll?.()} color={accent()}/></If>
    </View>
    <If when={!props.preview&&!done()}>
      <View class="mt-[10px] flex-row gap-[15px]">
        <If when={props.wish.pending} else={<View class="flex-row gap-[15px]">
          <Button activeStyle={pressed} hitSlop={{top:8,bottom:8,left:6,right:6}} onPress={()=>props.edit?.()}><Text class="text-[13px] font-medium leading-[19.5px]" style={{color:accent()}}>编辑</Text></Button>
          <Button activeStyle={pressed} hitSlop={{top:8,bottom:8,left:6,right:6}} onPress={()=>props.remove?.()}><Text class="text-[13px] font-medium leading-[19.5px]" style={{color:accent()}}>删除</Text></Button>
        </View>}><Action label="撤回兑换申请" tone="plain" color={accent()} press={()=>props.cancel?.()}/></If>
      </View>
    </If>
    <View class="flex-1" style={{justifyContent:props.preview?'center':'flex-start',paddingVertical:props.preview?0:wide()?18:10}}>
      <If when={props.preview}><Text class="max-w-[62%] font-bold text-[#202338]" style={{numberOfLines:1,fontSize:wide()?23:19,lineHeight:wide()?35:29}}>{props.wish.title}</Text></If>
      <View class="max-w-[62%] flex-row items-baseline" style={{marginTop:wide()?6:1,gap:props.preview?4:7}}>
        <Text class="text-[#514f66]" style={{fontSize:!props.preview&&!small()?16:14,lineHeight:21}}>{done()?'已兑换':props.wish.pending?'待家长确认给钱':pct()>=100?'已达成目标！':'还差'}</Text>
        <If when={pct()<100&&!props.wish.pending}><Text class="shrink font-bold" style={{fontSize:props.preview||tiny()?17:small()?19:23,lineHeight:props.preview?26:small()?29:35,color:accent()}}>{money(props.wish.targetCents-saved())}</Text></If>
      </View>
    </View>
    <View class={between}>
      <Text class="text-[#514f66]" style={{fontSize:wide()?14:13}}><Text style={number}>{money(saved())}</Text>{' / '+short(props.wish.targetCents)}</Text>
      <Text style={{...number,fontSize:17,lineHeight:26,color:accent()}}>{pct()+'%'}</Text>
    </View>
    <View style={{marginTop:wide()?10:6}}><Progress value={pct()} height={wide()?11:9} color={colors()[3]}/></View>
    <If when={props.preview&&!!props.choices?.length}>
      <View class="flex-row flex-wrap justify-center" style={{marginTop:wide()?11:5,marginBottom:-12}}>
        <Each of={props.choices??[]} key={(wish:Wish)=>wish.id}>{(goal,index)=><Button activeStyle={pressed} hitSlop={{top:10,bottom:10,left:3,right:3}} class="h-4 justify-center" accessibilityLabel={goal().title} onPress={()=>props.select?.(index())}><View class="h-[7px] rounded-full" style={{width:index()===props.selected?21:8,backgroundColor:index()===props.selected?colors()[3]:'#ffffff'}}/></Button>}</Each>
      </View>
    </If>
  </View>
}

export function TaskList(props: {
  items: ChildTask[]; filters?:{status:number;source:number}; preview?: boolean; busy: boolean; seeAll?: () => void
  submit?: (id:string) => void; revoke?: (id:string) => void; childName?: (id:string) => string
  review?: (id:string,approve:boolean)=>void
}) {
  const filter=signal(props.filters?.status??0)
  const choices=['pending','submitted','completed','withdrawn'] as const
  const source=signal(props.filters?.source??0)
  const filtered=() => props.preview
    ? props.items.filter(item=>item.status==='pending'||item.status==='submitted')
    : props.items.filter(item=>(!filter()||item.status===choices[filter()-1])&&(!source()||item.origin===(source()===1?'parent':'child')))
  const shown=()=>props.preview?filtered().slice(0,3):filtered()
  return <View class={card()} style={{boxShadow:shade}}>
    <If when={props.preview} else={
      <View>
        <If when={!!props.revoke}>
          <View class={between+' mb-[18px] flex-wrap'}>
            <Text class={heading()}>任务管理</Text>
            <Segment labels={['全部','家长发布','孩子自发']} selected={source()} select={i=>{source.set(i);if(props.filters)props.filters.source=i}}/>
          </View>
        </If>
        <Segment labels={['全部',...Object.values(taskStatus)]} selected={filter()} select={i=>{filter.set(i);if(props.filters)props.filters.status=i}} flow={!!props.revoke}/>
      </View>
    }>
      <View class={between+' mb-[10px]'}>
        <View class="flex-row items-center gap-[7px]"><Text class={heading()}>我的任务</Text><Count value={filtered().length}/></View>
        <More press={()=>props.seeAll?.()}/>
      </View>
    </If>
    <If when={!shown().length}><Text class={muted()+' py-8 text-center'}>{props.preview?'今天的任务都完成了':props.revoke?'这里还没有任务':'暂无任务'}</Text></If>
    <Each of={shown()} key={(item:ChildTask)=>item.id}>{(task,index)=>
      <View class="flex-row flex-wrap items-center" style={listRow(index()===shown().length-1)}>
        <Thumb name={taskCategory(task()).image}/>
        <View class="flex-1" style={{minWidth:props.revoke?small()?100:128:0}}>
          <Text class={itemTitle()}>{task().title}<If when={!!props.revoke}><Text class="text-[#e8892b]" style={{...number,fontSize:small()?14:desktop()?18:16}}>{' '+short(task().rewardCents)}</Text></If></Text>
          <Text class={detail()}>{[props.childName?.(task().id)??taskCategory(task()).label,task().origin==='child'?(props.submit?'自己发起':'孩子自发'):'家长发布',props.revoke?taskStatus[task().status]:null].filter(Boolean).join(' · ')}</Text>
          <If when={task().rejectReason}><Text class={detail()} style={{color:'#b93a53'}}>{'重做 · '+task().rejectReason}</Text></If>
        </View>
        <If when={!!props.submit}>
          <Text class="text-[#e8892b]" style={{...number,fontSize:small()?14:desktop()?18:16,marginRight:desktop()?7:0}}>{(task().status==='completed'?'+':task().status==='submitted'?'待发 ':'')+short(task().rewardCents)}</Text>
          <View style={{width:small()?68:desktop()?90:78}}>
            <If when={task().status==='pending'}><Action compact label={task().rejectReason?'重新提交':'去完成'} disabled={props.busy} press={()=>props.submit?.(task().id)}/></If>
            <If when={task().status==='completed'}><View class="flex-row items-center justify-center gap-1"><Icon name="check" size={small()?14:21} tone="#129d7b"/><Text class="font-semibold text-[#129d7b]" style={{fontSize:small()?12:14}}>已完成</Text></View></If>
            <If when={task().status==='submitted'}><View class="items-center justify-center rounded-[11px] bg-[#f1f3f8]" style={{height:small()?36:43}}><Text class="text-[#707891]" style={{fontSize:small()?12:14}}>待验收</Text></View></If>
            <If when={task().status==='withdrawn'}><Text class={muted()+' text-center'}>已撤销</Text></If>
          </View>
        </If>
        <If when={!!props.revoke&&(task().status==='pending'||task().status==='submitted')}>
          <View class="ml-auto flex-row items-center justify-end" style={{gap:small()?6:desktop()?10:7,width:small()&&task().status==='submitted'?'100%':'auto'}}>
            <Action label="撤销" tone="plain" press={()=>props.revoke?.(task().id)}/>
            <If when={task().status==='submitted'&&!!props.review}>
              <Action compact label="打回" tone="danger" press={()=>props.review?.(task().id,false)}/>
              <Action compact label="验收发奖" primary press={()=>props.review?.(task().id,true)}/>
            </If>
          </View>
        </If>
      </View>}
    </Each>
  </View>
}

export const taskCategory=(task?:Pick<ChildTask,'category'>)=>categories.find(item=>item.id===task?.category)??categories[4]

const income = (entry:LedgerEntry) => entry.kind === 'task_reward' ? entry.earnings : entry.kind === 'interest' ? entry.principal : 0
export const earnedOn = (entries:LedgerEntry[], date:string) => entries.reduce((sum,entry) => sum + (entry.date === date ? income(entry) : 0),0)

export function Trend(props: { entries: LedgerEntry[]; balance: number; today: string }) {
  const mode=signal(0)
  const modes=['每日收入','余额','累计收入']
  const days=() => Array.from({length:7},(_,i) => {
    if(!props.today)return ''
    const date=new Date(props.today+'T12:00:00Z')
    date.setUTCDate(date.getUTCDate()-6+i)
    return date.toISOString().slice(0,10)
  })
  const values=() => days().map(date=>{
    if(mode() === 0)return earnedOn(props.entries,date)
    if(mode() === 1)return props.balance - props.entries.reduce((sum,entry)=>sum+(entry.date>date?entry.principal+entry.earnings:0),0)
    return props.entries.reduce((sum,entry)=>sum+(entry.date<=date?income(entry):0),0)
  })
  const chart=() => {
    const series=values()
    const min=mode()===0?0:Math.min(...series)
    const step=Math.max(100,Math.ceil((Math.max(...series)-min)/300)*100)
    const floor=Math.max(0,Math.floor(min/step)*step)
    const points=series.map((value,index)=>[36+59*index,161-150*(value-floor)/(4*step)])
    let curve='M'+points[0].join(',')
    for(let i=1;i<points.length;i++) {
      const [x,y]=points[i]
      const mid=x-29.5
      curve+=' C'+mid+' '+points[i-1][1]+' '+mid+' '+y+' '+x+' '+y
    }
    const levels=Array.from({length:5},(_,i)=>'<text x="0" y="'+(165-i*37.5)+'">'+(floor+i*step)/100+'</text><path d="M36 '+(161-i*37.5)+'h354" stroke="#e5e6f2" stroke-dasharray="4 4"/>').join('')
    const bars=points.map(([x,y],i)=>'<rect x="'+(x-11)+'" y="'+Math.min(y,158)+'" width="22" height="'+Math.max(3,161-y)+'" fill="'+(i===6?'#7352e6':'#b5a6ff')+'" rx="6"/><text x="'+x+'" y="'+(y-7)+'" text-anchor="middle">'+series[i]/100+'</text>').join('')
    const line='<path d="'+curve+' L390 161 H36 Z" fill="url(#shade)"/><path d="'+curve+'" stroke="#8a72f3" stroke-width="3.5" fill="none" stroke-linecap="round"/>'
    const labels=points.map(([x,y],i)=>'<text x="'+x+'" y="188" text-anchor="middle">'+(i===6?'今天':days()[i].slice(5).replace('-','/'))+'</text>'+(mode()===0?'':'<circle cx="'+x+'" cy="'+y+'" r="'+(i===6?5:3.8)+'" fill="white" stroke="#866cf5" stroke-width="2.6"/>')).join('')
    return 'data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="-4 -8 418 204"><defs><linearGradient id="shade" x2="0" y2="1"><stop stop-color="#9d8aff" stop-opacity=".32"/><stop offset="1" stop-color="#a597ff" stop-opacity=".02"/></linearGradient></defs><g font-family="Arial,sans-serif" font-size="12" fill="#646a84">'+levels+(mode()===0?bars:line)+labels+'</g></svg>')
  }
  const change=()=>{
    const first=days()[0]
    return props.entries.reduce((sum,entry)=>entry.date<first?sum:sum+(mode()===1?entry.principal+entry.earnings:income(entry)),0)
  }
  return <View class={card()} style={{boxShadow:shade}}>
    <View class={between+' flex-wrap'}>
      <Text class={small()?'text-[17px] font-bold text-[#202338]':heading()}>财富走势</Text>
      <Segment chart labels={modes} selected={mode()} select={mode.set}/>
    </View>
    <View class="flex-row flex-wrap items-center gap-[9px]" style={{marginTop:small()?15:22,marginBottom:small()?6:2}}>
      <If when={mode()===0}><Text class={muted()}>今日</Text></If>
      <Text class="text-[26px] leading-[39px] text-[#202338]" style={number}>{money(values()[6])}</Text>
      <View class="flex-row items-center gap-[3px] rounded-lg bg-[#e2f9ef] px-2 py-1">
        <If when={change()>=0}><Icon name="up" tone="#129d7b" size={16}/></If>
        <Text class="text-[13px] font-semibold text-[#129d7b]">{'近 7 天 '+(change()>=0?'+':'−')+short(Math.abs(change()))}</Text>
      </View>
    </View>
    <View class="flex-1" />
    <Image class="w-full self-center" style={{marginTop:wide()?0:10,maxWidth:wide()?'100%':440,aspectRatio:418/204,objectFit:'contain'}} accessibilityLabel={'近七天'+modes[mode()]+'走势'} src={chart()}/>
  </View>
}

export function Sparkline(props: {entries: LedgerEntry[];balance:number;today:string}) {
  const source = () => {
    const values=Array.from({length:7},(_,i)=>{
      const date=new Date((props.today||new Date().toISOString().slice(0,10))+'T12:00:00Z')
      date.setUTCDate(date.getUTCDate()-6+i)
      const day=date.toISOString().slice(0,10)
      return props.balance-props.entries.reduce((sum,item)=>sum+(item.date>day?item.principal+item.earnings:0),0)
    })
    const low=Math.min(...values), range=Math.max(...values)-low||1
    return 'data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 90 40"><polyline stroke="#8872eb" stroke-width="3" stroke-linejoin="round" fill="none" points="'+values.map((value,i)=>[15*i,35-30*(value-low)/range].join(',')).join(' ')+'"/></svg>')
  }
  return <Image class="h-9 w-[20%] max-w-[90px]" style={{objectFit:'contain'}} accessibilityLabel="七天余额" src={source()} />
}

export function Records(props: { filters:{kind:string;period:number}; entries: LedgerEntry[]; today: string; photos: Record<string,string>; reverse?: (entry:LedgerEntry) => void }) {
  const filter=signal(props.filters.kind)
  const period=signal(props.filters.period)
  const menu=[['all','全部'],['income','收入'],['withdrawal','支出'],['deposit','存入'],['transfer_to_principal','转本金'],['interest','利息']]
  const labels=['全部时间','7 天','30 天']
  const visible=() => {
    const start=new Date(props.today+'T12:00:00Z')
    start.setUTCDate(start.getUTCDate()-(period()===1?6:29))
    const first=Number.isNaN(start.getTime())?'':start.toISOString().slice(0,10)
    return props.entries.filter(entry => (!period() || entry.date>=first) && (filter() === 'all' ||
      (filter() === 'income' ? income(entry)>0 : entry.kind === filter())))
  }
  const value=(entry:LedgerEntry) => entry.kind==='transfer_to_principal'
    ? '↔ ' + money(entry.principal)
    : (entry.principal+entry.earnings<0?'−':'+') + money(Math.abs(entry.principal+entry.earnings))
  return <View class={card()} style={{boxShadow:shade}}>
    <View class={between+' flex-wrap'}>
      <Text class={heading()}>收支明细</Text>
      <Segment labels={labels} selected={period()} select={i=>{period.set(i);props.filters.period=i}}/>
    </View>
    <View class="mt-[18px]"><Segment flow labels={menu.map(item=>item[1])} selected={menu.findIndex(item=>item[0]===filter())} select={index=>{props.filters.kind=menu[index][0];filter.set(props.filters.kind)}}/></View>
    <If when={!visible().length}><Text class={muted()+' py-8 text-center'}>所选范围暂无记录</Text></If>
    <Each of={visible()} key={(entry:LedgerEntry)=>entry.id}>{(entry,index)=>
      <View class="flex-row items-center" style={listRow(index()===visible().length-1)}>
        <Thumb name={entry().image??(entry().kind==='task_reward'?taskCategory(entry()).image:'wallet')} photo={props.photos[entry().image??'']}/>
        <View class="flex-1"><Text class={itemTitle()}>{entry().kind==='reversal'?entry().title.replace(/^冲正 · /,'撤销记账 · '):entry().title}</Text><Text class={detail()}>{entry().date+' · '+(kinds[entry().kind]??'其他记录')}</Text></View>
        <View class="items-end"><Text style={{...number,fontSize:15,color:entry().principal+entry().earnings>0?'#129d7b':'#202338'}}>{value(entry())}</Text>
          <If when={!!props.reverse&&entry().kind!=='reversal'&&entry().kind!=='interest'}><Action label="撤销记账" press={()=>props.reverse?.(entry())} tone="plain"/></If>
        </View>
      </View>}
    </Each>
  </View>
}

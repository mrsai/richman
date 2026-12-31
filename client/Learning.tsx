import { Haptics } from 'nsh/mobile'
import { createMotion, reduceMotion, signal, Text, View, windowSize } from 'nsh'
import { Button } from 'nsh/base'
import { pressed, Action, Art, between, Dropdown, Field, heading, Icon, money, muted, Popup, Progress, shade, short, small, wide } from './design'
import { advancedChecks, badges, labs, lessonIcons, lessonLab, lessons } from './course'

import { ApiError } from './api'
import { rewardCents, rewardLevels, questions, requiredLabs, unlocked, type ExamState } from './exam'

function Achievement(props:{text:string}){
  const pop=createMotion({enter:'popIn'})
  return <View class="mt-3 flex-row items-center gap-3 rounded-[16px] bg-[#fff4d7] p-3">
    <View style={reduceMotion()?{}:pop.style}><Art name="trophy" class="h-[42px] w-[42px]"/></View>
    <Text class="flex-1 text-[16px] font-bold leading-[23px] text-[#805016]">{props.text}</Text>
  </View>
}

const sections = ['基础课', '进阶课', '动手练', '徽章']

export function Learning(props: {
  section:number; selectSection:(index:number)=>void
  loadExam:()=>Promise<ExamState>
  submitExam:(answers:number[])=>Promise<{score:number,exam:ExamState}>
  claimExam:()=>Promise<ExamState>
  ledger:()=>void; forecast:()=>void; done: string[]; complete: (item: string) => Promise<void> }) {
  const exam = signal<ExamState|null>(null)
  const busy = signal(false)
  const error = signal('')
  const score = signal<number|null>(null)
  const answers = signal<number[]>([])
  const current = signal(0)
  const missing = () => requiredLabs.filter(id=>!props.done.includes(id))
  const showAll = signal(false)
  const completed = () => requiredLabs.length-missing().length
  const frozen = () => exam()?.status==='submitted'||exam()?.status==='completed'
  const question = () => questions[current()]
  async function request(work:()=>Promise<ExamState>) {
    if(busy())return
    busy.set(true)
    error.set('')
    try { exam.set(await work()) }
    catch(failure){
      error.set(failure instanceof Error?failure.message:'请稍后重试。')
      if(failure instanceof ApiError&&failure.status===409){
        try { exam.set(await props.loadExam()) }
        catch { exam.set(null) }
      }
    } finally { busy.set(false) }
  }
  const reload = () => request(()=>props.loadExam())
  void reload()
  function start(){
    score.set(null)
    current.set(0)
    answers.set(questions.map(()=>-1))
    error.set('')
  }
  function submit(){
    if(answers().includes(-1))return
    void request(async()=>{
      const result=await props.submitExam(answers())
      if(rewardCents(result.score)>0)Haptics.notification('success')
      score.set(result.score)
      answers.set([])
      return result.exam
    })
  }
  const section = () => props.section
  const selected = signal<number | null>(null)
  const labId = signal('')
  const answer = signal(-1)
  const expanded = signal(false)
  const explanation = signal(true)
  const tried = signal(false)
  const fields = signal<string[]>([])
  const outcome = signal<ReturnType<(typeof labs)[string]['run']> | null>(null)
  const problem = signal('')
  const saving = signal(false)
  const lesson = () => lessons.find(item => item.id === selected())
  const lab = () => labs[labId()]
  const doneLessons = () => lessons.filter(item => props.done.includes('lesson-' + item.id)).length
  const next = () => lessons.find(item => !props.done.includes('lesson-' + item.id)) ?? lessons[0]
  const options = () => {
    const item = lesson()
    if (!item) return []
    const advanced = advancedChecks[item.id]
    return advanced ? advanced.slice(1).map(String) : item.options ?? []
  }
  const correct = (choice=answer()) => choice === (advancedChecks[lesson()?.id ?? 0]?.[0] ?? lesson()?.answer)

  const achievement=signal('')
  function read(id: number) {
    achievement.set('')
    selected.set(id)
    labId.set('')
    answer.set(-1)
    expanded.set(false)
    problem.set('')
  }
  function practice(id: string) {
    achievement.set('')
    labId.set(id)
    fields.set(labs[id].fields.map(([, value]) => String(value)))
    tried.set(false)
    calculate()
  }
  async function complete(item: string) {
    if (saving() || props.done.includes(item)) return
    saving.set(true)
    problem.set('')
    try {
      const last=requiredLabs.includes(item)&&unlocked([...props.done,item])
      const badge=badges.find(([, ,items])=>items.every(id=>id===item||props.done.includes(id))&&items.some(id=>id===item))
      await props.complete(item)
      if(item===(labId()||'lesson-'+selected())){
        const message=[badge?'点亮徽章「'+badge[0]+'」':'',last?'全部练习完成，考试已解锁':''].filter(Boolean).join(' · ')
        achievement.set(message|| (labId()?'练习完成，进度已保存':''))
        if(message)Haptics.notification('success')
        else Haptics.impact('light')
      }
      if(last)await reload()
    }
    catch (error) { problem.set(error instanceof Error ? error.message : '学习进度保存失败。') }
    finally { saving.set(false) }
  }
  function calculate() {
    problem.set('')
    const values = fields().map((value, index) => {
      const format = lab().fields[index][2]
      const n = /^\d+(\.\d{1,2})?$/.test(value.trim()) ? Number(value) : NaN
      if (Array.isArray(format)) return Number.isInteger(n) && n < format.length ? n : NaN
      if (format === 'years') return Number.isInteger(n) && n >= 1 && n <= 50 ? n : NaN
      if (format === 'count') return Number.isInteger(n) && n <= 100 ? n : NaN
      return n <= (format === 'rate' ? 100 : 1_000_000) ? Math.round(n * 100) : NaN
    })
    if (values.some(n => !Number.isFinite(n))) {
      outcome.set(null)
      problem.set('请检查练习里的数字。')
      return
    }
    const result = lab().run(...values)
    outcome.set(result)

  }
  function setField(index: number, value: string) {
    fields.set(fields().map((field,i) => i === index ? value : field))
    tried.set(true)
    calculate()
  }

  const columns = () => windowSize().width>1000?'repeat(3,minmax(0,1fr))':windowSize().width>500?'repeat(2,minmax(0,1fr))':'1fr'
  const sectionTitles = ['从生活里的钱开始','像大人一样想问题','动手试一试','我的学习徽章']
  const sectionNotes = ['12 课 · 从收入和心愿到小摊与借款','10 课 · 分散、费用、利润和折现','练习使用示例金额，家庭账本保持原样。','完成指定练习就能点亮徽章。']
  const close = () => { selected.set(null);labId.set('');problem.set('') }
  const titleSize = () => Math.max(24,Math.min(39,windowSize().width*.04))
  const artShadow = 'drop-shadow(0px 12px 9px #2b5c3e25)'
  const tile = () => ({
    gap:13, minHeight:small()?66:91, paddingHorizontal:small()?13:14, paddingVertical:small()?9:14,boxShadow:shade,
  })
  const LessonInfo = (item:{index:number; image:string; title:string; sub:string; done:boolean; hint?:string}) => <View class="flex-1 flex-row items-center gap-[13px]">
    <View class="items-center justify-center rounded-[15px] p-[6px]" style={{backgroundColor:['#efe8ff','#e3f5ec','#fff0dc'][item.index%3],filter:item.hint&&!item.done?'grayscale(0.8)':'none'}}>
      <Art name={item.image} class={small()?'h-[30px] w-[30px]':'h-9 w-9'}/>
    </View>
    <View class="flex-1">
      <Text class="text-[12px] font-medium leading-[18px] text-[#626984]">{item.sub}</Text>
      <Text class="text-[15px] font-bold leading-[20px] text-[#202338]">{item.title}</Text>
      <If when={item.hint}><Text class="mt-[5px] text-[13px] leading-[19.5px] text-[#646a81]">{item.hint}</Text></If>
    </View>
    <If when={!item.hint}><Icon name={item.done?'check':'next'} tone="#6852c5"/></If>
  </View>
  const Story = (item:{image:string; text?:string}) => <View class="flex-row items-center gap-[13px] rounded-[17px] bg-[#edf8f2] p-[14px]">
    <Art name={item.image} class="h-12 w-12"/><Text class="flex-1 text-[15px] leading-[22.5px] text-[#244e43]">{item.text}</Text>
  </View>
  const lessonText='text-[15px] leading-[22.5px] text-[#4c546c]'
  const answerColor = (i:number) => answer()!==i?'#463983':correct()?'#245548':'#814c29'
  const Lesson = () => <View class="gap-[13px]">
    <Story image={lessonIcons[(selected()??1)-1]} text={lesson()?.story}/>
    <If when={lesson()?.idea}><Text class={lessonText}>{lesson()?.idea}</Text></If>
    <Text class="text-[17px] font-bold leading-[25.5px] text-[#202338]">想一想</Text>
    <Text class="text-[15px] leading-[22.5px] text-[#202338]">{lesson()?.question}</Text>
    <View class="gap-2">
      <Each of={options()} key={(option:string)=>option}>{(option,index)=>
        <Button activeStyle={pressed} class="flex-row items-center gap-[7px] rounded-[14px] border px-3 py-[9px]"
          style={{backgroundColor:answer()!==index()?'#f6f3ff':correct()?'#e4f6eb':'#fff3eb',borderColor:answer()!==index()?'#e8e0fb':correct()?'#a8d9bd':'#ebc6aa'}}
          onPress={()=>{if(answer()!==index()&&!correct(index()))Haptics.selection()
            answer.set(index());explanation.set(true);if(correct())void complete('lesson-'+selected())}}>
          <View class="rounded-lg bg-white px-[6px] py-[1px]"><Text class="text-[12px] font-semibold leading-[18px] text-[#5d47b4]">{'ABC'[index()]}</Text></View>
          <Text class="flex-1 text-[15px] font-semibold leading-[22px]" style={{color:answerColor(index())}}>{option()}</Text>
        </Button>}
      </Each>
    </View>
    <View>
      <If when={answer()>=0}>
        <If when={correct()} else={<Text class="rounded-xl bg-[#fff3eb] px-[13px] py-[10px] text-[15px] leading-[22.5px] text-[#814c29]">再想一想，换个答案试试。</Text>}>
          <Button activeStyle={pressed} class="gap-[7px] rounded-xl bg-[#e4f6eb] px-[13px] py-[10px]" onPress={()=>explanation.set(!explanation())}>
            <View class="flex-row items-center gap-1"><Text class="text-[12px] text-[#245548]">{explanation()?'▼':'▶'}</Text><Text class="text-[15px] font-bold leading-[22.5px] text-[#245548]">答对了 · 看看为什么</Text></View>
            <If when={explanation()}><Text class={lessonText}>{lesson()?.feedback}</Text></If>
          </Button>
        </If>
      </If>
    </View>
    <If when={lesson()?.practice}>
      <Button activeStyle={pressed} class="gap-[7px] rounded-xl bg-[#f5f2fc] px-[13px] py-[10px]" onPress={()=>expanded.set(!expanded())}>
        <View class="flex-row items-center gap-1"><Text class="text-[12px] text-[#202338]">{expanded()?'▼':'▶'}</Text><Text class="text-[15px] font-bold leading-[22.5px] text-[#202338]">{(selected()??0)>12?'再想一步':'试一试'}</Text></View>
        <If when={expanded()}><Text class={lessonText}>{lesson()?.practice}</Text></If>
      </Button>
    </If>
    <View class={between+' flex-wrap'}>
      <If when={lessonLab[selected()??0]}><Action label="去做对应练习" press={()=>practice(lessonLab[selected()??0])}/></If>
      <If when={selected()===1||selected()===9}><Action label="去我的账本" press={()=>{close();props.ledger()}}/></If>
      <If when={selected()===5}><Action label="打开复利试算" press={()=>{close();props.forecast()}}/></If>
      <If when={(selected()??22)<22}><Action label="下一课" tone="plain" press={()=>read((selected()??0)+1)}/></If>
    </View>
  </View>
  const Practice = () => <View class="gap-[13px]">
    <Story image={lab()?.img} text={lab()?.hint}/>
    <View style={{display:'grid',gridTemplateColumns:'repeat(2,minmax(0,1fr))',gap:11}}>
      <Each of={lab()?.fields??[]} key={spec=>spec[0]}>{(spec,index)=>
        <If when={Array.isArray(spec()[2])} else={<Field compact smallLabel label={spec()[0]} value={fields()[index()]??''} change={value=>setField(index(),value)} keyboard="decimal-pad"/>}>
          <Dropdown compact smallLabel label={spec()[0]} items={(spec()[2] as string[]).map((title,i)=>({title,value:String(i)}))} value={fields()[index()]} change={value=>setField(index(),value)}/>
        </If>}
      </Each>
    </View>
    <If when={outcome()}>
      <View class="gap-1 rounded-[15px] bg-[#eee9ff] p-[13px]">
        <Text class="text-[15px] leading-[22.5px] text-[#504092]">{outcome()?.[0]}</Text>
        <Text class="text-[21px] font-bold leading-[31.5px] text-[#504092]">{typeof outcome()?.[1]==='number'?money(outcome()?.[1] as number):outcome()?.[1]}</Text>
        <Text class="text-[13px] leading-[20px] text-[#535875]">{outcome()?.[2]}</Text>
      </View>
    </If>
    <View class={between+' flex-wrap'}>
      <Action loading={saving()?'保存中…':''} label={props.done.includes(labId())?'练习已完成':'完成这次练习'} primary disabled={!tried()||saving()||busy()||!outcome()||props.done.includes(labId())||outcome()?.[3]===false} press={()=>void complete(labId())}/>
      <Action label="看相关短课" tone="plain" press={()=>read(lab().lesson)}/>
    </View>
    <Text class={muted()}>练习金额仅用于模拟。</Text>
  </View>

  return <View style={{gap:small()?18:24}}>
    <View class="relative overflow-hidden rounded-[30px] bg-[#c9eadf]" style={{paddingHorizontal:small()?20:34,paddingVertical:small()?23:30,minHeight:small()?250:268,backgroundImage:'radial-gradient(ellipse at 82% 60%, #effcf4 22%, transparent 22.5%), linear-gradient(115deg, #e3f6eb, #c9eadf)'}}>
      <Art name="books" class="absolute" style={{width:small()?'34%':'28%',height:small()?'42%':'76%',bottom:small()?'15%':'7%',right:small()?0:'10%',transform:'rotate(-10deg)',filter:artShadow}}/>
      <Art name="plant" class="absolute" style={{width:small()?'17%':'13%',height:small()?'20%':'49%',bottom:small()?'29%':'18%',right:'3%',transform:'rotate(8deg)',filter:artShadow}}/>
      <Art name="star" class="absolute" style={{width:small()?'12%':'9%',height:small()?'18%':'29%',top:small()?'14%':'8%',right:small()?'8%':'26%',transform:'rotate(15deg)',filter:artShadow}}/>
      <View style={{maxWidth:small()?'74%':'65%'}}>
        <Text class="mb-[9px] text-[13px] font-bold leading-[20px] tracking-[2px] text-[#266c5e]">财商小课堂</Text>
        <Text class="font-bold tracking-[-1px] text-[#183b36]" style={{fontSize:titleSize(),lineHeight:titleSize()*1.23}}>{'把每一笔钱，\n变成一次小发现。'}</Text>
        <Text class="mt-[10px] mb-4 text-[#44635b]" style={{fontSize:small()?13:14,lineHeight:small()?19.5:21}}>先猜，再动手，看看计划怎么变。</Text>
        <Button activeStyle={pressed} class="h-[43px] self-start justify-center rounded-[13px] bg-[#286c5e] px-[18px]" onPress={()=>read(next().id)}>
          <Text class="text-[14px] font-semibold text-white">{doneLessons()===lessons.length?'重温课程':doneLessons()?'继续学习':'开始第一课'}</Text>
        </Button>
      </View>
      <View class="absolute flex-row items-center gap-2 rounded-[16px] bg-[#fafff3db]" style={{right:small()?12:26,bottom:small()?11:19,paddingHorizontal:small()?9:12,paddingVertical:small()?5:7}}>
        <Text class="font-semibold text-[#225b53]" style={{fontSize:small()?12:15,lineHeight:small()?18:23}}>{doneLessons()}<Text class="font-medium" style={{fontSize:small()?10:12.5}}> / 22 课</Text></Text>
        <View class="w-16 rounded-full border border-[#cdcfc8]"><Progress track="#e6e6e6" color="#266c5e" height={7} value={doneLessons()/lessons.length*100}/></View>
      </View>
    </View>
    <View style={{display:'grid',gridTemplateColumns:wide()&&!answers().length?'1fr 1fr':'1fr',alignItems:'start',gap:14}}>
      <If when={!answers().length}>
        <View class="gap-3 rounded-[20px] bg-white p-4" style={{boxShadow:shade}}>
          <View class={between}>
            <Text class="text-[17px] font-bold text-[#202338]">考前练习</Text>
            <Text class="text-[14px] font-semibold text-[#286c5e]">{completed()} / {requiredLabs.length} 项</Text>
          </View>
          <Progress track="#e3f3ed" color="#32836c" height={7} value={completed()/requiredLabs.length*100}/>
          <If when={missing().length>0} else={<Text class={lessonText}>练习全部完成，可以考试啦！</Text>}>
            <View class={between+' flex-wrap'}>
              <Text class={lessonText}>还差 {missing().length} 项就能考试</Text>
              <If when={missing().length>1}><Action tone="plain" label={showAll()?'收起清单':'展开清单'} press={()=>showAll.set(!showAll())}/></If>
            </View>
            <Each of={showAll()?missing():missing().slice(0,1)} key={(id:string)=>id}>{(id,i)=>
              <Button accessibilityLabel={'去练习：'+labs[id()].title} class="flex-row rounded-[14px] bg-[#f6f8fb] p-3" activeStyle={pressed} onPress={()=>practice(id())}>
                <LessonInfo image={labs[id()].img} title={labs[id()].title} sub={i()?'去练习':'下一项'} index={i()} done={false}/>
              </Button>}
            </Each>
          </If>
        </View>
      </If>
      <View class="gap-3 rounded-[20px] bg-white p-4" style={{boxShadow:shade}}>
      <If when={error()}><Text class="text-[#a44028]">{error()}</Text></If>
      <If when={!exam()&&busy()}><Text class={muted()}>正在加载考试…</Text></If>
      <If when={!exam()&&!busy()}><Action label="重新加载考试" press={()=>void reload()}/></If>
      <If when={answers().length>0} else={<View class="gap-2">
        <View class="flex-row items-center gap-2">
          <Art name="trophy" class="h-8 w-8"/>
          <Text class="text-[17px] font-bold text-[#202338]">考试奖励约定</Text>
        </View>
        <Text class="text-[15px] font-semibold leading-[22px] text-[#5941ae]">先问问家长：“你同意按这张表奖励我吗？”</Text>
        <Text class={lessonText}>约定好再考试。可以考多次，按最高分申请，家长验收后记入收益。奖励只发一次。</Text>
        <View class="overflow-hidden rounded-[14px] bg-[#f7f8fc]">
          <View class={between+' bg-[#edecfa] px-3 py-2'}>
            <Text class="text-[13px] font-semibold text-[#554a84]">奖励等级</Text>
            <Text class="text-[13px] font-semibold text-[#554a84]">奖励金额</Text>
          </View>
          <Each of={rewardLevels} key={level=>level.min}>{(level,i)=>
            <View class={between+' px-3 py-[7px]'} style={{backgroundColor:i()%2?'#f0f2f9':'transparent'}}>
              <Text class="text-[14px] text-[#41485e]">{level().min+(rewardLevels[i()+1]?'–'+(rewardLevels[i()+1].min-1):'')+' 分'}</Text>
              <Text class="text-[15px] font-bold" style={{color:level().cents?'#226b58':'#777f98'}}>{short(level().cents)}</Text>
            </View>}
          </Each>
        </View>
        <If when={score()!==null}><Text class="text-[21px] font-bold text-[#286c5e]">本次 {score()} 分</Text></If>
        <If when={score()!==null}>
          <If when={rewardCents(score()!)>0} else={<Text class={muted()}>再答对 {(85-(score()??0))/5} 题就能达到奖励线，加油！</Text>}>
            <Achievement text={score()===100?'满分！20 道题全部答对':'挑战成功，达到奖励线！'}/>
          </If>
        </If>
        <If when={exam()?.bestScore!=null}>
          <Text class={lessonText}>最高分 {exam()?.bestScore} 分 · {frozen()?'任务奖励':'可申请奖励'} {money(exam()?.rewardCents)}</Text>
        </If>
        <If when={(exam()?.rewardCents??0)>0}>
          <Text class={muted()}>提交申请后，重考不会改变这笔金额。领取后不补差额。</Text>
          <Action loading={busy()?'申请中…':''} label={exam()?.status==='completed'?'奖励已领取':exam()?.status==='submitted'?'等待家长验收':exam()?.status==='pending'||exam()?.status==='withdrawn'?'重新申请奖励':'申请奖励'}
            disabled={busy()||frozen()} primary press={()=>void request(()=>props.claimExam())}/>
        </If>
        <Action label={exam()?.bestScore==null?'开始考试':'重新考试'} disabled={busy()||!exam()?.unlocked} primary press={start}/>
      </View>}>
        <Text class={muted()}>第 {current()+1} / {questions.length} 题 · 单选</Text>
        <Text class={lessonText}>{question().text}</Text>
        <Each of={question().options} key={(option:string)=>option}>{(option,index)=>
          <Action label={option()} primary={answers()[current()]===index()} disabled={busy()}
            press={()=>answers.set(answers().map((value,i)=>i===current()?index():value))}/>}
        </Each>
        <View class={between+' flex-wrap'}>
          <Action label="上一题" disabled={busy()||current()===0} press={()=>current.set(current()-1)}/>
          <Action label="下一题" disabled={busy()||answers()[current()]<0||current()===questions.length-1} press={()=>current.set(current()+1)}/>
          <Action loading={busy()?'正在交卷…':''} label="交卷" primary disabled={busy()||answers().includes(-1)||!exam()?.unlocked} press={submit}/>
        </View>
      </If>
      </View>
    </View>
    <View class="flex-row flex-wrap self-start gap-[7px] rounded-[17px] bg-white p-[6px]" style={{boxShadow:shade}}>
      <Each of={sections} key={(item:string)=>item}>{(item,index)=>
        <Button activeStyle={pressed} class="rounded-xl" style={{paddingHorizontal:small()?12:18,paddingVertical:small()?7:8,backgroundColor:index()===section()?'#e9e3ff':'transparent'}} onPress={()=>props.selectSection(index())}>
          <Text class="font-semibold" style={{fontSize:small()?13:14,lineHeight:small()?19.5:21,color:index()===section()?'#5b3ec3':'#62667f'}}>{item()}</Text>
        </Button>}
      </Each>
    </View>
    <View>
      <View class="mx-[2px] mb-[14px] gap-1"><Text class={heading()}>{sectionTitles[section()]}</Text><Text class={muted()} style={{color:'#5b6279'}}>{sectionNotes[section()]}</Text></View>
      <View style={{display:'grid',gridTemplateColumns:columns(),gap:small()?8:12}}>
        <If when={section()<2}>
          <Each of={lessons.filter(item=>section()===0?item.id<=12:item.id>12)} key={(item:typeof lessons[number])=>item.id}>{(item,i)=>
            <Button activeStyle={pressed} class="flex-row items-center rounded-[20px] border border-[#eeedf6] bg-white" style={tile()} onPress={()=>read(item().id)}>
              <LessonInfo image={lessonIcons[item().id-1]} index={i()} title={item().title} sub={'第 '+String(item().id).padStart(2,'0')+' 课'} done={props.done.includes('lesson-'+item().id)}/>
            </Button>}
          </Each>
        </If>
        <If when={section()===2}>
          <Each of={Object.keys(labs)} key={(id:string)=>id}>{(id,i)=>
            <Button activeStyle={pressed} class="flex-row items-center rounded-[20px] border border-[#eeedf6] bg-white" style={tile()} onPress={()=>practice(id())}>
              <LessonInfo image={labs[id()].img} index={i()} title={labs[id()].title} sub={props.done.includes(id())?'已练习':'模拟练习'} done={false}/>
            </Button>}
          </Each>
        </If>
        <If when={section()===3}>
          <Each of={badges} key={(badge:typeof badges[number])=>badge[0]}>{(badge,i)=>
            <View class="flex-row items-center rounded-[20px] border border-[#eeedf6]" style={{...tile(),borderColor:badge()[2].every(item=>props.done.includes(item))?'#d5eedf':'#eeedf6',backgroundColor:badge()[2].every(item=>props.done.includes(item))?'#ecf8f0':'#ffffff'}}>
              <LessonInfo image={badge()[3]} index={i()} title={badge()[0]} hint={badge()[1]} sub={badge()[2].every(item=>props.done.includes(item))?'已点亮':'待点亮'} done={badge()[2].every(item=>props.done.includes(item))}/>
            </View>}
          </Each>
        </If>
      </View>
    </View>
    <If when={!!lesson()||!!lab()}>
      <Popup title={lab()?.title??lesson()?.title??''} close={close} closeLabel="返回财商" error={problem()}>
        <If when={!!lab()} else={<Lesson/>}><Practice/></If>
        <If when={!!achievement()}><Achievement text={achievement()}/></If>
      </Popup>
    </If>
  </View>
}

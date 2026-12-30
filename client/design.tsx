import { reduceMotion, createMotion, effect, Image, keyboardFrame, platform, safeArea, Scroll, Text, View, windowSize } from 'nsh'
import type { ImageAsset } from 'nsh'
import type { JSX, ImageStyle, ScrollRef } from 'nsh/types'
import { Button, Dialog, Input, Select } from 'nsh/base'
import logo from './artwork/home.svg'
import backpack from './artwork/backpack.webp'
import ball from './artwork/ball.webp'
import baseball from './artwork/baseball.webp'
import beanie from './artwork/beanie.webp'
import bear from './artwork/bear.webp'
import bike from './artwork/bike.webp'
import blocks from './artwork/blocks.webp'
import books from './artwork/books.webp'
import boots from './artwork/boots.webp'
import boy from './artwork/boy.webp'
import camera from './artwork/camera.webp'
import cap from './artwork/cap.webp'
import car from './artwork/car.webp'
import clean from './artwork/clean.webp'
import console from './artwork/console.webp'
import dress from './artwork/dress.webp'
import football from './artwork/football.webp'
import gift from './artwork/gift.webp'
import girl from './artwork/girl.webp'
import glasses from './artwork/glasses.webp'
import goggles from './artwork/goggles.webp'
import guitar from './artwork/guitar.webp'
import hoodie from './artwork/hoodie.webp'
import house from './artwork/house.webp'
import jacket from './artwork/jacket.webp'
import jeans from './artwork/jeans.webp'
import laptop from './artwork/laptop.webp'
import mom from './artwork/mom.webp'
import paddle from './artwork/paddle.webp'
import palette from './artwork/palette.webp'
import phone from './artwork/phone.webp'
import phones from './artwork/phones.webp'
import pig from './artwork/pig.webp'
import plant from './artwork/plant.webp'
import racket from './artwork/racket.webp'
import robot from './artwork/robot.webp'
import roller from './artwork/roller.webp'
import scarf from './artwork/scarf.webp'
import scooter from './artwork/scooter.webp'
import shirt from './artwork/shirt.webp'
import shoes from './artwork/shoes.webp'
import shuttle from './artwork/shuttle.webp'
import skate from './artwork/skate.webp'
import soccer from './artwork/soccer.webp'
import speaker from './artwork/speaker.webp'
import star from './artwork/star.webp'
import tablet from './artwork/tablet.webp'
import tennis from './artwork/tennis.webp'
import trophy from './artwork/trophy.webp'
import volleyball from './artwork/volleyball.webp'
import wallet from './artwork/wallet.webp'
import watch from './artwork/watch.webp'
import wave from './artwork/wave.webp'

const icons = {
  learn:'M12 6Q8 3 3 4v15q5-1 9 2 4-3 9-2V4q-5-1-9 2zm0 0v15M6 8l3 1m-3 4 3 1m6-5 3-1m-3 6 3-1',
  home:'M3 10 12 3l9 7v9a2 2 0 0 1-2 2h-4v-7H9v7H5a2 2 0 0 1-2-2z',
  tasks:'M9 5H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-3M9 3h6v4H9zM8 14l3 3 5-6',
  wishes:'M4 11v10h16V11M3 7h18v4H3zM12 7v14M12 7C10-1 3 2 6 6q1 1 6 1C14-1 21 2 18 6q-1 1-6 1',
  ledger:'M20 7H6a2 2 0 0 1 0-4h11v4M4 5v13a2 2 0 0 0 2 2h14V7M20 11h-4a2.5 2.5 0 0 0 0 5h4',
  bell:'M5 10a7 7 0 1 1 14 0q0 4 2 6v1H3v-1q2-2 2-6M10 20q2 3 4 0',
  switch:'M3 7h17l-4-4M21 17H4l4 4',next:'m9 6 6 6-6 6',down:'m6 9 6 6 6-6',
  calendar:'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2M7 3v4M17 3v4M3 11h18',
  plus:'M12 4v16M4 12h16',out:'M5 19 19 5M6 5h13v13',in:'M19 5 5 19M18 19H5V6',
  eye:'M2 12Q12-4 22 12 12 28 2 12z M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  hide:'M2 2l20 20M4 9l-2 3q6 9 14 7M8 5q8-3 14 7l-2 3',
  check:'m5 12 5 5L20 6',x:'M6 6l12 12M6 18 18 6',up:'M2 18l7-7 4 4 8-9M15 6h6v6',
  lock:'M7 10V7a5 5 0 0 1 10 0v3M6 10h12q2 0 2 2v7q0 2-2 2H6q-2 0-2-2v-7q0-2 2-2M12 14v3',
  camera:'M4 6h3l2-3h6l2 3h3q2 0 2 2v11q0 2-2 2H4q-2 0-2-2V8q0-2 2-2M16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  photo:'M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2M3 18l6-6 4 4 3-3 5 5M16 8a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0',
  family:'M15 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M3 21q0-7 8-7t8 7M18 4q5 4 0 8M20 15q3 2 3 5'
}

const illustrations: Record<string, ImageAsset> = { logo, backpack, ball, baseball, beanie, bear, bike, blocks, books, boots, boy, camera, cap, car, clean, console, dress, football, gift, girl, glasses, goggles, guitar, hoodie, house, jacket, jeans, laptop, mom, paddle, palette, phone, phones, pig, plant, racket, robot, roller, scarf, scooter, shirt, shoes, shuttle, skate, soccer, speaker, star, tablet, tennis, trophy, volleyball, wallet, watch, wave }

export function money(cents: number | null | undefined) {
  return cents == null ? '—' : '¥' + (cents / 100).toFixed(2)
}
export function rate(ppm: number) {
  return (ppm / 10000).toFixed(4).replace(/\.?0+$/, '') + '%'
}
export function Art(props: { name: string; class?: string; style?: ImageStyle }) {
  return <Image class={props.class} style={{ objectFit: 'contain', ...props.style }} src={illustrations[props.name] ?? illustrations.gift} />
}
export function Icon(props: { name: keyof typeof icons; tone?: string; size?: number }) {
  const size = () => props.size ?? 21
  const source = () => {
    const color = props.tone ?? '#59637c'
    return 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="' + color + '" stroke-width="1.95" stroke-linecap="round" stroke-linejoin="round"><path d="' + icons[props.name] + '"/></svg>')
  }
  return <Image style={{ width: size(), height: size(), objectFit: 'contain' }} src={source()} />
}
export const small = () => windowSize().width <= 500
export const tiny = () => windowSize().width <= 365
export const pressed = {opacity:0.68}
export const wide = () => windowSize().width > 800
export const desktop = () => windowSize().width > 1010
export const ink = '#202338'
export const purple = '#7961ed'
export const shade = '0 8px 28px rgba(55,58,126,0.055)'
export const row = 'flex-row items-center gap-[10px]'
export const between = 'flex-row items-center justify-between gap-2'
export const label = 'text-[14px] leading-[21px] font-semibold text-[#202338]'
export const field = 'h-[52px] rounded-[14px] border border-[#dfe3ef] bg-[#fafbff] px-[14px] text-[16px] text-[#202338] placeholder:text-[#757575] focus:border-[#9e86fa]'
export const number = {fontFamily:'Avenir Next',fontWeight:700}
export const short = (amount:number|null|undefined) => money(amount).replace(/\.00$/,'')
export const heading = () => 'font-bold tracking-[-0.5px] text-[#202338] '+(wide()?'text-[21px] leading-[32px]':'text-[19px] leading-[29px]')
export const muted = () => 'text-[#777f98] '+(small()?'text-[13px] leading-[20px]':'text-[14px] leading-[21px]')
export const card = () => 'bg-white '+(wide()?'rounded-[27px] ':'rounded-[23px] ')+(desktop()?'px-[30px] py-[26px]':tiny()?'p-[15px]':small()?'p-[18px]':'p-[22px]')
export const itemTitle = () => 'font-bold text-[#202338] '+(small()?'text-[14px] leading-[21px]':desktop()?'text-[17px] leading-[26px]':'text-[15px] leading-[23px]')
export const detail = () => 'mt-1 text-[#777f98] '+(small()?'text-[12px] leading-[18px]':'text-[13px] leading-[20px]')
export const listRow = (last:boolean) => ({
  gap:tiny()?6:small()?9:desktop()?14:10, paddingTop:small()?16:19, paddingBottom:last?2:small()?16:19,
  borderBottomWidth:last?0:1,borderColor:'#edf0f8',
})

export function Popup(props:{presentation?:"sheet"|"page"; title:string; close:()=>void; children:JSX.Element; busy?:boolean; error?:string; id?:string; closeLabel?:string; approvals?:boolean; headerAction?:JSX.Element; footer?:JSX.Element}) {
  let scroll:ScrollRef|undefined
  const mode=()=>wide()?undefined:props.presentation
  const height=()=>windowSize().height-safeArea().top-keyboardFrame().height
  const fixedFooter=()=>mode()==='page'&&!!props.footer&&height()>=480
  const Footer=()=> <View>
    <If when={!!props.error}><Text class="mt-[10px] rounded-[14px] bg-[#fff2f3] px-5 py-3 text-[14px] leading-[21px] text-[#c03055]">{props.error}</Text></If>
    {props.footer}
  </View>
  const keyboardHeight = () => keyboardFrame().height
  effect(()=>{
    if(props.title)scroll?.scrollTo({y:0,animated:false})
  })
  const close = () => { if(!props.busy) props.close() }
  return <Dialog testID={props.id} animation={reduceMotion()?'none':mode()?'slide':'fade'} accessibilityLabel={props.title} autoFocus={false}
    class={mode()?'mt-auto w-full overflow-hidden rounded-t-[24px] bg-white':'m-auto w-[92%] max-h-[90%] overflow-hidden rounded-[26px] bg-white'}
    style={mode()?{marginBottom:keyboardHeight(),maxHeight:height(),height:mode()==='page'?height():undefined,
      paddingBottom:keyboardHeight()?0:safeArea().bottom}:{maxWidth:props.approvals?540:426,boxShadow:'0 16px 70px #2b236232',
      top:keyboardHeight()?(safeArea().top-keyboardHeight())/2:undefined,
      maxHeight:keyboardHeight()?Math.max(0,(windowSize().height-safeArea().top-keyboardHeight())*.9):undefined}}
    backdropStyle={{backgroundColor:'#24203e50',backdropFilter:'blur(5px)',maskImage:platform.os==='ios'?'linear-gradient(white, white)':undefined}}
    onCancel={close} closeOnBackdropPress={!props.busy} closeOnEscape={!props.busy}>
    <Scroll ref={node=>{scroll=node}} class={mode()==='page'?'flex-1':'shrink'} keyboardShouldPersistTaps="handled">
      <View style={{padding:small()?21:26}}>
        <View class={between+' mb-5'}>
          <Text class={heading()+' flex-1'}>{props.title}</Text>
          {props.headerAction}
          <Button activeStyle={pressed} accessibilityLabel={props.closeLabel??'关闭'} hitSlop={5} class="h-[34px] w-[34px] items-center justify-center rounded-full bg-[#f1f3f9]" onPress={close} disabled={props.busy}><Icon name="x" tone="#747a8e" /></Button>
        </View>
        {props.children}
        <If when={!fixedFooter()}><Footer/></If>
      </View>
    </Scroll>
    <If when={fixedFooter()}>
      <View class="border-t border-[#edf0f8]" style={{paddingHorizontal:small()?21:26,paddingBottom:16}}><Footer/></View>
    </If>
  </Dialog>
}

export function Spinner(props:{color:string}) {
  const spin=createMotion({enter:'spin'})
  return <View class="h-4 w-4 rounded-full border-2" style={{...spin.style,borderColor:props.color,borderTopColor:'transparent'}}/>
}
export function Action(props: { label:string; loading?:string; press:()=>void; disabled?:boolean; primary?:boolean; wide?:boolean; tone?:'danger'|'plain'|'muted'; icon?:keyof typeof icons; compact?:boolean; submit?:boolean; color?:string }) {
  const plain=()=>props.tone==='plain'
  const compact=()=>props.compact&&small()
  const color=()=>props.color??(plain()?purple:props.tone==='danger'?'#db5269':props.tone==='muted'?'#707891':props.primary?'#ffffff':'#7153dc')
  const bg=()=>plain()?'transparent':props.tone==='danger'?'#ffeff2':props.tone==='muted'?'#f1f3f8':props.primary?purple:'#efecff'
  return <Button activeStyle={pressed} hitSlop={{top:plain()?8:4,bottom:plain()?8:4}} class="flex-row items-center justify-center disabled:opacity-60 active:scale-[0.97]"
    style={{backgroundColor:bg(),gap:7,borderRadius:compact()?11:13,paddingHorizontal:plain()?0:compact()?8:props.compact?13:18,
      minHeight:plain()?20:props.submit?48:compact()?36:43,alignSelf:props.wide?'stretch':undefined}}
    hoverStyle={plain()?undefined:props.primary?{backgroundColor:'#684fe0',boxShadow:'0 5px 14px #745beb33'}:props.tone?undefined:{backgroundColor:'#e3ddff'}}
    onPress={props.press} disabled={props.disabled||!!props.loading}>
    <If when={!!props.loading}><Spinner color={color()}/></If>
    <If when={!!props.icon}><Icon name={props.icon!} tone={color()} size={plain()?16:21}/></If>
    <Text class="font-semibold" style={{color:color(),fontSize:props.submit?16:compact()?12:plain()&&small()?13:14,lineHeight:props.submit?24:compact()?18:plain()&&small()?19.5:21}}>{props.loading||props.label}</Text>
  </Button>
}
export function More(props:{press:()=>void; label?:string; color?:string}) {
  return <Button activeStyle={pressed} hitSlop={{top:10,bottom:10}} class="flex-row items-center gap-[2px]" onPress={props.press}>
    <Text class="font-semibold" style={{color:props.color??purple,fontSize:small()?13:14}}>{props.label??'查看全部'}</Text>
    <Icon name="next" size={16} tone={props.color??purple}/>
  </Button>
}
export function Field(props: { label:string; value:string; change:(value:string)=>void; keyboard?:'default'|'number-pad'|'decimal-pad'; placeholder?:string; compact?:boolean; smallLabel?:boolean; masked?:boolean; limit?:number }) {
  return <View style={{gap:props.smallLabel?5:6}}>
    <Text class={label} style={{fontSize:props.smallLabel?13:14,lineHeight:props.smallLabel?19.5:21}}>{props.label}</Text>
    <Input class={field} style={{height:props.compact?44:52,paddingHorizontal:props.compact?12:14}} focusStyle={{boxShadow:'0 0 0 3px #8765ff1a'}} accessibilityLabel={props.label} value={props.value} onChange={({value})=>props.change(value)} keyboardType={props.keyboard??'default'} placeholder={props.placeholder} masked={props.masked} maxLength={props.limit} />
  </View>
}
export function Dropdown(props:{label:string; items:{value:string;title:string}[]; value:string; change:(value:string)=>void; compact?:boolean; smallLabel?:boolean}) {
  return <View style={{gap:props.smallLabel?5:6}}>
    <Text class={label} style={{fontSize:props.smallLabel?13:14,lineHeight:props.smallLabel?19.5:21}}>{props.label}</Text>
    <Select class={field+' justify-center'} style={{height:props.compact?44:52,paddingLeft:props.compact?9:17,paddingRight:2}} accessibilityLabel={props.label} items={props.items} value={props.value} onChange={({value})=>{if(value)props.change(value)}}
      trigger={<View class={between}><Text class="flex-1 text-[16px] text-[#202338]">{props.items.find(item=>item.value===props.value)?.title}</Text><Icon name="down" size={14} tone={ink}/></View>}
      popupClass="rounded-[14px] border border-[#dfe3ef] bg-white p-2" itemClass="rounded-xl p-3 text-[16px] text-[#202338] hover:bg-[#efecff]" />
  </View>
}
export function Avatar(props:{name:string; size?:number}) {
  const size=()=>props.size??(wide()?46:41)
  return <View class="items-center justify-end overflow-hidden rounded-full border-2 border-white" style={{width:size(),height:size(),backgroundColor:props.name==='girl'?'#e0daff':props.name==='mom'?'#ffe0dc':'#ffeaaf',boxShadow:'0 0 0 1px #e5e7f1'}}>
    <Art name={props.name} class="h-[95%] w-[96%]" style={{objectPosition:'center bottom'}}/>
  </View>
}
export function Thumb(props:{name:string; tone?:string; photo?:string}) {
  const backgrounds:Record<string,string>={books:'#eeeaff',girl:'#eeeaff',phones:'#eeeaff',wallet:'#eeeaff',ball:'#fff0d8',boy:'#fff0d8',trophy:'#fff0d8',star:'#fff0d8',plant:'#e4f7e8',camera:'#e4f7e8',gift:'#ffe8ef',mom:'#ffe8ef'}
  const size=()=>tiny()?35:small()?44:desktop()?60:50
  return <View class="items-center justify-center" style={{width:size(),height:size(),borderRadius:small()?13:17,backgroundColor:props.tone??backgrounds[props.name]??'#e0f7f7'}}>
    <If when={props.photo} else={<Art name={props.name} class="h-[76%] w-[76%]" style={{filter:'drop-shadow(0px 4px 3px #5e59541a)'}}/>}>
      <Image class="h-full w-full rounded-xl" style={{objectFit:'cover'}} src={props.photo}/>
    </If>
  </View>
}
export function Count(props:{value:number}) {
  return <Text class="min-w-6 rounded-[11px] bg-[#efecff] text-center text-[14px] font-bold leading-[24px] text-[#7961ed]">{props.value}</Text>
}
export function Segment(props:{labels:string[]; selected:number; select:(index:number)=>void; flow?:boolean; chart?:boolean}) {
  return <View class={props.flow?'flex-row gap-2 border-b border-[#edf0f8]':'max-w-full flex-row flex-wrap self-start gap-[3px] rounded-[13px] bg-[#f2f4fa] p-1'}>
    <Each of={props.labels} key={(name:string)=>name}>{(name,i)=>
      <Button activeStyle={pressed} class={props.flow?'flex-1 items-center justify-center':'items-center justify-center rounded-[10px]'}
        hitSlop={{top:6,bottom:6}} style={{paddingHorizontal:props.flow?0:props.chart&&small()?6:tiny()?5:small()||props.chart&&!wide()?8:props.chart||!desktop()?9:13,paddingTop:6,paddingBottom:props.flow?11:6,
          borderBottomWidth:props.flow?3:0,borderColor:i()===props.selected?purple:'transparent',backgroundColor:!props.flow&&i()===props.selected?'#ffffff':'transparent',boxShadow:!props.flow&&i()===props.selected?'0 2px 7px #41437614':'none'}}
        onPress={()=>props.select(i())}>
        <Text class="font-semibold" style={{fontSize:tiny()||props.chart&&small()||props.flow&&!desktop()?12:13,lineHeight:tiny()||props.chart&&small()||props.flow&&!desktop()?18:19.5,color:props.flow?i()===props.selected?'#6543d6':'#676983':i()===props.selected?purple:'#788099'}}>{name()}</Text>
      </Button>}
    </Each>
  </View>
}
export function Progress(props:{value:number; color?:string; track?:string; height?:number}) {
  return <View class="overflow-hidden rounded-full" style={{backgroundColor:props.track??'#ffffff99'}}>
    <View class="rounded-full" style={{height:props.height??7,width:`${Math.max(0,Math.min(100,props.value))}%`,backgroundColor:props.color??'#9e88ff'}}/>
  </View>
}

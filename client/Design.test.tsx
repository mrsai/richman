import { expect, open, test } from 'nsh/test'
import type { LayoutTreeNode } from 'nsh/test'

const flatten=(nodes:LayoutTreeNode[]):LayoutTreeNode[]=>nodes.flatMap(node=>[node,...flatten(node.children)])

for (const platform of ['ios','android'] as const) {
  for (const width of [320,390,430]) {
    test(platform+' '+width+'px dialogs fit their presentation and viewport', async()=>{
      const app=await open('./App.tsx',{platform,width,height:874,safeArea:{top:62,right:0,bottom:34,left:0}})
      const checkDialog=(mode="center")=>{
        const modal=flatten(app.layoutTree()).find(node=>node.type==='modal')!
        const panel=modal.children[1].frame
        expect(Math.abs(panel.x+panel.width/2-width/2)<=1).toBe(true)
        if(mode!=='center'){
          expect(Math.abs(panel.y+panel.height-874)<=1).toBe(true)
          expect(panel.width).toBe(width)
          if(mode==='page')expect(panel.y).toBe(62)
          return
        }
        expect(Math.abs(panel.y+panel.height/2-437)<=1).toBe(true)
        expect(panel.width<=width*.92+1).toBe(true)
        expect(panel.height<=874*.9+1).toBe(true)
      }
      await app.press('体验演示家庭')
      await app.waitFor('乐乐')
      await app.press('乐乐')
      await app.type('孩子 PIN','000000')
      await app.press('进入家庭')
      await app.waitFor('嗨，乐乐！')
      expect(app.layout('role:button[去完成] >> nth=0')!.height).toBe(36)
      expect(app.layout('role:button[累计收入]')!.height<34).toBe(true)
      await app.press('存入')
      checkDialog('sheet')
      expect(app.layout('关闭')!.height).toBe(34)
      await app.press('关闭')
      await app.press('小蜜蜂')
      checkDialog()
      await app.press('关闭')
      await app.press('心愿单')
      await app.press('添加心愿')
      checkDialog('page')
      await app.press('关闭')
      await app.press('个人资料')
      checkDialog('sheet')
      await app.press('关闭')
      await app.press('任务大厅')
      expect(app.layout('role:button[去完成] >> nth=0')!.height).toBe(36)
      expect(app.layout('role:button[全部]')!.height).toBe(app.layout('role:button[已撤销]')!.height)
      expect(app.layout('role:button[全部]')!.height<34).toBe(true)
      await app.press('新建任务')
      checkDialog('page')
    })
  }

  test(platform+' long wish form remains usable above the keyboard', async()=>{
    const app=await open('./App.tsx',{platform,width:320,height:568,safeArea:{top:20,right:0,bottom:0,left:0}})
    await app.press('体验演示家庭')
    await app.waitFor('乐乐')
    await app.press('乐乐')
    await app.type('孩子 PIN','000000')
    await app.press('进入家庭')
    await app.waitFor('嗨，乐乐！')
    await app.press('心愿单')
    await app.press('添加心愿')
    await app.setKeyboardHeight(240)
    await app.type('心愿名称','新的足球')
    const modal=flatten(app.layoutTree()).find(node=>node.type==='modal')!
    const panel=modal.children[1].frame
    expect(panel.y+panel.height<=329).toBe(true)
    await app.type('目标金额（元）','80')
    await app.scroll('心愿图片',500)
    await app.press('保存心愿')
    await app.waitFor('新的足球')
  })
}

test('entry wish spacing',async()=>{
  const app=await open('./App.tsx',{platform:'ios',width:390,height:844})
  await app.press('体验演示家庭')
  await app.waitFor('乐乐')
  await app.press('乐乐')
  await app.type('孩子 PIN','000000')
  await app.press('进入家庭')
  await app.waitFor('我的心愿')
  const nodes=flatten(app.layoutTree())
  const card=nodes.find(node=>node.children[0]?.type==='image'&&node.children[0].frame.width>90&&node.children[0].frame.height<100)!
  const image=card.children[0].frame
  expect(image.y-card.frame.y>=card.frame.height*0.26).toBe(true)
  expect(image.y+image.height<=card.children[3].frame.y).toBe(true)
})
